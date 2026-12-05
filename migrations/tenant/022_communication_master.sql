-- Communication master: participants, RSVP, versioned minutes, acknowledgments, call notes.
-- Existing meeting text stays as a migrated draft minutes row when it is not blank.

ALTER TABLE comms.meetings
  ADD COLUMN IF NOT EXISTS ends_at timestamptz,
  ADD COLUMN IF NOT EXISTS time_zone text NOT NULL DEFAULT 'UTC',
  ADD COLUMN IF NOT EXISTS organizer_email text,
  ADD COLUMN IF NOT EXISTS description text NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS provider text NOT NULL DEFAULT 'unconfigured',
  ADD COLUMN IF NOT EXISTS context_ref text,
  ADD COLUMN IF NOT EXISTS revision integer NOT NULL DEFAULT 1;

UPDATE comms.meetings
SET ends_at = starts_at + interval '1 hour'
WHERE ends_at IS NULL;

ALTER TABLE comms.meetings
  ALTER COLUMN ends_at SET NOT NULL;

CREATE INDEX IF NOT EXISTS comms_meetings_starts_alive_idx
  ON comms.meetings (starts_at)
  WHERE deleted_at IS NULL;

CREATE TABLE IF NOT EXISTS comms.meeting_participants (
  meeting_id uuid NOT NULL REFERENCES comms.meetings (id) ON DELETE CASCADE,
  email      text NOT NULL,
  PRIMARY KEY (meeting_id, email)
);

CREATE TABLE IF NOT EXISTS comms.meeting_responses (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  meeting_id    uuid NOT NULL REFERENCES comms.meetings (id),
  author_email  text NOT NULL,
  response      text NOT NULL,
  notes         text NOT NULL DEFAULT '',
  created_at    timestamptz NOT NULL DEFAULT now(),
  deleted_at    timestamptz
);

CREATE UNIQUE INDEX IF NOT EXISTS comms_response_author_alive_idx
  ON comms.meeting_responses (meeting_id, lower(author_email))
  WHERE deleted_at IS NULL;

CREATE TABLE IF NOT EXISTS comms.minutes (
  id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  meeting_id      uuid NOT NULL REFERENCES comms.meetings (id),
  title           text NOT NULL,
  attendees       text[] NOT NULL DEFAULT ARRAY[]::text[],
  absent          text NOT NULL DEFAULT '',
  topics          text NOT NULL,
  agreements      text NOT NULL,
  actions         text NOT NULL DEFAULT '',
  meaning         text NOT NULL,
  source          text NOT NULL DEFAULT 'manual',
  reviewer_email  text,
  content_hash    text NOT NULL,
  status          text NOT NULL DEFAULT 'draft',
  replaces_id     uuid REFERENCES comms.minutes (id),
  revision        integer NOT NULL DEFAULT 1,
  frozen_at       timestamptz,
  author_email    text,
  created_at      timestamptz NOT NULL DEFAULT now(),
  deleted_at      timestamptz
);

CREATE INDEX IF NOT EXISTS comms_minutes_meeting_alive_idx
  ON comms.minutes (meeting_id, created_at DESC)
  WHERE deleted_at IS NULL;

CREATE TABLE IF NOT EXISTS comms.acknowledgments (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  minutes_id    uuid NOT NULL REFERENCES comms.minutes (id),
  author_email  text NOT NULL,
  meaning       text NOT NULL,
  notes         text NOT NULL DEFAULT '',
  content_hash  text NOT NULL,
  created_at    timestamptz NOT NULL DEFAULT now(),
  deleted_at    timestamptz
);

CREATE UNIQUE INDEX IF NOT EXISTS comms_ack_author_alive_idx
  ON comms.acknowledgments (minutes_id, lower(author_email))
  WHERE deleted_at IS NULL;

CREATE TABLE IF NOT EXISTS comms.call_notes (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  title         text NOT NULL,
  participants  text[] NOT NULL DEFAULT ARRAY[]::text[],
  call_type     text NOT NULL,
  result        text NOT NULL,
  context_ref   text,
  notes         text NOT NULL DEFAULT '',
  author_email  text NOT NULL,
  created_at    timestamptz NOT NULL DEFAULT now(),
  deleted_at    timestamptz
);

CREATE INDEX IF NOT EXISTS comms_call_notes_author_alive_idx
  ON comms.call_notes (lower(author_email), created_at DESC)
  WHERE deleted_at IS NULL;

CREATE TABLE IF NOT EXISTS comms.revisions (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  record_kind   text NOT NULL,
  record_id     uuid NOT NULL,
  revision      integer NOT NULL,
  actor_email   text,
  reason        text,
  payload       jsonb NOT NULL,
  created_at    timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS comms_revisions_record_idx
  ON comms.revisions (record_kind, record_id, created_at DESC);

INSERT INTO comms.minutes (
  meeting_id, title, attendees, topics, agreements, actions, meaning, source,
  content_hash, status, author_email
)
SELECT
  m.id,
  m.title,
  ARRAY[]::text[],
  m.minutes,
  m.minutes,
  '',
  'read_acknowledgment',
  'manual',
  repeat('0', 64),
  CASE WHEN m.minutes_status = 'recorded' THEN 'under_review' ELSE 'draft' END,
  m.organizer_email
FROM comms.meetings m
WHERE m.deleted_at IS NULL
  AND btrim(COALESCE(m.minutes, '')) <> ''
  AND NOT EXISTS (
    SELECT 1 FROM comms.minutes x
    WHERE x.meeting_id = m.id AND x.deleted_at IS NULL
  );
