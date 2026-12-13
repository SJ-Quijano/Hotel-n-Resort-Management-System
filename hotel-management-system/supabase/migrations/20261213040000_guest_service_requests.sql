BEGIN;

CREATE TABLE IF NOT EXISTS public.guest_service_requests (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  guest_profile_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  guest_id text NOT NULL,
  guest_name text NOT NULL,
  reservation_id text NOT NULL,
  room_id text NOT NULL,
  room_number text NOT NULL,
  request_type text NOT NULL CHECK (request_type IN ('towels', 'bottled_water', 'room_cleaning', 'other')),
  housekeeping_task_id text,
  description text CHECK (description IS NULL OR length(trim(description)) <= 500),
  status text NOT NULL DEFAULT 'sent' CHECK (status IN ('sent', 'accepted', 'done', 'confirmed')),
  assigned_to uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  accepted_at timestamptz,
  completed_at timestamptz,
  confirmed_at timestamptz
);

CREATE INDEX IF NOT EXISTS guest_service_requests_status_idx
  ON public.guest_service_requests (status, created_at DESC);
CREATE INDEX IF NOT EXISTS guest_service_requests_guest_idx
  ON public.guest_service_requests (guest_profile_id, created_at DESC);

ALTER TABLE public.guest_service_requests ENABLE ROW LEVEL SECURITY;
GRANT SELECT, UPDATE ON public.guest_service_requests TO authenticated;

DROP POLICY IF EXISTS guest_service_requests_guest_select ON public.guest_service_requests;
CREATE POLICY guest_service_requests_guest_select ON public.guest_service_requests
  FOR SELECT TO authenticated
  USING (guest_profile_id = auth.uid());

DROP POLICY IF EXISTS guest_service_requests_staff_select ON public.guest_service_requests;
CREATE POLICY guest_service_requests_staff_select ON public.guest_service_requests
  FOR SELECT TO authenticated
  USING (EXISTS (
    SELECT 1 FROM public.profiles AS profile
    JOIN public.roles AS role ON role.id = profile.role_id
    WHERE profile.id = auth.uid() AND profile.active = true
      AND role.name IN ('receptionist', 'housekeeping', 'manager', 'admin')
  ));

DROP POLICY IF EXISTS guest_service_requests_staff_update ON public.guest_service_requests;
CREATE POLICY guest_service_requests_staff_update ON public.guest_service_requests
  FOR UPDATE TO authenticated
  USING (EXISTS (
    SELECT 1 FROM public.profiles AS profile
    JOIN public.roles AS role ON role.id = profile.role_id
    WHERE profile.id = auth.uid() AND profile.active = true
      AND role.name IN ('receptionist', 'housekeeping', 'manager', 'admin')
  ))
  WITH CHECK (EXISTS (
    SELECT 1 FROM public.profiles AS profile
    JOIN public.roles AS role ON role.id = profile.role_id
    WHERE profile.id = auth.uid() AND profile.active = true
      AND role.name IN ('receptionist', 'housekeeping', 'manager', 'admin')
  ));

CREATE OR REPLACE FUNCTION public.submit_guest_service_request(
  p_reservation_id text,
  p_request_type text,
  p_description text DEFAULT NULL
)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_guest_id text;
  v_guest_name text;
  v_room_id public.rooms.id%TYPE;
  v_room_id_text text;
  v_room_number text;
  v_request_id uuid;
  v_task_id text;
