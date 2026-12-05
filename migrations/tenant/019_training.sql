-- Training center and directory membership of a person (Crew and/or Training).

ALTER TABLE crew.workers
  ADD COLUMN IF NOT EXISTS listings text[] NOT NULL DEFAULT ARRAY['crew']::text[];

UPDATE crew.workers
SET listings = ARRAY['crew']::text[]
WHERE listings IS NULL OR listings = '{}'::text[];

ALTER TABLE crew.workers
  DROP CONSTRAINT IF EXISTS workers_listings_valid;

ALTER TABLE crew.workers
  ADD CONSTRAINT workers_listings_valid CHECK (
    listings <> '{}'::text[]
    AND listings <@ ARRAY['crew', 'training']::text[]
  );

CREATE INDEX IF NOT EXISTS crew_workers_listings_idx
  ON crew.workers USING gin (listings)
  WHERE deleted_at IS NULL;

CREATE SCHEMA IF NOT EXISTS training;

CREATE TABLE IF NOT EXISTS training.programs (
  id                 uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  code               text NOT NULL,
  edition            text NOT NULL,
  title              text NOT NULL,
  audience           text NOT NULL DEFAULT 'both',
  responsible        text NOT NULL DEFAULT '',
  platform           text NOT NULL DEFAULT '',
  source             text NOT NULL DEFAULT '',
  description        text NOT NULL DEFAULT '',
  requirements       text NOT NULL DEFAULT '',
  completion_rules   text NOT NULL DEFAULT '',
  status             text NOT NULL DEFAULT 'draft',
  deleted_at         timestamptz
);

CREATE TABLE IF NOT EXISTS training.courses (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  program_id    uuid NOT NULL REFERENCES training.programs (id),
  code          text NOT NULL,
  title         text NOT NULL,
  starts_on     date,
  ends_on       date,
  capacity      integer NOT NULL,
  site          text NOT NULL DEFAULT '',
  provider      text NOT NULL DEFAULT '',
  responsible   text NOT NULL DEFAULT '',
  status        text NOT NULL DEFAULT 'draft',
  deleted_at    timestamptz
);

CREATE TABLE IF NOT EXISTS training.participants (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  worker_id     uuid NOT NULL UNIQUE REFERENCES crew.workers (id),
  code          text NOT NULL,
  type          text NOT NULL,
  contact       text NOT NULL DEFAULT '',
  company       text NOT NULL DEFAULT '',
  status        text NOT NULL DEFAULT 'active',
  deleted_at    timestamptz
);

CREATE UNIQUE INDEX IF NOT EXISTS training_participants_code_live_idx
  ON training.participants (code)
  WHERE deleted_at IS NULL;

CREATE TABLE IF NOT EXISTS training.enrollments (
  id               uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  participant_id   uuid NOT NULL REFERENCES training.participants (id),
  course_id        uuid NOT NULL REFERENCES training.courses (id),
  enrolled_on      date,
  notes            text NOT NULL DEFAULT '',
  status           text NOT NULL DEFAULT 'pending',
  deleted_at       timestamptz
);

CREATE UNIQUE INDEX IF NOT EXISTS training_enrollments_live_idx
  ON training.enrollments (participant_id, course_id)
  WHERE deleted_at IS NULL AND status <> 'withdrawn';

CREATE TABLE IF NOT EXISTS training.sessions (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  course_id     uuid NOT NULL REFERENCES training.courses (id),
  title         text NOT NULL,
  activity      text NOT NULL,
  starts_at     timestamptz,
  ends_at       timestamptz,
  zone          text NOT NULL DEFAULT 'America/Caracas',
  location      text NOT NULL DEFAULT '',
  preparation   text NOT NULL DEFAULT '',
  status        text NOT NULL DEFAULT 'draft',
  deleted_at    timestamptz
);

CREATE TABLE IF NOT EXISTS training.templates (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  program_id    uuid NOT NULL REFERENCES training.programs (id),
  code          text NOT NULL,
  edition       text NOT NULL,
  title         text NOT NULL,
  minimum       numeric,
  status        text NOT NULL DEFAULT 'draft',
  deleted_at    timestamptz
);

CREATE TABLE IF NOT EXISTS training.assessments (
  id               uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  enrollment_id    uuid NOT NULL REFERENCES training.enrollments (id),
  template_id      uuid NOT NULL REFERENCES training.templates (id),
  session_id       uuid REFERENCES training.sessions (id),
  attempt          integer NOT NULL DEFAULT 1,
  observations     text NOT NULL DEFAULT '',
  status           text NOT NULL DEFAULT 'draft',
  deleted_at       timestamptz
);

CREATE TABLE IF NOT EXISTS training.documents (
  id               uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  participant_id   uuid NOT NULL REFERENCES training.participants (id),
  title            text NOT NULL,
  edition          text NOT NULL,
  issued_on        date,
  expires_on       date,
  comment          text NOT NULL DEFAULT '',
  internal_note    text NOT NULL DEFAULT '',
  status           text NOT NULL DEFAULT 'draft',
  deleted_at       timestamptz
);
