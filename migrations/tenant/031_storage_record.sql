-- Links a stored file to the credential it evidences.
-- Rows without record_id stay general attachments of the person.

ALTER TABLE storage.files
  ADD COLUMN IF NOT EXISTS record_id uuid;

CREATE INDEX IF NOT EXISTS storage_files_record_idx
  ON storage.files (module, entity_id, record_id)
  WHERE deleted_at IS NULL AND record_id IS NOT NULL;
