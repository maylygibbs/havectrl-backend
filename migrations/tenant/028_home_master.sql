-- Home: acknowledging an alert confirms it was read. It does not
-- close the cause or extend a validity.

CREATE SCHEMA IF NOT EXISTS home;

CREATE TABLE IF NOT EXISTS home.acknowledgments (
  id                 uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  alert_key          text NOT NULL,
  actor_email        text NOT NULL,
  acknowledged_at    timestamptz NOT NULL DEFAULT now()
);

CREATE UNIQUE INDEX IF NOT EXISTS home_ack_live_idx
  ON home.acknowledgments (alert_key, actor_email);
