CREATE OR REPLACE FUNCTION public.mark_arrival_room_urgent(
  p_room_id integer,
  p_reservation_id uuid,
  p_guest_name text DEFAULT NULL
)
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO ''
AS $function$
declare
  task_id integer;
begin
  if coalesce(public.get_my_role(), '') not in ('receptionist', 'manager', 'admin') then
    raise exception 'Only reception, managers, and administrators can mark arrival rooms urgent';
  end if;

  select id into task_id
  from public.housekeeping_tasks
  where room_id = p_room_id
    and cleaning_status in ('dirty', 'cleaning')
  order by created_at desc
  limit 1;

  if task_id is not null then
    update public.housekeeping_tasks
    set priority = 'urgent',
        notes = 'Urgent · arrival check for ' || coalesce(nullif(btrim(p_guest_name), ''), 'Guest') || ' · ' || upper(substring(p_reservation_id::text from 1 for 8)),
        updated_at = now()
    where id = task_id;
  else
    insert into public.housekeeping_tasks (
      room_id,
      task_type,
      cleaning_status,
      request_type,
      request_status,
      status,
      scheduled_for,
      priority,
      notes
    )
    values (
      p_room_id,
      'cleaning',
      'dirty',
      'guest_service',
      'sent',
      'pending',
      now(),
      'urgent',
      'Urgent · arrival check for ' || coalesce(nullif(btrim(p_guest_name), ''), 'Guest') || ' · ' || upper(substring(p_reservation_id::text from 1 for 8))
    )
    returning id into task_id;
  end if;

  return task_id;
end;
$function$;

GRANT EXECUTE ON FUNCTION public.mark_arrival_room_urgent(integer, uuid, text) TO authenticated;
