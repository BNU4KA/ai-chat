# ADR-003: Host identity, database, and files on the application VPS

Status: accepted (owner decision, 2026-12-22).

## Context

The hosted Supabase project exhausted its egress quota. Auth, Storage, and JWKS HTTP APIs returned `402 exceed_egress_quota`. The application used Supabase only for Google sign-in, PostgreSQL, and private files. The owner will not upgrade the Supabase plan.

## Decision

- Issue Google SSO sessions from the existing Fastify API with HS256 JWTs.
- Run PostgreSQL on the same VPS as the API and worker.
- Store private objects on local disk and serve them through short-lived HMAC capability URLs.
- Keep Expo, pg, pg-boss, RLS roles, Gmail/Calendar OAuth, and existing profile UUIDs.

## Consequences

Users sign in with Google again after cutover. Hosted Supabase Auth sessions are not preserved. Backups must include the local database, object directory, and `ENCRYPTION_KEYS`.
