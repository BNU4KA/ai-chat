CREATE TABLE auth_identities (
  google_subject text PRIMARY KEY,
  profile_id uuid NOT NULL UNIQUE REFERENCES profiles (id) ON DELETE CASCADE,
  email text,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE auth_sessions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  profile_id uuid NOT NULL REFERENCES profiles (id) ON DELETE CASCADE,
  refresh_hash text NOT NULL UNIQUE,
  expires_at timestamptz NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE login_states (
  state_hash text PRIMARY KEY,
  verifier_ciphertext bytea NOT NULL,
  verifier_nonce bytea NOT NULL,
  verifier_tag bytea NOT NULL,
  encryption_key_version text NOT NULL,
  expires_at timestamptz NOT NULL,
  consumed_at timestamptz
);

CREATE TABLE login_codes (
  code_hash text PRIMARY KEY,
  profile_id uuid NOT NULL REFERENCES profiles (id) ON DELETE CASCADE,
  refresh_token text NOT NULL,
  expires_at timestamptz NOT NULL,
  consumed_at timestamptz
);

ALTER TABLE auth_identities ENABLE ROW LEVEL SECURITY;
ALTER TABLE auth_identities FORCE ROW LEVEL SECURITY;
ALTER TABLE auth_sessions ENABLE ROW LEVEL SECURITY;
ALTER TABLE auth_sessions FORCE ROW LEVEL SECURITY;
ALTER TABLE login_states ENABLE ROW LEVEL SECURITY;
ALTER TABLE login_states FORCE ROW LEVEL SECURITY;
ALTER TABLE login_codes ENABLE ROW LEVEL SECURITY;
ALTER TABLE login_codes FORCE ROW LEVEL SECURITY;

CREATE POLICY auth_identities_worker ON auth_identities TO app_worker USING (true) WITH CHECK (true);
CREATE POLICY auth_sessions_worker ON auth_sessions TO app_worker USING (true) WITH CHECK (true);
CREATE POLICY login_states_worker ON login_states TO app_worker USING (true) WITH CHECK (true);
CREATE POLICY login_codes_worker ON login_codes TO app_worker USING (true) WITH CHECK (true);

GRANT SELECT, INSERT, UPDATE, DELETE ON auth_identities, auth_sessions, login_states, login_codes TO app_worker;

DO $$ BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon') THEN
    REVOKE ALL ON auth_identities, auth_sessions, login_states, login_codes FROM anon;
  END IF;
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated') THEN
    REVOKE ALL ON auth_identities, auth_sessions, login_states, login_codes FROM authenticated;
  END IF;
END $$;
