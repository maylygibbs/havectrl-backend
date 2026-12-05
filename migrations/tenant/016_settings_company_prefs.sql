ALTER TABLE branding
  ADD COLUMN IF NOT EXISTS legal_name text NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS tax_id text NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS address text NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS contact_email text NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS contact_phone text NOT NULL DEFAULT '';

ALTER TABLE identity.users
  ADD COLUMN IF NOT EXISTS presentation_zone text NOT NULL DEFAULT 'UTC',
  ADD COLUMN IF NOT EXISTS presentation_date text NOT NULL DEFAULT 'DMY',
  ADD COLUMN IF NOT EXISTS presentation_clock text NOT NULL DEFAULT '24';

CREATE TABLE IF NOT EXISTS identity.settings_audit (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  actor_email   text NOT NULL,
  action        text NOT NULL,
  target        text NOT NULL,
  before_value  jsonb NOT NULL DEFAULT '{}'::jsonb,
  after_value   jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at    timestamptz NOT NULL DEFAULT now()
);
