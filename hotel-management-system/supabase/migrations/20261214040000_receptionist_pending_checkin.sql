CREATE OR REPLACE FUNCTION public.transition_reservation(p_reservation_id uuid, p_status text)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO ''
AS $function$
declare
  actor_role text := public.get_my_role();
begin
  if coalesce(actor_role, '') not in ('admin', 'manager', 'receptionist', 'reservation_officer') then
    raise exception 'You are not allowed to change reservation status';
  end if;
  if p_status not in ('reserved', 'checked_in', 'checked_out', 'cancelled', 'no_show') then
    raise exception 'Invalid reservation status';
  end if;

  if p_status = 'reserved' and actor_role not in ('admin', 'manager', 'reservation_officer') then
    raise exception 'Only reservation officers and managers can confirm reservations';
  end if;
  if p_status in ('checked_in', 'checked_out') and actor_role not in ('admin', 'manager', 'receptionist') then
    raise exception 'You may view stay operations but cannot authorize this transition';
  end if;
  if p_status = 'cancelled' and actor_role = 'reservation_officer' then
    raise exception 'Use Cancel reservation so the cancellation policy is applied';
  end if;

  update public.reservations as reservation
  set status = p_status,
      checked_in_at = case when p_status = 'checked_in' then now() else reservation.checked_in_at end,
      checked_out_at = case when p_status = 'checked_out' then now() else reservation.checked_out_at end,
      updated_at = now()
  where reservation.id = p_reservation_id
    and (
      (p_status = 'reserved' and reservation.status = 'pending')
      or (p_status = 'checked_in' and reservation.status in ('pending', 'reserved'))
      or (p_status = 'checked_out' and reservation.status = 'checked_in')
      or (p_status = 'cancelled' and reservation.status in ('pending', 'reserved'))
      or (p_status = 'no_show' and reservation.status in ('pending', 'reserved'))
    )
    and (
      p_status not in ('reserved', 'checked_in')
      or exists (
        select 1
        from public.rooms rm
        join public.room_types rt on rt.id = rm.room_type_id
        where rm.id = reservation.room_id
          and rm.status = 'available'
          and rt.active
      )
    );

  if not found then
    raise exception 'Reservation not found, the room is not ready, or the status change is not allowed';
  end if;
end;
$function$;
