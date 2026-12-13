BEGIN;

ALTER TABLE public.maintenance_requests
  ADD COLUMN IF NOT EXISTS completion_note text,
  ADD COLUMN IF NOT EXISTS cancellation_reason text,
  ADD COLUMN IF NOT EXISTS source text NOT NULL DEFAULT 'maintenance',
  ADD COLUMN IF NOT EXISTS reported_by_name text;

UPDATE public.maintenance_requests AS request
SET reported_by_name = COALESCE(profile.full_name, profile.email)
FROM public.profiles AS profile
WHERE request.reported_by = profile.id
  AND request.reported_by_name IS NULL;

UPDATE public.maintenance_requests
SET source = CASE
  WHEN title ILIKE '%guest complaint%' OR title ILIKE '%guest request%' THEN 'receptionist'
  WHEN title ILIKE '%housekeeping report%' THEN 'housekeeping'
  ELSE source
END
WHERE source = 'maintenance';

CREATE TABLE IF NOT EXISTS public.maintenance_schedule (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  title text NOT NULL CHECK (length(trim(title)) BETWEEN 1 AND 100),
  task_type text NOT NULL,
  location text NOT NULL,
  technician text,
  scheduled_for date NOT NULL,
  legacy_id text UNIQUE,
  created_by uuid NOT NULL REFERENCES public.profiles(id),
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS maintenance_schedule_date_idx
  ON public.maintenance_schedule (scheduled_for, created_at DESC);

ALTER TABLE public.maintenance_schedule ENABLE ROW LEVEL SECURITY;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.maintenance_schedule TO authenticated;

DROP POLICY IF EXISTS maintenance_schedule_staff_access ON public.maintenance_schedule;
CREATE POLICY maintenance_schedule_staff_access ON public.maintenance_schedule
  FOR ALL TO authenticated
  USING (EXISTS (
    SELECT 1
    FROM public.profiles AS profile
    JOIN public.roles AS role ON role.id = profile.role_id
    WHERE profile.id = auth.uid()
      AND profile.active = true
      AND role.name IN ('maintenance', 'manager', 'admin')
  ))
  WITH CHECK (EXISTS (
    SELECT 1
    FROM public.profiles AS profile
    JOIN public.roles AS role ON role.id = profile.role_id
    WHERE profile.id = auth.uid()
      AND profile.active = true
      AND role.name IN ('maintenance', 'manager', 'admin')
  ));

CREATE OR REPLACE FUNCTION public.require_maintenance_resolution_note()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  IF NEW.status IN ('resolved', 'completed')
     AND length(trim(COALESCE(NEW.completion_note, ''))) = 0 THEN
    RAISE EXCEPTION 'A completion note is required before resolving maintenance work';
  END IF;
  IF NEW.status = 'cancelled'
     AND length(trim(COALESCE(NEW.cancellation_reason, ''))) = 0 THEN
    RAISE EXCEPTION 'A reason is required before cancelling or returning maintenance work';
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS maintenance_resolution_note_required ON public.maintenance_requests;
CREATE TRIGGER maintenance_resolution_note_required
  BEFORE INSERT OR UPDATE OF status, completion_note, cancellation_reason
  ON public.maintenance_requests
  FOR EACH ROW EXECUTE FUNCTION public.require_maintenance_resolution_note();

COMMIT;