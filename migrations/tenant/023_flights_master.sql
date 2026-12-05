-- Flights master: ICAO/INAC plan form, ATS messages, manifest, W&B sheet, LOG confirm, offline events.

ALTER TABLE flights.flight_plans
  ADD COLUMN IF NOT EXISTS form jsonb NOT NULL DEFAULT '{}'::jsonb,
  ADD COLUMN IF NOT EXISTS message text NOT NULL DEFAULT 'FPL',
  ADD COLUMN IF NOT EXISTS format text NOT NULL DEFAULT 'icao',
  ADD COLUMN IF NOT EXISTS presentation_status text NOT NULL DEFAULT 'draft',
  ADD COLUMN IF NOT EXISTS evidence text NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS passengers jsonb NOT NULL DEFAULT '[]'::jsonb,
  ADD COLUMN IF NOT EXISTS notes text NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS revision integer NOT NULL DEFAULT 1,
  ADD COLUMN IF NOT EXISTS filed_at timestamptz;

UPDATE flights.flight_plans
SET form = jsonb_build_object(
      'format', CASE WHEN profile = 'venezuela' THEN 'inac' ELSE 'icao' END,
      'identification', identification,
      'route', route,
      'departure', '',
      'destination', ''
    ),
    format = CASE WHEN profile = 'venezuela' THEN 'inac' ELSE 'icao' END,
    presentation_status = COALESCE(NULLIF(fpl_status, ''), 'draft')
WHERE form = '{}'::jsonb;

ALTER TABLE flights.logs
  ADD COLUMN IF NOT EXISTS book text NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS night_minutes integer NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS instrument_minutes integer NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS confirmed_at timestamptz,
  ADD COLUMN IF NOT EXISTS confirmed_by text,
  ADD COLUMN IF NOT EXISTS reason text NOT NULL DEFAULT '';

CREATE TABLE IF NOT EXISTS flights.weight_balance (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  flight_id     uuid UNIQUE NOT NULL REFERENCES flights.flights (id),
  source        text NOT NULL,
  basic_mass    numeric(12,3) NOT NULL,
  basic_arm     numeric(12,4) NOT NULL,
  max_mass      numeric(12,3) NOT NULL,
  min_cg        numeric(12,4) NOT NULL,
  max_cg        numeric(12,4) NOT NULL,
  stations      jsonb NOT NULL DEFAULT '[]'::jsonb,
  mass          numeric(12,3) NOT NULL,
  moment        numeric(14,4) NOT NULL,
  cg            numeric(12,4) NOT NULL,
  within_limits boolean NOT NULL DEFAULT false,
  notes         text NOT NULL DEFAULT '',
  revision      integer NOT NULL DEFAULT 1,
  created_at    timestamptz NOT NULL DEFAULT now(),
  deleted_at    timestamptz
);

CREATE TABLE IF NOT EXISTS flights.offline_events (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  flight_id     uuid REFERENCES flights.flights (id),
  occurred_at   timestamptz NOT NULL,
  kind          text NOT NULL,
  payload       jsonb NOT NULL DEFAULT '{}'::jsonb,
  author_email  text,
  synced_at     timestamptz NOT NULL DEFAULT now(),
  deleted_at    timestamptz
);

CREATE INDEX IF NOT EXISTS flights_offline_occurred_idx
  ON flights.offline_events (occurred_at DESC)
  WHERE deleted_at IS NULL;

CREATE TABLE IF NOT EXISTS flights.revisions (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  record_kind   text NOT NULL,
  record_id     uuid NOT NULL,
  revision      integer NOT NULL,
  actor_email   text,
  reason        text,
  payload       jsonb NOT NULL,
  created_at    timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS flights_revisions_record_idx
  ON flights.revisions (record_kind, record_id, created_at DESC);
