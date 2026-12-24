import { createHash, randomBytes, randomUUID } from 'node:crypto';
import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import { AppError } from '@ai-chat/contracts';
import {
  credentialAad,
  loadKeyring,
  open,
  seal,
  sha256,
  withWorker,
} from '@ai-chat/database';
import {
  exchangeGoogleSsoCode,
  googleSsoAuthorization,
  googleSsoConfigured,
} from '@ai-chat/integrations';
import { issueAccessToken, verifyGoogleIdToken, type AccessClaims } from './auth.ts';

const ACCESS_SECONDS = 3600;

function packRefresh(token: string) {
  const sealed = seal(loadKeyring(process.env.ENCRYPTION_KEYS), token, credentialAad('login', 'refresh', 1));
  return JSON.stringify({
    c: sealed.ciphertext.toString('base64url'),
    n: sealed.nonce.toString('base64url'),
    t: sealed.authTag.toString('base64url'),
    v: sealed.encryptionKeyVersion,
  });
}

function unpackRefresh(value: string) {
  const packed = JSON.parse(value) as { c: string; n: string; t: string; v: string };
  return open(
    loadKeyring(process.env.ENCRYPTION_KEYS),
    {
      ciphertext: Buffer.from(packed.c, 'base64url'),
      nonce: Buffer.from(packed.n, 'base64url'),
      authTag: Buffer.from(packed.t, 'base64url'),
      encryptionKeyVersion: packed.v,
    },
    credentialAad('login', 'refresh', 1),
  );
}

function webOrigin() {
  const origins = (process.env.CLIENT_ORIGINS ?? 'http://localhost:8081')
    .split(',')
    .map((item) => item.trim())
    .filter(Boolean);
  return (
    process.env.PUBLIC_WEB_URL?.replace(/\/$/, '') ??
    origins.find((origin) => origin.includes('chat.')) ??
    origins[0] ??
    'http://localhost:8081'
  );
}

function hashToken(value: string) {
  return createHash('sha256').update(value).digest('hex');
}

async function resolveProfile(identity: AccessClaims & { email: string }) {
  return withWorker(async (tx) => {
    const mapped = (
      await tx.query<{ profile_id: string; deletion_requested_at: Date | null }>(
        `select i.profile_id, p.deletion_requested_at
         from auth_identities i join profiles p on p.id = i.profile_id
         where i.google_subject = $1`,
        [identity.sub],
      )
    ).rows[0];
    if (mapped?.deletion_requested_at) throw new AppError(401, 'SESSION_EXPIRED', 'This account is being deleted.');
    if (mapped) {
      await tx.query('update auth_identities set email = $2 where google_subject = $1', [identity.sub, identity.email]);
      return mapped.profile_id;
    }
    const byEmail = (
      await tx.query<{ id: string; deletion_requested_at: Date | null }>(
        'select id, deletion_requested_at from profiles where lower(email) = lower($1) order by created_at limit 1',
        [identity.email],
      )
    ).rows[0];
    if (byEmail?.deletion_requested_at) throw new AppError(401, 'SESSION_EXPIRED', 'This account is being deleted.');
    const profileId = byEmail?.id ?? randomUUID();
    if (!byEmail) {
      await tx.query(
        `insert into profiles (id, display_name, avatar_url, timezone, email)
         values ($1, $2, $3, 'UTC', $4)`,
        [profileId, identity.name ?? null, identity.avatar ?? null, identity.email],
      );
    }
    await tx.query(
      `insert into auth_identities (google_subject, profile_id, email)
       values ($1, $2, $3)
       on conflict (google_subject) do nothing`,
      [identity.sub, profileId, identity.email],
    );
    return profileId;
  });
}

