CREATE OR REPLACE FUNCTION public.transition_reservation(p_reservation_id uuid, p_status text)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO ''
AS $function$
declare
  actor_role text := public.get_my_role();
  invoice_balance numeric := 0;
  active_invoice_count integer := 0;
  unbilled_service_balance numeric := 0;
  estimated_balance numeric := 0;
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

  if p_status = 'checked_out' then
    select
      coalesce(sum(greatest(invoice.total - coalesce(payment_totals.paid, 0), 0)), 0),
      count(*)
    into invoice_balance, active_invoice_count
    from public.invoices as invoice
    left join lateral (
      select sum(payment.amount) as paid
      from public.payments as payment
      where payment.invoice_id = invoice.id
        and payment.status = 'completed'
    ) as payment_totals on true
    where invoice.reservation_id = p_reservation_id
      and invoice.status <> 'void';

    select coalesce(sum(service.quantity * service.unit_price), 0)
    into unbilled_service_balance
    from public.service_usage as service
    where service.reservation_id = p_reservation_id
      and (
        service.invoice_id is null
        or exists (
          select 1
          from public.invoices as void_invoice
          where void_invoice.id = service.invoice_id
            and void_invoice.status = 'void'
        )
      );

    if active_invoice_count = 0 then
      select
        greatest((reservation.check_out - reservation.check_in) * coalesce(reservation.nightly_rate, 0), 0)
        into estimated_balance
      from public.reservations as reservation
      where reservation.id = p_reservation_id;
      invoice_balance := coalesce(estimated_balance, 0) + coalesce((
        select sum(service.quantity * service.unit_price)
        from public.service_usage as service
        where service.reservation_id = p_reservation_id
      ), 0);
    else
      invoice_balance := invoice_balance + unbilled_service_balance;
    end if;

    if invoice_balance > 0 then
      raise exception 'Collect the outstanding balance, including service charges, before check-out';
    end if;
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
