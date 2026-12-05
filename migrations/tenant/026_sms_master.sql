-- SMS master: assessments, risks, actions, deidentified documents,
-- assurance, training needs, authorized extract and an append-only trail.
-- Who reads the original file stays admin + jefe_sms (duda 1 open).

ALTER TABLE sms.reports
  ADD COLUMN IF NOT EXISTS authorized_extract text NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS reason text NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS revision integer NOT NULL DEFAULT 1;

CREATE TABLE IF NOT EXISTS sms.assessments (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  report_id     uuid NOT NULL REFERENCES sms.reports (id),
  title         text NOT NULL,
  note          text NOT NULL,
  status        text NOT NULL DEFAULT 'under_review',
  reason        text NOT NULL DEFAULT '',
  revision      integer NOT NULL DEFAULT 1,
  created_at    timestamptz NOT NULL DEFAULT now(),
  deleted_at    timestamptz
);

CREATE INDEX IF NOT EXISTS sms_assessments_alive_idx
  ON sms.assessments (report_id)
  WHERE deleted_at IS NULL;

CREATE TABLE IF NOT EXISTS sms.risks (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  report_id     uuid REFERENCES sms.reports (id),
  title         text NOT NULL,
  hazard        text NOT NULL,
  consequence   text NOT NULL DEFAULT '',
  likelihood    text NOT NULL DEFAULT 'medium',
  severity      text NOT NULL DEFAULT 'medium',
  status        text NOT NULL DEFAULT 'draft',
  notes         text NOT NULL DEFAULT '',
  reason        text NOT NULL DEFAULT '',
  revision      integer NOT NULL DEFAULT 1,
  created_at    timestamptz NOT NULL DEFAULT now(),
  deleted_at    timestamptz
);

CREATE INDEX IF NOT EXISTS sms_risks_alive_idx
  ON sms.risks (status)
  WHERE deleted_at IS NULL;

CREATE TABLE IF NOT EXISTS sms.actions (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  risk_id       uuid REFERENCES sms.risks (id),
  report_id     uuid REFERENCES sms.reports (id),
  title         text NOT NULL,
  assigned_to   text NOT NULL DEFAULT '',
  due_on        date,
  status        text NOT NULL DEFAULT 'proposed',
  verification  text NOT NULL DEFAULT '',
  notes         text NOT NULL DEFAULT '',
  reason        text NOT NULL DEFAULT '',
  revision      integer NOT NULL DEFAULT 1,
  created_at    timestamptz NOT NULL DEFAULT now(),
  deleted_at    timestamptz
);

CREATE INDEX IF NOT EXISTS sms_actions_alive_idx
  ON sms.actions (status)
  WHERE deleted_at IS NULL;

CREATE TABLE IF NOT EXISTS sms.documents (
  id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  title           text NOT NULL,
  body            text NOT NULL,
  version         integer NOT NULL DEFAULT 1,
  status          text NOT NULL DEFAULT 'draft',
  deidentified    boolean NOT NULL DEFAULT false,
  source_report_id uuid REFERENCES sms.reports (id),
  reason          text NOT NULL DEFAULT '',
  revision        integer NOT NULL DEFAULT 1,
  created_at      timestamptz NOT NULL DEFAULT now(),
  deleted_at      timestamptz
);

CREATE INDEX IF NOT EXISTS sms_documents_alive_idx
  ON sms.documents (status)
  WHERE deleted_at IS NULL;

CREATE TABLE IF NOT EXISTS sms.document_reads (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  document_id   uuid NOT NULL REFERENCES sms.documents (id),
  reader_email  text NOT NULL,
  read_at       timestamptz NOT NULL DEFAULT now()
);

CREATE UNIQUE INDEX IF NOT EXISTS sms_document_reads_unique
  ON sms.document_reads (document_id, reader_email);

CREATE TABLE IF NOT EXISTS sms.indicators (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  title         text NOT NULL,
  period        text NOT NULL DEFAULT '',
  value         text NOT NULL DEFAULT '',
  unit          text NOT NULL DEFAULT '',
  notes         text NOT NULL DEFAULT '',
  status        text NOT NULL DEFAULT 'draft',
  reason        text NOT NULL DEFAULT '',
  revision      integer NOT NULL DEFAULT 1,
  created_at    timestamptz NOT NULL DEFAULT now(),
  deleted_at    timestamptz
);

CREATE TABLE IF NOT EXISTS sms.changes (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  title         text NOT NULL,
  kind          text NOT NULL DEFAULT 'change',
  note          text NOT NULL DEFAULT '',
  status        text NOT NULL DEFAULT 'draft',
  reason        text NOT NULL DEFAULT '',
  revision      integer NOT NULL DEFAULT 1,
  created_at    timestamptz NOT NULL DEFAULT now(),
  deleted_at    timestamptz
);

CREATE TABLE IF NOT EXISTS sms.training_needs (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  title         text NOT NULL,
  audience      text NOT NULL DEFAULT '',
  crew_ref      text NOT NULL DEFAULT '',
  notes         text NOT NULL DEFAULT '',
  status        text NOT NULL DEFAULT 'planned',
  reason        text NOT NULL DEFAULT '',
  revision      integer NOT NULL DEFAULT 1,
  created_at    timestamptz NOT NULL DEFAULT now(),
  deleted_at    timestamptz
);

CREATE TABLE IF NOT EXISTS sms.revisions (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  record_kind   text NOT NULL,
  record_id     uuid NOT NULL,
  revision      integer NOT NULL,
  actor_email   text,
  reason        text NOT NULL DEFAULT '',
  payload       jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at    timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS sms_revisions_record_idx
  ON sms.revisions (record_kind, record_id, created_at DESC);
