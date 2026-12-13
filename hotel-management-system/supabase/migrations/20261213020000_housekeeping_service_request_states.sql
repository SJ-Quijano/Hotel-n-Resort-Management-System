BEGIN;

ALTER TABLE public.housekeeping_tasks
  ADD COLUMN IF NOT EXISTS request_type text,
  ADD COLUMN IF NOT EXISTS request_status text;

UPDATE public.housekeeping_tasks
SET request_type = CASE
      WHEN notes ~* '^Guest complaint' THEN 'guest_complaint'
      ELSE 'guest_service'
    END,
    request_status = CASE
      WHEN cleaning_status IN ('clean', 'inspected') THEN 'done'
      WHEN cleaning_status = 'cleaning' THEN 'accepted'
      ELSE 'sent'
    END,
    status = CASE
      WHEN cleaning_status IN ('clean', 'inspected') THEN 'done'
      WHEN cleaning_status = 'cleaning' THEN 'in_progress'
      ELSE 'pending'
    END
WHERE request_type IS NULL
  AND notes ~* '^Guest (request|complaint)( \([^)]*\))?:';

CREATE INDEX IF NOT EXISTS housekeeping_guest_requests_status_idx
  ON public.housekeeping_tasks (request_status, created_at DESC)
  WHERE request_type IS NOT NULL;

GRANT SELECT, UPDATE ON public.housekeeping_lost_found TO authenticated;

DROP POLICY IF EXISTS receptionist_lost_found_select ON public.housekeeping_lost_found;
CREATE POLICY receptionist_lost_found_select ON public.housekeeping_lost_found
  FOR SELECT TO authenticated
  USING (EXISTS (
    SELECT 1
    FROM public.profiles AS profile
    JOIN public.roles AS role ON role.id = profile.role_id
    WHERE profile.id = auth.uid()
      AND profile.active = true
      AND role.name IN ('receptionist', 'manager', 'admin')
  ));

DROP POLICY IF EXISTS receptionist_lost_found_update ON public.housekeeping_lost_found;
CREATE POLICY receptionist_lost_found_update ON public.housekeeping_lost_found
  FOR UPDATE TO authenticated
  USING (EXISTS (
    SELECT 1
    FROM public.profiles AS profile
    JOIN public.roles AS role ON role.id = profile.role_id
    WHERE profile.id = auth.uid()
      AND profile.active = true
      AND role.name IN ('receptionist', 'manager', 'admin')
  ))
  WITH CHECK (EXISTS (
    SELECT 1
    FROM public.profiles AS profile
    JOIN public.roles AS role ON role.id = profile.role_id
    WHERE profile.id = auth.uid()
      AND profile.active = true
      AND role.name IN ('receptionist', 'manager', 'admin')
  ));

COMMIT;