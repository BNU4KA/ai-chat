import { createRemoteJWKSet, jwtVerify, SignJWT } from 'jose';
import { AppError } from '@ai-chat/contracts';

export type AccessClaims = {
  sub: string;
  email?: string;
  name?: string;
  avatar?: string;
};

declare module 'fastify' {
  interface FastifyRequest {
    ownerId: string;
    claims: AccessClaims;
  }
}

const googleJwks = createRemoteJWKSet(new URL('https://www.googleapis.com/oauth2/v3/certs'));

export function assertRuntimeIsProductionSafe(): void {
  if (process.env.NODE_ENV !== 'production') return;
  if (process.env.AI_CHAT_TEST_JWT_SECRET || process.env.AI_CHAT_STORAGE === 'memory' || process.env.AI_CHAT_MODEL_ADAPTER) {
    throw new Error('Test adapters and test tokens cannot start in production');
  }
}

function accessSecret(): Uint8Array {
  const secret = process.env.AUTH_JWT_SECRET;
  if (!secret) throw new AppError(401, 'UNAUTHENTICATED', 'Sign-in is not configured');
  return new TextEncoder().encode(secret);
}

function issuer(): string {
  return (process.env.PUBLIC_API_URL ?? process.env.EXPO_PUBLIC_API_URL ?? 'http://localhost:3001').replace(/\/$/, '');
}

export async function issueAccessToken(claims: AccessClaims): Promise<string> {
  return new SignJWT({
    email: claims.email,
    name: claims.name,
    avatar: claims.avatar,
  })
    .setProtectedHeader({ alg: 'HS256', typ: 'JWT' })
    .setSubject(claims.sub)
    .setIssuer(issuer())
    .setAudience('authenticated')
    .setIssuedAt()
    .setExpirationTime('1h')
    .sign(accessSecret());
}

export async function verifyAccessToken(token: string): Promise<AccessClaims> {
  assertRuntimeIsProductionSafe();
  const audience = 'authenticated';
  const testSecret = process.env.AI_CHAT_TEST_JWT_SECRET;
  if (testSecret) {
    if (process.env.NODE_ENV === 'production') {
      throw new Error('Test tokens cannot be verified in production');
    }
    const testIssuer = process.env.AI_CHAT_TEST_JWT_ISSUER ?? 'http://localhost/auth/v1';
    const { payload } = await jwtVerify(token, new TextEncoder().encode(testSecret), { issuer: testIssuer, audience });
    return claimsFrom(payload.sub, payload);
  }
  const { payload } = await jwtVerify(token, accessSecret(), { issuer: issuer(), audience });
  return claimsFrom(payload.sub, payload);
}

export async function verifyGoogleIdToken(token: string): Promise<AccessClaims & { email: string }> {
  const audience = process.env.GOOGLE_OAUTH_CLIENT_ID ?? process.env.EXPO_PUBLIC_GOOGLE_WEB_CLIENT_ID;
  if (!audience) throw new AppError(503, 'TOOL_NOT_CONFIGURED', 'Google sign-in is not configured');
  const { payload } = await jwtVerify(token, googleJwks, {
    issuer: ['https://accounts.google.com', 'accounts.google.com'],
    audience,
  });
  if (payload.email_verified !== true || typeof payload.email !== 'string' || typeof payload.sub !== 'string') {
    throw new AppError(401, 'UNAUTHENTICATED', 'Google sign-in could not be completed');
  }
  return {
    sub: payload.sub,
    email: payload.email,
    name: typeof payload.name === 'string' ? payload.name : undefined,
    avatar: allowAvatar(typeof payload.picture === 'string' ? payload.picture : undefined),
  };
}

function claimsFrom(sub: unknown, payload: Record<string, unknown>): AccessClaims {
  if (typeof sub !== 'string' || !/^[0-9a-f-]{36}$/i.test(sub)) {
    throw new AppError(401, 'UNAUTHENTICATED', 'Session is not valid');
  }
  const metadata = (payload.user_metadata ?? {}) as { full_name?: string; name?: string; avatar_url?: string; email?: string };
  const email = typeof payload.email === 'string' ? payload.email : metadata.email;
  const name = typeof payload.name === 'string' ? payload.name : metadata.full_name ?? metadata.name;
  const avatar = typeof payload.avatar === 'string' ? payload.avatar : metadata.avatar_url;
  return {
    sub,
    email,
    name,
    avatar: allowAvatar(avatar),
  };
}

export function isAdminEmail(email?: string | null): boolean {
  const normalized = email?.trim().toLowerCase();
  if (!normalized) return false;
  const allowed = (process.env.ADMIN_EMAILS ?? '')
    .split(',')
    .map((item) => item.trim().toLowerCase())
    .filter((item) => item.length > 0);
  return allowed.includes(normalized);
}

export function requireAdmin(request: { claims: AccessClaims }): void {
  if (!isAdminEmail(request.claims.email)) {
    throw new AppError(403, 'FORBIDDEN', 'Admin access required');
  }
}

function allowAvatar(value: string | undefined): string | undefined {
  if (!value) return undefined;
  try {
    const url = new URL(value);
    if (url.protocol !== 'https:') return undefined;
    if (url.hostname !== 'googleusercontent.com' && !url.hostname.endsWith('.googleusercontent.com')) return undefined;
    return url.toString();
  } catch {
    return undefined;
  }
}