async function createSession(profileId: string, claims: AccessClaims) {
  const refresh = randomBytes(32).toString('base64url');
  await withWorker((tx) =>
    tx.query(
      `insert into auth_sessions (profile_id, refresh_hash, expires_at)
       values ($1, $2, now() + interval '30 days')`,
      [profileId, hashToken(refresh)],
    ),
  );
  const access = await issueAccessToken({ ...claims, sub: profileId });
  return {
    access_token: access,
    refresh_token: refresh,
    expires_in: ACCESS_SECONDS,
    expires_at: Math.floor(Date.now() / 1000) + ACCESS_SECONDS,
    token_type: 'bearer' as const,
    user: { id: profileId, email: claims.email ?? null },
  };
}

async function sessionFromGoogle(idToken: string) {
  const identity = await verifyGoogleIdToken(idToken);
  const profileId = await resolveProfile(identity);
  return createSession(profileId, {
    sub: profileId,
    email: identity.email,
    name: identity.name,
    avatar: identity.avatar,
  });
}

export function registerLogin(app: FastifyInstance) {
  app.get('/v1/auth/google/start', async () => {
    if (!googleSsoConfigured()) throw new AppError(503, 'TOOL_NOT_CONFIGURED', 'Google sign-in is not configured');
    const state = randomBytes(32).toString('base64url');
    const verifier = randomBytes(48).toString('base64url');
    const hash = sha256(state);
    const sealed = seal(loadKeyring(process.env.ENCRYPTION_KEYS), verifier, credentialAad('login', `oauth:${hash}`, 1));
    await withWorker(async (tx) => {
      await tx.query('delete from login_states where expires_at < now()');
      await tx.query(
        `insert into login_states (state_hash, verifier_ciphertext, verifier_nonce, verifier_tag, encryption_key_version, expires_at)
         values ($1, $2, $3, $4, $5, now() + interval '10 minutes')`,
        [hash, sealed.ciphertext, sealed.nonce, sealed.authTag, sealed.encryptionKeyVersion],
      );
    });
    return { data: { authorization_url: googleSsoAuthorization(state, verifier) } };
  });

  const callback = async (request: FastifyRequest, reply: FastifyReply) => {
    const query = request.query as { state?: string; code?: string; error?: string };
    const fail = `${webOrigin()}/sign-in`;
    if (!query.state || query.error || !query.code) return reply.redirect(fail, 303);
    try {
      const hash = sha256(query.state);
      const intent = await withWorker(async (tx) => {
        const row = (
          await tx.query(
            `select * from login_states
             where state_hash = $1 and consumed_at is null and expires_at > now()
             for update`,
            [hash],
          )
        ).rows[0];
        if (!row) throw new AppError(400, 'INVALID_REQUEST', 'The sign-in link expired. Please try again.');
        await tx.query('update login_states set consumed_at = now() where state_hash = $1', [hash]);
        return row;
      });
      const verifier = open(
        loadKeyring(process.env.ENCRYPTION_KEYS),
        {
          ciphertext: intent.verifier_ciphertext as Buffer,
          nonce: intent.verifier_nonce as Buffer,
          authTag: intent.verifier_tag as Buffer,
          encryptionKeyVersion: String(intent.encryption_key_version),
        },
        credentialAad('login', `oauth:${hash}`, 1),
      );
      const session = await sessionFromGoogle(await exchangeGoogleSsoCode(query.code, verifier));
      const loginCode = randomBytes(32).toString('base64url');
      await withWorker((tx) =>
        tx.query(
          `insert into login_codes (code_hash, profile_id, refresh_token, expires_at)
           values ($1, $2, $3, now() + interval '2 minutes')`,
          [hashToken(loginCode), session.user.id, packRefresh(session.refresh_token)],
        ),
      );
      const next = new URL('/auth/callback', webOrigin());
      next.searchParams.set('login_code', loginCode);
      return reply.redirect(next.toString(), 303);
    } catch {
      return reply.redirect(fail, 303);
    }
  };
  app.get('/v1/auth/google/callback', callback);
  app.get('/auth/google/callback', callback);

  app.post('/v1/auth/google/id-token', async (request) => {
    const body = request.body as { id_token?: string };
    if (!body?.id_token) throw new AppError(422, 'VALIDATION_ERROR', 'Google sign-in could not be completed');
    return { data: await sessionFromGoogle(body.id_token) };
  });

  app.post('/v1/auth/session', async (request) => {
    const body = request.body as { login_code?: string };
    if (!body?.login_code) throw new AppError(422, 'VALIDATION_ERROR', 'The sign-in link expired. Please try again.');
    const row = await withWorker(async (tx) => {
      const found = (
        await tx.query(
          `update login_codes set consumed_at = now()
           where code_hash = $1 and consumed_at is null and expires_at > now()
           returning profile_id, refresh_token`,
          [hashToken(body.login_code!)],
        )
      ).rows[0];
      if (!found) throw new AppError(401, 'UNAUTHENTICATED', 'The sign-in link expired. Please try again.');
      return found;
    });
    const profile = await withWorker(
      async (tx) =>
        (await tx.query('select id, email, display_name, avatar_url from profiles where id = $1', [row.profile_id])).rows[0],
    );
    if (!profile) throw new AppError(401, 'UNAUTHENTICATED', 'Sign in again');
    const access = await issueAccessToken({
      sub: String(profile.id),
      email: profile.email ? String(profile.email) : undefined,
      name: profile.display_name ? String(profile.display_name) : undefined,
      avatar: profile.avatar_url ? String(profile.avatar_url) : undefined,
    });
    return {
      data: {
        access_token: access,
        refresh_token: unpackRefresh(String(row.refresh_token)),
        expires_in: ACCESS_SECONDS,
        expires_at: Math.floor(Date.now() / 1000) + ACCESS_SECONDS,
        token_type: 'bearer',
        user: { id: String(profile.id), email: profile.email ?? null },
      },
    };
  });

  app.post('/v1/auth/refresh', async (request) => {
    const body = request.body as { refresh_token?: string };
    if (!body?.refresh_token) throw new AppError(401, 'UNAUTHENTICATED', 'Sign in again');
    const current = hashToken(body.refresh_token);
    const next = randomBytes(32).toString('base64url');
    const row = await withWorker(async (tx) => {
      const found = (
        await tx.query(
          `update auth_sessions set refresh_hash = $2, expires_at = now() + interval '30 days'
           where refresh_hash = $1 and expires_at > now()
           returning profile_id`,
          [current, hashToken(next)],
        )
      ).rows[0];
      if (!found) throw new AppError(401, 'SESSION_EXPIRED', 'Sign in again');
      return (
        await tx.query('select id, email, display_name, avatar_url, deletion_requested_at from profiles where id = $1', [
          found.profile_id,
        ])
      ).rows[0];
    });
    if (!row || row.deletion_requested_at) throw new AppError(401, 'SESSION_EXPIRED', 'Sign in again');
    const access = await issueAccessToken({
      sub: String(row.id),
      email: row.email ? String(row.email) : undefined,
      name: row.display_name ? String(row.display_name) : undefined,
      avatar: row.avatar_url ? String(row.avatar_url) : undefined,
    });
    return {
      data: {
        access_token: access,
        refresh_token: next,
        expires_in: ACCESS_SECONDS,
        expires_at: Math.floor(Date.now() / 1000) + ACCESS_SECONDS,
        token_type: 'bearer',
        user: { id: String(row.id), email: row.email ?? null },
      },
    };
  });

  app.post('/v1/auth/logout', async (request) => {
    const body = request.body as { refresh_token?: string };
    if (body?.refresh_token) {
      await withWorker((tx) => tx.query('delete from auth_sessions where refresh_hash = $1', [hashToken(body.refresh_token!)]));
    }
    return { data: { ok: true } };
  });
}

export async function revokeAuthUser(userId: string) {
  await withWorker(async (tx) => {
    await tx.query('delete from auth_sessions where profile_id = $1', [userId]);
    await tx.query('delete from login_codes where profile_id = $1', [userId]);
    await tx.query('delete from auth_identities where profile_id = $1', [userId]);
  });
}