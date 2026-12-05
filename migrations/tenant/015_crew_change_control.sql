-- Crew change control of 5 Nov 2026: ratings on a document, company document order,
-- standby rotation batches, and previous-experience minutes.

ALTER TABLE crew.worker_documents
  ADD COLUMN IF NOT EXISTS country text,
  ADD COLUMN IF NOT EXISTS authority text,
  ADD COLUMN IF NOT EXISTS classification text,
  ADD COLUMN IF NOT EXISTS no_expiry_reason text,
  ADD COLUMN IF NOT EXISTS endorsements jsonb NOT NULL DEFAULT '[]'::jsonb,
  ADD COLUMN IF NOT EXISTS replaces_id uuid;

ALTER TABLE crew.assignments
  ADD COLUMN IF NOT EXISTS flight_group_id uuid,
  ADD COLUMN IF NOT EXISTS route text,
  ADD COLUMN IF NOT EXISTS duty_function text,
  ADD COLUMN IF NOT EXISTS previous_worker_id uuid,
  ADD COLUMN IF NOT EXISTS batch_id text;

ALTER TABLE crew.previous_experience
  ADD COLUMN IF NOT EXISTS category text NOT NULL DEFAULT 'flight',
  ADD COLUMN IF NOT EXISTS night_minutes integer NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS instrument_minutes integer NOT NULL DEFAULT 0;

CREATE TABLE IF NOT EXISTS crew.document_order (
  id          integer PRIMARY KEY DEFAULT 1,
  categories  text[] NOT NULL,
  CONSTRAINT crew_document_order_one CHECK (id = 1)
);

CREATE UNIQUE INDEX IF NOT EXISTS crew_assignments_batch_slot_idx
  ON crew.assignments (batch_id, worker_id, starts_at)
  WHERE batch_id IS NOT NULL AND deleted_at IS NULL;
