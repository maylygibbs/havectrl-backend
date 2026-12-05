-- Separates the asset photo from document PDFs and other attachments.
-- Existing rows stay attachments. New uploads set purpose in the API.

ALTER TABLE storage.files
  ADD COLUMN IF NOT EXISTS purpose text NOT NULL DEFAULT 'attachment';
