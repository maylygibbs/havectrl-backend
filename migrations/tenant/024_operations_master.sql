-- Operations master: parties, quantities, obligations, tasks, revisions and the internal status cycle.

CREATE TABLE IF NOT EXISTS ops.parties (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name          text NOT NULL,
  kind          text NOT NULL,
  contact       text NOT NULL DEFAULT '',
  verified      boolean NOT NULL DEFAULT false,
  verification  text NOT NULL DEFAULT '',
  revision      integer NOT NULL DEFAULT 1,
  created_at    timestamptz NOT NULL DEFAULT now(),
  deleted_at    timestamptz
);

ALTER TABLE ops.services
  ADD COLUMN IF NOT EXISTS party_id uuid REFERENCES ops.parties (id),
  ADD COLUMN IF NOT EXISTS title text NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS reference text NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS due_on date,
  ADD COLUMN IF NOT EXISTS quantity numeric(18,6) NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS unit text NOT NULL DEFAULT 'service',
  ADD COLUMN IF NOT EXISTS fuel_type text NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS delivered_quantity numeric(18,6) NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS requested_at timestamptz,
  ADD COLUMN IF NOT EXISTS channel text NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS recipient text NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS message text NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS provider_reference text NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS received_at timestamptz,
  ADD COLUMN IF NOT EXISTS receiver text NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS verification text NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS short_close_reason text NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS zero_reason text NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS reason text NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS revision integer NOT NULL DEFAULT 1;

UPDATE ops.services SET status = 'delivered' WHERE status = 'received';
UPDATE ops.services SET status = 'validated' WHERE kind = 'fee' AND status IN ('confirmed', 'delivered');
UPDATE ops.services SET status = 'pending_validation' WHERE kind = 'fee' AND status IN ('quoted');
UPDATE ops.services SET status = 'draft' WHERE kind = 'fee' AND status IN ('requested');

ALTER TABLE ops.expenses
  ADD COLUMN IF NOT EXISTS party_id uuid REFERENCES ops.parties (id),
  ADD COLUMN IF NOT EXISTS payer text NOT NULL DEFAULT 'company',
  ADD COLUMN IF NOT EXISTS reference text NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS due_on date,
  ADD COLUMN IF NOT EXISTS verification text NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS reason text NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS zero_reason text NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS source_service_id uuid REFERENCES ops.services (id),
  ADD COLUMN IF NOT EXISTS supersedes_id uuid REFERENCES ops.expenses (id),
  ADD COLUMN IF NOT EXISTS revision integer NOT NULL DEFAULT 1;

ALTER TABLE ops.payments
  ADD COLUMN IF NOT EXISTS verification text NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS reason text NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS revision integer NOT NULL DEFAULT 1;

CREATE TABLE IF NOT EXISTS ops.obligations (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  record_kind   text NOT NULL,
  record_id     uuid NOT NULL,
  party_id      uuid REFERENCES ops.parties (id),
  amount        numeric(12,2) NOT NULL,
  currency      text NOT NULL,
  due_on        date,
  created_at    timestamptz NOT NULL DEFAULT now(),
  deleted_at    timestamptz,
  UNIQUE (record_kind, record_id)
);

CREATE TABLE IF NOT EXISTS ops.tasks (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  title         text NOT NULL,
  due_on        date,
  responsible   text NOT NULL DEFAULT '',
  status        text NOT NULL DEFAULT 'pending',
  flight_id     uuid REFERENCES flights.flights (id),
  notes         text NOT NULL DEFAULT '',
  reason        text NOT NULL DEFAULT '',
  created_at    timestamptz NOT NULL DEFAULT now(),
  deleted_at    timestamptz
);

CREATE TABLE IF NOT EXISTS ops.revisions (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  record_kind   text NOT NULL,
  record_id     uuid NOT NULL,
  revision      integer NOT NULL,
  actor_email   text,
  reason        text,
  payload       jsonb NOT NULL,
  created_at    timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS ops_revisions_record_idx
  ON ops.revisions (record_kind, record_id, created_at DESC);

CREATE INDEX IF NOT EXISTS ops_tasks_alive_idx
  ON ops.tasks (due_on)
  WHERE deleted_at IS NULL;
