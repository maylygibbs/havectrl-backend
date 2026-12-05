-- Library master file: identity, licence, family, audit, reading acknowledgment.
-- Existing rows stay organization audience drafts or their current status.

ALTER TABLE library.documents
  DROP CONSTRAINT IF EXISTS documents_code_key,
  DROP CONSTRAINT IF EXISTS library_documents_code_key;
DROP INDEX IF EXISTS library.documents_code_key;

ALTER TABLE library.documents
  ALTER COLUMN code DROP NOT NULL,
  ADD COLUMN IF NOT EXISTS publisher text,
  ADD COLUMN IF NOT EXISTS source text,
  ADD COLUMN IF NOT EXISTS license text,
  ADD COLUMN IF NOT EXISTS official_url text,
  ADD COLUMN IF NOT EXISTS country text,
  ADD COLUMN IF NOT EXISTS fleet text,
  ADD COLUMN IF NOT EXISTS collection text,
  ADD COLUMN IF NOT EXISTS audience text NOT NULL DEFAULT 'organization',
  ADD COLUMN IF NOT EXISTS allow_download boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS allow_print boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS allow_ai boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS edition_verified boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS effective_on date,
  ADD COLUMN IF NOT EXISTS expires_on date,
  ADD COLUMN IF NOT EXISTS review_on date,
  ADD COLUMN IF NOT EXISTS replaces_id uuid REFERENCES library.documents (id),
  ADD COLUMN IF NOT EXISTS revision integer NOT NULL DEFAULT 1,
  ADD COLUMN IF NOT EXISTS notes text,
  ADD COLUMN IF NOT EXISTS responsible text,
  ADD COLUMN IF NOT EXISTS uploaded_by text;

UPDATE library.documents
SET code = COALESCE(NULLIF(btrim(code), ''), reference, id::text)
WHERE code IS NULL OR btrim(code) = '';

ALTER TABLE library.documents
  ALTER COLUMN code SET NOT NULL;

CREATE UNIQUE INDEX IF NOT EXISTS library_documents_code_edition_alive_idx
  ON library.documents (lower(code), lower(edition))
  WHERE deleted_at IS NULL;

CREATE UNIQUE INDEX IF NOT EXISTS library_documents_reference_edition_alive_idx
  ON library.documents (lower(COALESCE(NULLIF(btrim(reference), ''), code)), lower(edition))
  WHERE deleted_at IS NULL;

CREATE TABLE IF NOT EXISTS library.revisions (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  document_id   uuid NOT NULL REFERENCES library.documents (id),
  revision      integer NOT NULL,
  actor_email   text,
  reason        text,
  payload       jsonb NOT NULL,
  created_at    timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS library_revisions_document_idx
  ON library.revisions (document_id, created_at DESC);

CREATE TABLE IF NOT EXISTS library.acknowledgments (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  document_id   uuid NOT NULL REFERENCES library.documents (id),
  author_email  text NOT NULL,
  notes         text NOT NULL DEFAULT '',
  created_at    timestamptz NOT NULL DEFAULT now(),
  deleted_at    timestamptz
);

CREATE UNIQUE INDEX IF NOT EXISTS library_ack_author_alive_idx
  ON library.acknowledgments (document_id, lower(author_email))
  WHERE deleted_at IS NULL;
