-- Training master: session life, Training assets, simulator log,
-- attendance, credits (not Flights LOG), scores, merit, internal
-- certificates, materials and center quality notes.

ALTER TABLE training.sessions
  ADD COLUMN IF NOT EXISTS aircraft_id uuid REFERENCES aircraft.aircraft (id),
  ADD COLUMN IF NOT EXISTS instructor_id uuid REFERENCES crew.workers (id),
  ADD COLUMN IF NOT EXISTS sim_device text NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS sim_minutes integer,
  ADD COLUMN IF NOT EXISTS sim_note text NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS signed_at timestamptz,
  ADD COLUMN IF NOT EXISTS signed_by text NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS credited_at timestamptz;

CREATE INDEX IF NOT EXISTS training_sessions_aircraft_live_idx
  ON training.sessions (aircraft_id, starts_at)
  WHERE deleted_at IS NULL AND aircraft_id IS NOT NULL;

CREATE INDEX IF NOT EXISTS training_sessions_instructor_live_idx
  ON training.sessions (instructor_id, starts_at)
  WHERE deleted_at IS NULL AND instructor_id IS NOT NULL;

ALTER TABLE training.assessments
  ADD COLUMN IF NOT EXISTS score numeric,
  ADD COLUMN IF NOT EXISTS outcome text NOT NULL DEFAULT 'pending';

CREATE TABLE IF NOT EXISTS training.attendance (
  id               uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  session_id       uuid NOT NULL REFERENCES training.sessions (id),
  enrollment_id    uuid NOT NULL REFERENCES training.enrollments (id),
  state            text NOT NULL,
  minutes          integer,
  notes            text NOT NULL DEFAULT '',
  deleted_at       timestamptz
);

CREATE UNIQUE INDEX IF NOT EXISTS training_attendance_live_idx
  ON training.attendance (session_id, enrollment_id)
  WHERE deleted_at IS NULL;

CREATE TABLE IF NOT EXISTS training.credits (
  id               uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  session_id       uuid NOT NULL REFERENCES training.sessions (id),
  enrollment_id    uuid NOT NULL REFERENCES training.enrollments (id),
  minutes          integer NOT NULL,
  activity         text NOT NULL,
  created_at       timestamptz NOT NULL DEFAULT now(),
  deleted_at       timestamptz
);

CREATE UNIQUE INDEX IF NOT EXISTS training_credits_live_idx
  ON training.credits (session_id, enrollment_id)
  WHERE deleted_at IS NULL;

CREATE TABLE IF NOT EXISTS training.certificates (
  id               uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  participant_id   uuid NOT NULL REFERENCES training.participants (id),
  course_id        uuid REFERENCES training.courses (id),
  statement        text NOT NULL,
  issued_on        date,
  issued_by        text NOT NULL DEFAULT '',
  status           text NOT NULL DEFAULT 'draft',
  deleted_at       timestamptz
);

CREATE TABLE IF NOT EXISTS training.materials (
  id               uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  program_id       uuid NOT NULL REFERENCES training.programs (id),
  title            text NOT NULL,
  edition          text NOT NULL,
  category         text NOT NULL DEFAULT '',
  instructions     text NOT NULL DEFAULT '',
  status           text NOT NULL DEFAULT 'draft',
  deleted_at       timestamptz
);

CREATE TABLE IF NOT EXISTS training.quality (
  id               uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  title            text NOT NULL,
  source           text NOT NULL DEFAULT '',
  owner            text NOT NULL DEFAULT '',
  due_on           date,
  notes            text NOT NULL DEFAULT '',
  status           text NOT NULL DEFAULT 'open',
  deleted_at       timestamptz
);
