CREATE TABLE ui_image_galleries (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  owner_id uuid NOT NULL,
  message_id uuid NOT NULL,
  query text NOT NULL CHECK (char_length(query) BETWEEN 1 AND 180),
  status text NOT NULL DEFAULT 'queued' CHECK (status IN ('queued', 'processing', 'ready', 'unavailable')),
  assets jsonb NOT NULL DEFAULT '[]'::jsonb
    CHECK (jsonb_typeof(assets) = 'array' AND jsonb_array_length(assets) <= 3),
  deadline_at timestamptz NOT NULL DEFAULT (now() + interval '2 minutes'),
  UNIQUE (message_id),
  FOREIGN KEY (message_id, owner_id) REFERENCES messages (id, owner_id) ON DELETE CASCADE
);
CREATE INDEX ui_image_galleries_owner_idx ON ui_image_galleries (owner_id);
ALTER TABLE ui_image_galleries ENABLE ROW LEVEL SECURITY;
ALTER TABLE ui_image_galleries FORCE ROW LEVEL SECURITY;
CREATE POLICY owner_access ON ui_image_galleries FOR SELECT TO app_api
  USING (owner_id = NULLIF(current_setting('app.owner_id', true), '')::uuid);
CREATE POLICY worker_access ON ui_image_galleries TO app_worker USING (true) WITH CHECK (true);
GRANT SELECT ON ui_image_galleries TO app_api;
GRANT SELECT, INSERT, UPDATE, DELETE ON ui_image_galleries TO app_worker;
DO $$ BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon') THEN REVOKE ALL ON ui_image_galleries FROM anon; END IF;
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated') THEN REVOKE ALL ON ui_image_galleries FROM authenticated; END IF;
END $$;
