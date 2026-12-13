BEGIN;

CREATE TABLE IF NOT EXISTS public.guest_complaints (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  guest_profile_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  guest_id text,
  reservation_id text,
  room_id text,
  guest_name text NOT NULL,
  room_number text,
  category text NOT NULL CHECK (category IN (
    'room', 'cleanliness', 'maintenance', 'staff', 'billing', 'service', 'other'
  )),
  description text NOT NULL CHECK (length(trim(description)) BETWEEN 1 AND 2000),
  status text NOT NULL DEFAULT 'submitted' CHECK (status IN (
    'submitted', 'in_progress', 'resolved'
  )),
  staff_reply text,
  resolution_note text,
  assigned_to uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  forwarded_to text CHECK (forwarded_to IS NULL OR forwarded_to IN ('housekeeping', 'maintenance')),
  is_escalated boolean NOT NULL DEFAULT false,
  escalation_reason text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  resolved_at timestamptz,
  reopened_at timestamptz
);

CREATE INDEX IF NOT EXISTS guest_complaints_guest_created_idx
  ON public.guest_complaints (guest_profile_id, created_at DESC);
CREATE INDEX IF NOT EXISTS guest_complaints_status_created_idx
  ON public.guest_complaints (status, created_at DESC);

CREATE TABLE IF NOT EXISTS public.guest_complaint_alerts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  complaint_id uuid NOT NULL REFERENCES public.guest_complaints(id) ON DELETE CASCADE,
  guest_profile_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  message text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  read_at timestamptz
);

CREATE INDEX IF NOT EXISTS guest_complaint_alerts_guest_idx
  ON public.guest_complaint_alerts (guest_profile_id, created_at DESC);

ALTER TABLE public.guest_complaints ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.guest_complaint_alerts ENABLE ROW LEVEL SECURITY;

GRANT SELECT, INSERT, UPDATE ON public.guest_complaints TO authenticated;
GRANT SELECT ON public.guest_complaint_alerts TO authenticated;

DROP POLICY IF EXISTS guest_complaints_guest_select ON public.guest_complaints;
CREATE POLICY guest_complaints_guest_select ON public.guest_complaints
  FOR SELECT TO authenticated
  USING (guest_profile_id = auth.uid());

DROP POLICY IF EXISTS guest_complaints_guest_insert ON public.guest_complaints;
CREATE POLICY guest_complaints_guest_insert ON public.guest_complaints
  FOR INSERT TO authenticated
  WITH CHECK (guest_profile_id = auth.uid());

DROP POLICY IF EXISTS guest_complaints_staff_insert ON public.guest_complaints;
CREATE POLICY guest_complaints_staff_insert ON public.guest_complaints
  FOR INSERT TO authenticated
  WITH CHECK (EXISTS (
    SELECT 1
    FROM public.profiles AS profile
    JOIN public.roles AS role ON role.id = profile.role_id
    WHERE profile.id = auth.uid()
      AND profile.active = true
      AND role.name IN ('receptionist', 'manager', 'admin')
  ));

DROP POLICY IF EXISTS guest_complaints_staff_select ON public.guest_complaints;
CREATE POLICY guest_complaints_staff_select ON public.guest_complaints
  FOR SELECT TO authenticated
  USING (EXISTS (
    SELECT 1
    FROM public.profiles AS profile
    JOIN public.roles AS role ON role.id = profile.role_id
    WHERE profile.id = auth.uid()
      AND profile.active = true
      AND role.name IN ('receptionist', 'manager', 'admin')
  ));

DROP POLICY IF EXISTS guest_complaints_staff_update ON public.guest_complaints;
CREATE POLICY guest_complaints_staff_update ON public.guest_complaints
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

DROP POLICY IF EXISTS guest_complaint_alerts_guest_select ON public.guest_complaint_alerts;
CREATE POLICY guest_complaint_alerts_guest_select ON public.guest_complaint_alerts
  FOR SELECT TO authenticated
  USING (guest_profile_id = auth.uid());

