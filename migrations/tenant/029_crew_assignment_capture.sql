-- Individual assignment capture from origin Vol. 02 and change-control 5 Nov 2026:
-- description, origin zone, place, reference, draft/cancelled. Instants stay timestamptz (UTC).

ALTER TABLE crew.assignments
  ADD COLUMN IF NOT EXISTS title text NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS zone text NOT NULL DEFAULT 'America/Caracas',
  ADD COLUMN IF NOT EXISTS location text NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS reference text NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS change_reason text NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS schedule_status text NOT NULL DEFAULT 'draft';

ALTER TABLE crew.assignments
  DROP CONSTRAINT IF EXISTS crew_assignments_zone_chk;
ALTER TABLE crew.assignments
  ADD CONSTRAINT crew_assignments_zone_chk
  CHECK (zone IN ('UTC', 'America/Caracas'));

ALTER TABLE crew.assignments
  DROP CONSTRAINT IF EXISTS crew_assignments_schedule_status_chk;
ALTER TABLE crew.assignments
  ADD CONSTRAINT crew_assignments_schedule_status_chk
  CHECK (schedule_status IN ('draft', 'cancelled'));
