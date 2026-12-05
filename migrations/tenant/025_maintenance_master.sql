-- Maintenance master: remaining time, discrepancy events, WO steps,
-- Mx log review, material requests, releases and an append-only trail.
-- Warehouse stock and purchase approval stay out (duda 3).

ALTER TABLE maint.inspections
  ADD COLUMN IF NOT EXISTS interval_hours numeric(10,1),
  ADD COLUMN IF NOT EXISTS interval_days integer,
  ADD COLUMN IF NOT EXISTS alert_hours numeric(10,1),
  ADD COLUMN IF NOT EXISTS notes text NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS completed_at timestamptz,
  ADD COLUMN IF NOT EXISTS completed_by text,
  ADD COLUMN IF NOT EXISTS reason text NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS revision integer NOT NULL DEFAULT 1;

ALTER TABLE maint.discrepancies
  ADD COLUMN IF NOT EXISTS defer_reference text NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS defer_category text NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS reason text NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS revision integer NOT NULL DEFAULT 1;

ALTER TABLE maint.work_orders
  ADD COLUMN IF NOT EXISTS notes text NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS blocked boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS block_reason text NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS reason text NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS revision integer NOT NULL DEFAULT 1;

ALTER TABLE flights.logs
  ADD COLUMN IF NOT EXISTS mx_review_status text NOT NULL DEFAULT 'pending',
  ADD COLUMN IF NOT EXISTS mx_review_note text NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS mx_reviewed_by text,
  ADD COLUMN IF NOT EXISTS mx_reviewed_at timestamptz;

CREATE TABLE IF NOT EXISTS maint.discrepancy_events (
  id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  discrepancy_id  uuid NOT NULL REFERENCES maint.discrepancies (id),
  kind            text NOT NULL,
  note            text NOT NULL,
  evidence        text NOT NULL DEFAULT '',
  actor           text NOT NULL,
  created_at      timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS maint_discrepancy_events_idx
  ON maint.discrepancy_events (discrepancy_id, created_at);

CREATE TABLE IF NOT EXISTS maint.work_order_steps (
  id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  work_order_id   uuid NOT NULL REFERENCES maint.work_orders (id),
  title           text NOT NULL,
  status          text NOT NULL DEFAULT 'open',
  evidence        text NOT NULL DEFAULT '',
  signed_by       text NOT NULL DEFAULT '',
  sort_order      integer NOT NULL DEFAULT 0,
  created_at      timestamptz NOT NULL DEFAULT now(),
  deleted_at      timestamptz
);

CREATE INDEX IF NOT EXISTS maint_work_order_steps_alive_idx
  ON maint.work_order_steps (work_order_id)
  WHERE deleted_at IS NULL;

CREATE TABLE IF NOT EXISTS maint.material_requests (
  id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  aircraft_id     uuid NOT NULL REFERENCES aircraft.aircraft (id),
  equipment_id    uuid REFERENCES aircraft.equipment (id),
  work_order_id   uuid REFERENCES maint.work_orders (id),
  title           text NOT NULL,
  quantity        integer NOT NULL DEFAULT 1,
  unit            text NOT NULL DEFAULT 'unit',
  notes           text NOT NULL DEFAULT '',
  status          text NOT NULL DEFAULT 'requested',
  requested_by    text NOT NULL,
  reason          text NOT NULL DEFAULT '',
  revision        integer NOT NULL DEFAULT 1,
  created_at      timestamptz NOT NULL DEFAULT now(),
  deleted_at      timestamptz
);

CREATE INDEX IF NOT EXISTS maint_material_requests_alive_idx
  ON maint.material_requests (aircraft_id)
  WHERE deleted_at IS NULL;

CREATE TABLE IF NOT EXISTS maint.releases (
  id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  aircraft_id     uuid NOT NULL REFERENCES aircraft.aircraft (id),
  discrepancy_id  uuid REFERENCES maint.discrepancies (id),
  work_order_id   uuid REFERENCES maint.work_orders (id),
  statement       text NOT NULL,
  evidence        text NOT NULL,
  released_by     text NOT NULL,
  created_at      timestamptz NOT NULL DEFAULT now(),
  deleted_at      timestamptz
);

CREATE INDEX IF NOT EXISTS maint_releases_alive_idx
  ON maint.releases (aircraft_id)
  WHERE deleted_at IS NULL;

CREATE TABLE IF NOT EXISTS maint.revisions (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  record_kind   text NOT NULL,
  record_id     uuid NOT NULL,
  revision      integer NOT NULL,
  actor_email   text,
  reason        text NOT NULL DEFAULT '',
  payload       jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at    timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS maint_revisions_record_idx
  ON maint.revisions (record_kind, record_id, created_at DESC);