CREATE OR REPLACE FUNCTION public.guard_guest_complaint_write()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
BEGIN
  IF TG_OP = 'INSERT' THEN
    IF NEW.guest_profile_id IS DISTINCT FROM auth.uid()
       AND NOT EXISTS (
         SELECT 1
         FROM public.profiles AS profile
         JOIN public.roles AS role ON role.id = profile.role_id
         WHERE profile.id = auth.uid()
           AND profile.active = true
           AND role.name IN ('receptionist', 'manager', 'admin')
       ) THEN
      RAISE EXCEPTION 'A guest may only submit a complaint for their own account';
    END IF;
    NEW.status := 'submitted';
    NEW.staff_reply := NULL;
    NEW.resolution_note := NULL;
    NEW.assigned_to := NULL;
    NEW.forwarded_to := NULL;
    NEW.is_escalated := NEW.category IN ('staff', 'billing');
    NEW.escalation_reason := CASE
      WHEN NEW.category = 'staff' THEN 'Staff complaint'
      WHEN NEW.category = 'billing' THEN 'Billing dispute'
      ELSE NULL
    END;
    NEW.resolved_at := NULL;
    NEW.reopened_at := NULL;
    RETURN NEW;
  END IF;

  IF auth.uid() = OLD.guest_profile_id THEN
    IF NEW.id IS DISTINCT FROM OLD.id
       OR NEW.guest_profile_id IS DISTINCT FROM OLD.guest_profile_id
       OR NEW.guest_id IS DISTINCT FROM OLD.guest_id
       OR NEW.reservation_id IS DISTINCT FROM OLD.reservation_id
       OR NEW.room_id IS DISTINCT FROM OLD.room_id
       OR NEW.guest_name IS DISTINCT FROM OLD.guest_name
       OR NEW.room_number IS DISTINCT FROM OLD.room_number
       OR NEW.category IS DISTINCT FROM OLD.category
       OR NEW.description IS DISTINCT FROM OLD.description
       OR NEW.staff_reply IS DISTINCT FROM OLD.staff_reply
       OR NEW.resolution_note IS DISTINCT FROM OLD.resolution_note
       OR NEW.assigned_to IS DISTINCT FROM OLD.assigned_to
       OR NEW.forwarded_to IS DISTINCT FROM OLD.forwarded_to
       OR NEW.is_escalated IS DISTINCT FROM OLD.is_escalated
       OR NEW.escalation_reason IS DISTINCT FROM OLD.escalation_reason
       OR NEW.status <> 'submitted'
       OR OLD.status <> 'resolved'
       OR NEW.resolved_at IS NOT NULL THEN
      RAISE EXCEPTION 'Guests may only reopen resolved complaints';
    END IF;
    RETURN NEW;
  END IF;

  IF NEW.id IS DISTINCT FROM OLD.id
     OR NEW.guest_profile_id IS DISTINCT FROM OLD.guest_profile_id
     OR NEW.guest_id IS DISTINCT FROM OLD.guest_id
     OR NEW.reservation_id IS DISTINCT FROM OLD.reservation_id
     OR NEW.room_id IS DISTINCT FROM OLD.room_id
     OR NEW.guest_name IS DISTINCT FROM OLD.guest_name
     OR NEW.room_number IS DISTINCT FROM OLD.room_number
     OR NEW.category IS DISTINCT FROM OLD.category
     OR NEW.description IS DISTINCT FROM OLD.description
     OR NEW.created_at IS DISTINCT FROM OLD.created_at THEN
    RAISE EXCEPTION 'Complaint details cannot be changed after submission';
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS guest_complaint_write_guard ON public.guest_complaints;
CREATE TRIGGER guest_complaint_write_guard
  BEFORE INSERT OR UPDATE ON public.guest_complaints
  FOR EACH ROW EXECUTE FUNCTION public.guard_guest_complaint_write();

CREATE OR REPLACE FUNCTION public.reopen_guest_complaint(p_complaint_id uuid)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_updated boolean;
BEGIN
  UPDATE public.guest_complaints
  SET status = 'submitted',
      resolved_at = NULL,
      reopened_at = now(),
      updated_at = now()
  WHERE id = p_complaint_id
    AND guest_profile_id = auth.uid()
    AND status = 'resolved';

  v_updated := FOUND;
  RETURN v_updated;
END;
$$;

REVOKE ALL ON FUNCTION public.reopen_guest_complaint(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.reopen_guest_complaint(uuid) TO authenticated;

CREATE OR REPLACE FUNCTION public.notify_guest_complaint_update()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_message text;
BEGIN
    IF auth.uid() IS DISTINCT FROM NEW.guest_profile_id
      AND (NEW.staff_reply IS DISTINCT FROM OLD.staff_reply
        OR NEW.status IS DISTINCT FROM OLD.status) THEN
    v_message := CASE
      WHEN NEW.status = 'resolved' THEN 'Your complaint has been resolved.'
      WHEN NEW.staff_reply IS DISTINCT FROM OLD.staff_reply THEN 'Staff replied to your complaint.'
      ELSE 'Your complaint status is now ' || replace(NEW.status, '_', ' ') || '.'
    END;
    INSERT INTO public.guest_complaint_alerts (complaint_id, guest_profile_id, message)
    VALUES (NEW.id, NEW.guest_profile_id, v_message);
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS guest_complaint_update_alert ON public.guest_complaints;
CREATE TRIGGER guest_complaint_update_alert
  AFTER UPDATE OF status, staff_reply ON public.guest_complaints
  FOR EACH ROW EXECUTE FUNCTION public.notify_guest_complaint_update();

COMMIT;