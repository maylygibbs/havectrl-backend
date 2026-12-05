-- Aircraft master file: identity, catalog, equipment, usage, revisions.
-- Existing rows stay aircraft / active with unknown optional fields.

ALTER TABLE aircraft.aircraft
  ALTER COLUMN serial_number DROP NOT NULL,
  ADD COLUMN IF NOT EXISTS kind text NOT NULL DEFAULT 'aircraft',
  ADD COLUMN IF NOT EXISTS record_status text NOT NULL DEFAULT 'active',
  ADD COLUMN IF NOT EXISTS manufacturer text,
  ADD COLUMN IF NOT EXISTS type_designator text,
  ADD COLUMN IF NOT EXISTS serial_pending text,
  ADD COLUMN IF NOT EXISTS display_name text,
  ADD COLUMN IF NOT EXISTS country text,
  ADD COLUMN IF NOT EXISTS owner text,
  ADD COLUMN IF NOT EXISTS operator text,
  ADD COLUMN IF NOT EXISTS relationship text NOT NULL DEFAULT 'own',
  ADD COLUMN IF NOT EXISTS year integer,
  ADD COLUMN IF NOT EXISTS seats integer,
  ADD COLUMN IF NOT EXISTS operations boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS training boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS technical_source text,
  ADD COLUMN IF NOT EXISTS restrictions text,
  ADD COLUMN IF NOT EXISTS location text,
  ADD COLUMN IF NOT EXISTS movement text NOT NULL DEFAULT 'unknown',
  ADD COLUMN IF NOT EXISTS configuration text,
  ADD COLUMN IF NOT EXISTS device_class text,
  ADD COLUMN IF NOT EXISTS qualification text,
  ADD COLUMN IF NOT EXISTS software text,
  ADD COLUMN IF NOT EXISTS approval_expiry date,
  ADD COLUMN IF NOT EXISTS effective_on date,
  ADD COLUMN IF NOT EXISTS notes text,
  ADD COLUMN IF NOT EXISTS revision integer NOT NULL DEFAULT 1;

CREATE TABLE IF NOT EXISTS aircraft.models (
  id               uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  code             text NOT NULL,
  manufacturer     text,
  type_designator  text,
  notes            text,
  deleted_at       timestamptz
);

CREATE UNIQUE INDEX IF NOT EXISTS aircraft_models_code_alive_idx
  ON aircraft.models (lower(code))
  WHERE deleted_at IS NULL;

CREATE TABLE IF NOT EXISTS aircraft.aliases (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  aircraft_id   uuid NOT NULL REFERENCES aircraft.aircraft (id),
  registration  text NOT NULL,
  created_at    timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS aircraft_aliases_aircraft_idx
  ON aircraft.aliases (aircraft_id);

CREATE INDEX IF NOT EXISTS aircraft_aliases_registration_idx
  ON aircraft.aliases (registration);

ALTER TABLE aircraft.documents
  ADD COLUMN IF NOT EXISTS category text,
  ADD COLUMN IF NOT EXISTS document_number text,
  ADD COLUMN IF NOT EXISTS issuer text,
  ADD COLUMN IF NOT EXISTS country text,
  ADD COLUMN IF NOT EXISTS language text,
  ADD COLUMN IF NOT EXISTS version text,
  ADD COLUMN IF NOT EXISTS issued_on date,
  ADD COLUMN IF NOT EXISTS effective_on date,
  ADD COLUMN IF NOT EXISTS no_expiry_reason text,
  ADD COLUMN IF NOT EXISTS applicability text,
  ADD COLUMN IF NOT EXISTS required boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS equipment_id uuid,
  ADD COLUMN IF NOT EXISTS review text NOT NULL DEFAULT 'draft',
  ADD COLUMN IF NOT EXISTS review_note text,
  ADD COLUMN IF NOT EXISTS replaces_id uuid REFERENCES aircraft.documents (id);

CREATE TABLE IF NOT EXISTS aircraft.equipment (
  id                 uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  aircraft_id        uuid NOT NULL REFERENCES aircraft.aircraft (id),
  kind               text NOT NULL,
  title              text NOT NULL,
  category           text,
  manufacturer       text,
  model              text,
  part_number        text,
  serial             text,
  quantity           integer NOT NULL DEFAULT 1,
  unit               text,
  location           text,
  capacity           text,
  condition          text NOT NULL DEFAULT 'unknown',
  installed_on       date,
  removed_on         date,
  expires_on         date,
  inspection_on      date,
  service_on         date,
  test_on            date,
  replacement_on     date,
  limit_minutes      integer,
  limit_cycles       integer,
  control_reference  text,
  source             text,
  responsible        text,
  notes              text,
  deleted_at         timestamptz
);

CREATE INDEX IF NOT EXISTS aircraft_equipment_alive_idx
  ON aircraft.equipment (aircraft_id)
  WHERE deleted_at IS NULL;

ALTER TABLE aircraft.documents
  DROP CONSTRAINT IF EXISTS aircraft_documents_equipment_id_fkey;

ALTER TABLE aircraft.documents
  ADD CONSTRAINT aircraft_documents_equipment_id_fkey
  FOREIGN KEY (equipment_id) REFERENCES aircraft.equipment (id);

CREATE TABLE IF NOT EXISTS aircraft.usage (
  id                      uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  aircraft_id             uuid NOT NULL REFERENCES aircraft.aircraft (id),
  title                   text NOT NULL,
  usage_date              date NOT NULL,
  kind                    text NOT NULL,
  reference               text NOT NULL,
  source                  text NOT NULL,
  minutes                 integer,
  block_minutes           integer,
  cycles                  integer,
  route                   text,
  registration_snapshot   text,
  review                  text NOT NULL DEFAULT 'pending',
  review_note             text,
  responsible             text,
  notes                   text,
  deleted_at              timestamptz
);

CREATE UNIQUE INDEX IF NOT EXISTS aircraft_usage_reference_alive_idx
  ON aircraft.usage (aircraft_id, lower(reference))
  WHERE deleted_at IS NULL;

CREATE TABLE IF NOT EXISTS aircraft.revisions (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  aircraft_id   uuid NOT NULL REFERENCES aircraft.aircraft (id),
  record_kind   text NOT NULL,
  record_id     uuid,
  revision      integer NOT NULL,
  actor_email   text,
  reason        text,
  payload       jsonb NOT NULL,
  created_at    timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS aircraft_revisions_asset_idx
  ON aircraft.revisions (aircraft_id, created_at DESC);

ALTER TABLE maint.discrepancies
  ADD COLUMN IF NOT EXISTS severity text NOT NULL DEFAULT 'observation',
  ADD COLUMN IF NOT EXISTS location text,
  ADD COLUMN IF NOT EXISTS flight_reference text;