BEGIN
  IF p_request_type NOT IN ('towels', 'bottled_water', 'room_cleaning', 'other') THEN
    RAISE EXCEPTION 'Choose a valid service request type';
  END IF;
  IF length(trim(COALESCE(p_description, ''))) > 500 THEN
    RAISE EXCEPTION 'Service request details must be 500 characters or fewer';
  END IF;

  SELECT guest.id::text, guest.full_name, reservation.room_id, reservation.room_id::text, room.room_number::text
  INTO v_guest_id, v_guest_name, v_room_id, v_room_id_text, v_room_number
  FROM public.guests AS guest
  JOIN public.reservations AS reservation
    ON reservation.guest_id::text = guest.id::text
  JOIN public.rooms AS room
    ON room.id::text = reservation.room_id::text
  WHERE guest.profile_id = auth.uid()
    AND reservation.id::text = p_reservation_id
    AND reservation.status = 'checked_in'
    AND reservation.check_out >= current_date
  LIMIT 1;

  IF v_guest_id IS NULL THEN
    RAISE EXCEPTION 'Service requests are available only for an active checked-in stay';
  END IF;

  INSERT INTO public.guest_service_requests (
    guest_profile_id, guest_id, guest_name, reservation_id, room_id, room_number, request_type, description
  ) VALUES (
    auth.uid(), v_guest_id, v_guest_name, p_reservation_id, v_room_id_text, v_room_number, p_request_type,
    NULLIF(trim(COALESCE(p_description, '')), '')
  ) RETURNING id INTO v_request_id;

  IF p_request_type = 'room_cleaning' THEN
    INSERT INTO public.housekeeping_tasks (
      room_id, task_type, status, cleaning_status, request_type, request_status, notes
    ) VALUES (
      v_room_id, 'cleaning', 'pending', 'dirty', 'room_cleaning', 'sent',
      'Guest request (Room cleaning): ' || COALESCE(NULLIF(trim(p_description), ''), 'Requested during stay')
    ) RETURNING id::text INTO v_task_id;
    UPDATE public.guest_service_requests
    SET housekeeping_task_id = v_task_id
    WHERE id = v_request_id;
  END IF;

  RETURN v_request_id;
END;
$$;

CREATE OR REPLACE FUNCTION public.sync_guest_service_cleaning_task()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
BEGIN
  IF NEW.request_type = 'room_cleaning'
     AND NEW.status = 'accepted'
     AND NEW.housekeeping_task_id IS NOT NULL THEN
    UPDATE public.housekeeping_tasks
    SET status = 'in_progress',
        cleaning_status = 'cleaning',
        request_status = 'accepted',
        assigned_to = NEW.assigned_to
    WHERE id::text = NEW.housekeeping_task_id;
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS guest_service_cleaning_task_sync ON public.guest_service_requests;
CREATE TRIGGER guest_service_cleaning_task_sync
  AFTER UPDATE OF status, assigned_to ON public.guest_service_requests
  FOR EACH ROW EXECUTE FUNCTION public.sync_guest_service_cleaning_task();

CREATE OR REPLACE FUNCTION public.finish_guest_service_after_inspection()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
BEGIN
  IF NEW.cleaning_status = 'inspected'
     AND OLD.cleaning_status IS DISTINCT FROM NEW.cleaning_status
     AND NEW.request_type = 'room_cleaning' THEN
    UPDATE public.housekeeping_tasks
    SET request_status = 'done'
    WHERE id = NEW.id;
    UPDATE public.guest_service_requests
    SET status = 'done'
    WHERE housekeeping_task_id = NEW.id::text
      AND status = 'accepted';
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS housekeeping_inspection_finishes_guest_service ON public.housekeeping_tasks;
CREATE TRIGGER housekeeping_inspection_finishes_guest_service
  AFTER UPDATE OF cleaning_status ON public.housekeeping_tasks
  FOR EACH ROW EXECUTE FUNCTION public.finish_guest_service_after_inspection();

CREATE OR REPLACE FUNCTION public.confirm_guest_service_request(p_request_id uuid)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_updated boolean;
BEGIN
  UPDATE public.guest_service_requests
  SET status = 'confirmed', confirmed_at = now(), updated_at = now()
  WHERE id = p_request_id
    AND guest_profile_id = auth.uid()
    AND status = 'done';
  v_updated := FOUND;
  RETURN v_updated;
END;
$$;

CREATE OR REPLACE FUNCTION public.track_guest_service_request()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = public, pg_temp
AS $$
BEGIN
  IF NEW.status = 'confirmed'
     AND auth.uid() IS DISTINCT FROM NEW.guest_profile_id THEN
    RAISE EXCEPTION 'Only the guest may confirm a completed service request';
  END IF;
  NEW.updated_at := now();
  IF NEW.status IS DISTINCT FROM OLD.status THEN
    IF NEW.status = 'accepted' THEN NEW.accepted_at := now(); END IF;
    IF NEW.status = 'done' THEN NEW.completed_at := now(); END IF;
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS guest_service_request_tracking ON public.guest_service_requests;
CREATE TRIGGER guest_service_request_tracking
  BEFORE UPDATE ON public.guest_service_requests
  FOR EACH ROW EXECUTE FUNCTION public.track_guest_service_request();

REVOKE ALL ON FUNCTION public.submit_guest_service_request(text, text, text) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.confirm_guest_service_request(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.submit_guest_service_request(text, text, text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.confirm_guest_service_request(uuid) TO authenticated;

COMMIT;