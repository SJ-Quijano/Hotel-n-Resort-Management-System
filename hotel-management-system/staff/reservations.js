async function renderAvailability(content, staffBooking) {
  const panel = addPanel(content, staffBooking ? "Find a room for a guest" : "Find your stay", "Choose dates to see rooms that are available for the full stay.");
  const start = makeInput("Check-in", "checkIn", "date");
  const end = makeInput("Check-out", "checkOut", "date");
  start.input.min = todayLocal();
  start.input.value = dateOffset(1);
  end.input.min = dateOffset(2);
  end.input.value = dateOffset(2);
  const adults = makeInput("Adults", "adults", "number");
  adults.input.min = "1";
  adults.input.value = "1";
  adults.input.max = "20";
  const children = makeInput("Children", "children", "number", false);
  children.input.min = "0";
  children.input.value = "0";
  children.input.max = "20";
  // Staff find the guest by searching instead of scrolling a long list.
  let selectedGuest = null;
  const guestBox = document.createElement("div");
  if (staffBooking) {
    const guestSearch = makeInput("Find a guest", "guestSearch", "search", false);
    guestSearch.input.placeholder = "Type at least 2 letters or digits (name, phone or email)";
    const guestResults = document.createElement("div");
    const guestChosen = document.createElement("p");
    guestChosen.className = "muted-note";
    const showChosen = () => {
      guestChosen.replaceChildren();
      guestSearch.wrapper.hidden = Boolean(selectedGuest);
      if (!selectedGuest) {
        guestChosen.textContent = "No guest selected yet.";
        return;
      }
      guestChosen.append(`Booking for ${selectedGuest.full_name}${selectedGuest.email ? ` · ${selectedGuest.email}` : ""} `);
      const change = document.createElement("button");
      change.type = "button";
      change.className = "button button-outline button-small";
      change.textContent = "Change guest";
      change.addEventListener("click", () => {
        selectedGuest = null;
        showChosen();
        guestSearch.input.focus();
      });
      guestChosen.appendChild(change);
    };
    let guestTimer = null;
    let guestRun = 0;
    const runGuestSearch = async () => {
      const mine = ++guestRun;
      const q = guestSearch.input.value.trim().replace(/[,()*%\\"]/g, " ").replace(/\s+/g, " ").trim();
      guestResults.replaceChildren();
      if (q.length < 2) return;
      const { data, error } = await sb
        .from("guests")
        .select("id,full_name,email,phone")
        .or(`full_name.ilike.*${q}*,email.ilike.*${q}*,phone.ilike.*${q}*`)
        .order("full_name")
        .limit(8);
      if (mine !== guestRun) return;
      if (error) {
        notify(`Unable to search guests: ${error.message}`, "error");
        return;
      }
      if (!data.length) {
        const none = document.createElement("p");
        none.className = "muted-note";
        none.textContent = "No guest found.";
        guestResults.appendChild(none);
        return;
      }
      data.forEach((guest) => {
        const pick = document.createElement("button");
        pick.type = "button";
        pick.className = "button button-outline button-small";
        pick.textContent = `${guest.full_name} · ${[guest.phone, guest.email].filter(Boolean).join(" · ") || "no contact details"}`;
        pick.addEventListener("click", () => {
          selectedGuest = guest;
          guestSearch.input.value = "";
          guestResults.replaceChildren();
          showChosen();
        });
        const line = document.createElement("div");
        line.appendChild(pick);
        guestResults.appendChild(line);
      });
    };
    guestSearch.input.addEventListener("input", () => {
      clearTimeout(guestTimer);
      guestTimer = setTimeout(runGuestSearch, 250);
    });
    guestBox.append(guestSearch.wrapper, guestResults, guestChosen);
    showChosen();
  }
  const request = makeInput("Special requests", "specialRequests", "textarea", false);
  const toolbar = document.createElement("div");
  toolbar.className = "toolbar";
  toolbar.append(start.wrapper, end.wrapper, adults.wrapper, children.wrapper);
  panel.appendChild(toolbar);
  if (staffBooking) panel.appendChild(guestBox);
  panel.appendChild(request.wrapper);
  const search = document.createElement("button");
  search.className = "button button-primary";
  search.type = "button";
  search.textContent = "Search availability";
  panel.appendChild(search);
  const results = document.createElement("div");
  panel.appendChild(results);

  const searchRooms = async () => {
    results.replaceChildren();
    if (!start.input.value || !end.input.value || end.input.value <= start.input.value || start.input.value < todayLocal()) {
      notify("Choose valid future check-in and check-out dates.", "error");
      return;
    }
    search.disabled = true;
    try {
      const { data, error } = await sb.rpc("get_available_rooms", {
        p_check_in: start.input.value,
        p_check_out: end.input.value,
        p_room_type_id: null
      });
      if (error) throw new Error(error.message);
      const availableRooms = await filterRoomsReadyForArrival(data, start.input.value);
      if (!availableRooms.length) {
        const empty = document.createElement("p");
        empty.className = "empty-state";
        empty.textContent = start.input.value === todayLocal()
          ? "No clean rooms are ready for an immediate stay. Try another date range."
          : "No rooms are available for those dates. Try another date range.";
        results.appendChild(empty);
        return;
      }
      const cards = document.createElement("div");
      cards.className = "room-cards";
      availableRooms.forEach((room) => {
        const card = document.createElement("article");
        card.className = "room-card";
        const heading = document.createElement("h3");
        heading.textContent = `${room.room_type} · ${room.room_number}`;
        const capacity = document.createElement("p");
        capacity.textContent = `Up to ${room.capacity} guests`;
        const rate = document.createElement("p");
        rate.textContent = `${currency(room.nightly_rate)} per night`;
        const reserve = document.createElement("button");
        reserve.type = "button";
        reserve.className = "button button-primary";
        reserve.textContent = staffBooking ? "Book for guest" : "Reserve this room";
        reserve.addEventListener("click", async () => {
          if (staffBooking && !selectedGuest) {
            notify("Select a guest before placing the reservation.", "error");
            return;
          }
          reserve.disabled = true;
          const { data: reservationId, error: bookingError } = await sb.rpc(
            staffBooking ? "reserve_room_for_guest" : "reserve_room",
            staffBooking ? {
              p_guest_id: selectedGuest.id,
              p_room_id: room.id,
              p_check_in: start.input.value,
              p_check_out: end.input.value,
              p_adults: Number(adults.input.value),
              p_children: Number(children.input.value),
              p_special_requests: request.input.value.trim() || null
            } : {
              p_room_id: room.id,
              p_check_in: start.input.value,
              p_check_out: end.input.value,
              p_adults: Number(adults.input.value),
              p_children: Number(children.input.value),
              p_special_requests: request.input.value.trim() || null
            }
          );
          reserve.disabled = false;
          if (bookingError) {
            notify(bookingError.message, "error");
            return;
          }
          notify(`Reservation confirmed. Reference: ${String(reservationId).slice(0, 8).toUpperCase()}`);
          await searchRooms();
        });
        card.append(heading, capacity, rate, reserve);
        cards.appendChild(card);
      });
      results.appendChild(cards);
    } catch (error) {
      notify(`Availability search failed: ${error.message}`, "error");
    } finally {
      search.disabled = false;
    }
  };
  search.addEventListener("click", searchRooms);
}

function formatReservationDateTime(date, time) {
  const datePart = String(date || "").slice(0, 10);
  if (!datePart) return "—";
  const timePart = String(time || "00:00").slice(0, 5);
  const value = new Date(`${datePart}T${timePart}:00+08:00`);
  if (Number.isNaN(value.getTime())) return "—";
  return new Intl.DateTimeFormat("en-US", {
    month: "short",
    day: "numeric",
    year: "numeric",
    hour: "numeric",
    minute: "2-digit",
    timeZone: "Asia/Manila"
  }).format(value);
}

function formatRecordedDateTime(value) {
  if (!value) return "—";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "—";
  return new Intl.DateTimeFormat("en-US", {
    month: "short",
    day: "numeric",
    year: "numeric",
    hour: "numeric",
    minute: "2-digit",
    timeZone: "Asia/Manila"
  }).format(date);
}

function cellWithLines(row, lines) {
  const td = document.createElement("td");
  td.classList.add("reservation-date-time-cell");
  lines.forEach((line) => {
    const span = document.createElement("span");
    span.textContent = line;
    td.appendChild(span);
  });
  row.appendChild(td);
  return td;
}

async function renderReservations(content, mode) {
  const isGuest = activeRole === "guest";
  const isAdmin = activeRole === "admin" && mode === "all";
  const isStayOperation = mode === "checkin" || mode === "checkout";
  const panel = addPanel(content, isAdmin ? "Reservation history & schedule" : mode === "checkin" ? "Today's arrivals & check-in" : mode === "checkout" ? "Today's departures & check-out" : "Reservations", isGuest ? "View and manage your upcoming and past stays." : isStayOperation ? "Review guest details, room assignments, stay dates, and charges before approving a stay status change." : ["manager", "accountant"].includes(activeRole) ? "" : "Reservation records and changes are protected by role-based database policies.");
  const rows = await loadRowsByRole(
    "reservations",
    "id,guest_id,room_id,check_in,check_out,check_in_time,check_out_time,checked_in_at,checked_out_at,status,adults,children,nightly_rate,created_at,guests(full_name,email,phone,address,identification_type,identification_number),rooms(room_number,status,cleaning_status,room_types(name))",
    isAdmin ? "created_at" : "check_in"
  );
  const financeVisible = isAdmin || isStayOperation;
  const [invoices, payments, serviceUsage] = financeVisible ? await Promise.all([
    loadRowsByRole("invoices", "id,reservation_id,total,status", "issued_at"),
    loadRowsByRole("payments", "invoice_id,amount,status", "paid_at"),
    loadRowsByRole("service_usage", "reservation_id,quantity,unit_price,invoice_id", "used_at")
  ]) : [[], [], []];
  const invoicesByReservation = new Map();
  const invoiceTotals = new Map();
  const voidInvoiceIds = new Set(invoices.filter((invoice) => invoice.status === "void").map((invoice) => invoice.id));
  invoices.forEach((invoice) => {
    const reservationInvoices = invoicesByReservation.get(invoice.reservation_id) || [];
    reservationInvoices.push(invoice);
    invoicesByReservation.set(invoice.reservation_id, reservationInvoices);
    invoiceTotals.set(invoice.reservation_id, Number(invoice.total));
  });
  const paidByInvoice = new Map();
  payments.filter((payment) => payment.status === "completed").forEach((payment) => {
    paidByInvoice.set(payment.invoice_id, (paidByInvoice.get(payment.invoice_id) || 0) + Number(payment.amount));
  });
  const servicesByReservation = new Map();
  const unbilledServicesByReservation = new Map();
  serviceUsage.forEach((usage) => {
    const charge = Number(usage.quantity) * Number(usage.unit_price);
    servicesByReservation.set(usage.reservation_id, (servicesByReservation.get(usage.reservation_id) || 0) + charge);
    if (!usage.invoice_id || voidInvoiceIds.has(usage.invoice_id)) {
      unbilledServicesByReservation.set(usage.reservation_id, (unbilledServicesByReservation.get(usage.reservation_id) || 0) + charge);
    }
  });
  const guests = isAdmin ? await loadRowsByRole("guests", "id,full_name,email", "full_name") : [];
  const rooms = isAdmin
    ? await loadRowsByRole("rooms", "id,room_number,status,cleaning_status,room_type_id,room_types(name,capacity,nightly_rate,active)", "room_number")
    : [];
  let editingReservation = null;
  let reservationForm;
  let guestField;
  let roomField;
  let checkInField;
  let checkOutField;
  let adultsField;
  let childrenField;
  let reservationFormButton;
  let cancelEditButton;

  if (isAdmin) {
    const formPanel = addPanel(content, "Create reservation", "Administrator-created reservations start pending and must be approved before they are confirmed.");
    guestField = makeSelect("Guest", "reservationGuest", [["", "Choose a guest"], ...guests.map((guest) => [
      guest.id, `${guest.full_name}${guest.email ? ` · ${guest.email}` : ""}`
    ])]);
    roomField = makeSelect("Room", "reservationRoom", [["", "Choose a room"], ...rooms
    .filter((room) => room.room_types?.active && room.status === "available")
      .map((room) => [room.id, `${room.room_number} · ${room.room_types?.name || "Room"} · ${currency(room.room_types?.nightly_rate)}`])]);
    checkInField = makeInput("Check-in date", "reservationCheckIn", "date");
    checkInField.input.min = todayLocal();
    checkInField.input.value = dateOffset(1);
    checkOutField = makeInput("Check-out date", "reservationCheckOut", "date");
    checkOutField.input.min = dateOffset(2);
    checkOutField.input.value = dateOffset(2);
    adultsField = makeInput("Adults", "reservationAdults", "number");
    adultsField.input.min = "1";
    adultsField.input.max = "20";
    adultsField.input.value = "1";
    childrenField = makeInput("Children", "reservationChildren", "number", false);
    childrenField.input.min = "0";
    childrenField.input.max = "20";
    childrenField.input.value = "0";
    reservationForm = makeForm(formPanel, [guestField, roomField, checkInField, checkOutField, adultsField, childrenField], "Create pending reservation", async (form) => {
      const selectedRoom = rooms.find((room) => room.id === roomField.input.value);
      if (!guestField.input.value || !selectedRoom) {
        notify("Choose a guest and an available room.", "error");
        return;
      }
      if (!editingReservation && selectedRoom.status !== "available") {
        notify("Choose a room currently marked available.", "error");
        return;
      }
      if (checkInField.input.value <= todayLocal() &&
          !isRoomReadyForCheckIn(selectedRoom)) {
        notify("This room is not ready for an immediate stay. Housekeeping must mark it clean first.", "error");
        return;
      }
      if (checkOutField.input.value <= checkInField.input.value) {
        notify("Check-out must be after check-in.", "error");
        return;
      }
      const guestCount = Number(adultsField.input.value) + Number(childrenField.input.value || 0);
      if (guestCount > Number(selectedRoom.room_types?.capacity || 0)) {
        notify("Guest count exceeds room capacity.", "error");
        return;
      }
      const args = {
        p_guest_id: guestField.input.value,
        p_room_id: roomField.input.value,
        p_check_in: checkInField.input.value,
        p_check_out: checkOutField.input.value,
        p_adults: Number(adultsField.input.value),
        p_children: Number(childrenField.input.value || 0)
      };
      const result = editingReservation
        ? await sb.rpc("admin_update_reservation", { p_reservation_id: editingReservation.id, ...args })
        : await sb.rpc("admin_create_pending_reservation", args);
      if (result.error) {
        notify(result.error.message, "error");
        return;
      }
      notify(editingReservation ? "Reservation updated." : "Pending reservation created.");
      editingReservation = null;
      form.reset();
      checkInField.input.value = dateOffset(1);
      checkOutField.input.value = dateOffset(2);
      adultsField.input.value = "1";
      childrenField.input.value = "0";
      reservationFormButton.textContent = "Create pending reservation";
      cancelEditButton.hidden = true;
      await renderModule("Reservations");
    });
    reservationFormButton = reservationForm.querySelector('button[type="submit"]');
    cancelEditButton = document.createElement("button");
    cancelEditButton.type = "button";
    cancelEditButton.className = "button button-outline button-small";
    cancelEditButton.textContent = "Cancel edit";
    cancelEditButton.hidden = true;
    cancelEditButton.addEventListener("click", () => {
      editingReservation = null;
      reservationForm.reset();
      checkInField.input.value = dateOffset(1);
      checkOutField.input.value = dateOffset(2);
      adultsField.input.value = "1";
      childrenField.input.value = "0";
      reservationFormButton.textContent = "Create pending reservation";
      cancelEditButton.hidden = true;
    });
    reservationForm.querySelector(".form-actions").appendChild(cancelEditButton);
  }

  const filters = document.createElement("div");
  filters.className = "toolbar";
  const statusFilter = makeSelect("Status", "reservationStatusFilter", [
    ["all", "All statuses"],
    ["pending", "Pending approval"],
    ["reserved", "Confirmed"],
    ["checked_in", "Checked in"],
    ["checked_out", "Checked out"],
    ["cancelled", "Cancelled"],
    ["no_show", "No show"]
  ], false);
  const fromFilter = makeInput(isStayOperation ? (mode === "checkin" ? "Arrival from" : "Departure from") : "Check-in from", "reservationFrom", "date", false);
  const toFilter = makeInput(isStayOperation ? (mode === "checkin" ? "Arrival to" : "Departure to") : "Check-in to", "reservationTo", "date", false);
  if (isStayOperation) {
    fromFilter.input.value = todayLocal();
    toFilter.input.value = todayLocal();
  }
  filters.append(statusFilter.wrapper, fromFilter.wrapper, toFilter.wrapper);
  const historyPanel = addPanel(content, isAdmin ? "Booking history" : "Reservation register");
  historyPanel.appendChild(filters);
  const tableContainer = document.createElement("div");
  if (isStayOperation) tableContainer.className = "reservation-stay-table";
  historyPanel.appendChild(tableContainer);

  const tableRows = mode === "checkin" ? rows.filter((item) => ["reserved", "checked_in"].includes(item.status) && item.check_in <= todayLocal())
    : mode === "checkout" ? rows.filter((item) => ["checked_in", "checked_out"].includes(item.status) && item.check_out <= todayLocal())
      : mode === "cancel" && !isGuest ? rows.filter((item) => ["pending", "reserved"].includes(item.status) && item.check_in >= todayLocal())
      : isGuest || mode === "cancel" ? rows.filter((item) => item.status === "reserved" && item.check_in > todayLocal())
        : rows;
  const drawTable = () => {
    const dateField = mode === "checkout" ? "check_out" : "check_in";
    const filteredRows = tableRows.filter((item) =>
      (statusFilter.input.value === "all" || !statusFilter.input.value || item.status === statusFilter.input.value)
      && (!fromFilter.input.value || item[dateField] >= fromFilter.input.value)
      && (!toFilter.input.value || item[dateField] <= toFilter.input.value)
    );
    tableContainer.replaceChildren();
    const headers = isStayOperation
      ? ["Reservation ID", "Guest", "Contact", "Room", "Stay schedule", "Guests", "Stay status", "Recorded arrival/departure", "Total charges", ...(mode === "checkin" ? ["Service charges"] : []), "Paid", ...(mode === "checkin" ? ["Balance"] : []), "Actions"]
      : ["Reservation ID", "Guest", "Room assigned", "Check-in", "Check-out", "Guests", "Reservation date", "Total amount", "Status", ...(mode === "cancel" ? [] : ["Actions"])];
    makeTable(tableContainer, headers, filteredRows, (reservation, row) => {
      const reservationInvoices = invoicesByReservation.get(reservation.id) || [];
      const activeInvoices = reservationInvoices.filter((item) => item.status !== "void");
      const hasActiveInvoice = activeInvoices.length > 0;
      const nights = Math.max(0, Math.round((new Date(`${reservation.check_out}T00:00:00`) - new Date(`${reservation.check_in}T00:00:00`)) / 86400000));
      const estimatedRoomCharge = nights * Number(reservation.nightly_rate || 0);
      const serviceCharge = servicesByReservation.get(reservation.id) || 0;
      const unbilledServiceCharge = unbilledServicesByReservation.get(reservation.id) || 0;
      const invoiceTotal = hasActiveInvoice
        ? activeInvoices.reduce((sum, item) => sum + Number(item.total), 0)
        : estimatedRoomCharge + serviceCharge;
      const paid = activeInvoices.reduce((sum, item) => sum + (paidByInvoice.get(item.id) || 0), 0);
      const balance = hasActiveInvoice
        ? activeInvoices.reduce((sum, item) => sum + Math.max(0, Number(item.total) - (paidByInvoice.get(item.id) || 0)), 0) + unbilledServiceCharge
        : invoiceTotal;
      cell(row, String(reservation.id).slice(0, 8));
      cell(row, `${reservation.guests?.full_name || "Guest"}${reservation.guests?.email ? ` · ${reservation.guests.email}` : ""}`);
      if (isStayOperation) {
        cell(row, [
          reservation.guests?.phone,
          reservation.guests?.address,
          reservation.guests?.identification_type || reservation.guests?.identification_number
            ? `ID: ${[reservation.guests?.identification_type, reservation.guests?.identification_number].filter(Boolean).join(" ")}`
            : null
        ].filter(Boolean).join(" · ") || "—");
        cell(row, `${reservation.rooms?.room_number || "—"} · ${reservation.rooms?.room_types?.name || "Room"}`);
        cellWithLines(row, [
          `In: ${formatReservationDateTime(reservation.check_in, reservation.check_in_time)}`,
          `Out: ${formatReservationDateTime(reservation.check_out, reservation.check_out_time)}`
        ]);
        cell(row, `${reservation.adults ?? 0} adult(s) · ${reservation.children ?? 0} child(ren)`);
        cell(row, humanize(reservation.status));
        cellWithLines(row, [
          `In: ${formatRecordedDateTime(reservation.checked_in_at)}`,
          `Out: ${formatRecordedDateTime(reservation.checked_out_at)}`
        ]);
        cell(row, currency(invoiceTotal + (hasActiveInvoice ? unbilledServiceCharge : 0)));
        if (mode === "checkin") cell(row, currency(serviceCharge));
        cell(row, currency(paid));
        if (mode === "checkin") cell(row, `${currency(balance)}${reservationInvoices.length > 0 && !hasActiveInvoice ? " (void invoice)" : ""}`);
        const actionCell = document.createElement("td");
        const transitionStatus = mode === "checkin" ? "reserved" : "checked_in";
        if (reservation.status === transitionStatus && ["admin", "manager", "receptionist"].includes(activeRole)) {
          const action = document.createElement("button");
          action.type = "button";
          action.className = "button button-primary button-small";
          action.textContent = mode === "checkin" ? "Authorize check-in" : "Authorize check-out";
          const roomReady = isRoomReadyForCheckIn(reservation.rooms);
          if (mode === "checkin" && !roomReady) {
            action.disabled = true;
            action.textContent = "Room not ready";
            action.title = "Housekeeping must mark the room clean before check-in.";
          }
          action.addEventListener("click", async () => {
            if (mode === "checkin" && !roomReady) {
              notify("Housekeeping must mark this room clean before check-in.", "error");
              return;
            }
            if (mode === "checkout" && balance > 0) {
              notify("Collect the outstanding balance, including unbilled service charges, before check-out.", "error");
              return;
            }
            action.disabled = true;
            const { error } = await sb.rpc("transition_reservation", {
              p_reservation_id: reservation.id,
              p_status: mode === "checkin" ? "checked_in" : "checked_out"
            });
            if (error) {
              notify(error.message, "error");
              action.disabled = false;
              return;
            }
            notify(`Reservation ${mode === "checkin" ? "checked in" : "checked out"}.`);
            await renderModule(mode === "checkin" ? "Check-in" : "Check-out");
          });
          actionCell.appendChild(action);
        } else {
          actionCell.textContent = mode === "checkin" ? "Arrival recorded" : "Departure recorded";
        }
        row.appendChild(actionCell);
        return;
      }
      cell(row, `${reservation.rooms?.room_number || "—"} · ${reservation.rooms?.room_types?.name || "Room"}`);
      cell(row, formatDate(reservation.check_in));
      cell(row, formatDate(reservation.check_out));
      cell(row, `${reservation.adults ?? 0} adult(s) · ${reservation.children ?? 0} child(ren)`);
      cell(row, reservation.created_at ? formatManilaDateTime(reservation.created_at) : "—");
      const total = invoiceTotals.has(reservation.id)
        ? currency(invoiceTotals.get(reservation.id))
        : currency(estimatedRoomCharge + serviceCharge);
      cell(row, total);
      cell(row, humanize(reservation.status));
      if (mode === "cancel") return;
      const actions = document.createElement("td");
      if (isAdmin) {
        if (reservation.status === "pending") {
          const approve = document.createElement("button");
          approve.type = "button";
          approve.className = "button button-primary button-small";
          approve.textContent = "Approve";
          approve.addEventListener("click", async () => {
            approve.disabled = true;
            const { error } = await sb.rpc("transition_reservation", {
              p_reservation_id: reservation.id,
              p_status: "reserved"
            });
            if (error) {
              notify(error.message, "error");
              approve.disabled = false;
              return;
            }
            notify("Reservation approved and confirmed.");
            await renderModule("Reservations");
          });
          actions.appendChild(approve);
        }
        if (["pending", "reserved"].includes(reservation.status)) {
          const edit = document.createElement("button");
          edit.type = "button";
          edit.className = "button button-outline button-small";
          edit.textContent = "Modify";
          edit.addEventListener("click", () => {
            editingReservation = reservation;
            if (!Array.from(roomField.input.options).some((option) => option.value === reservation.room_id)) {
              const assignedRoom = rooms.find((room) => room.id === reservation.room_id);
              if (assignedRoom) {
                roomField.input.appendChild(new Option(
                  `${assignedRoom.room_number} · ${assignedRoom.room_types?.name || "Room"} · ${currency(assignedRoom.room_types?.nightly_rate)} (current assignment)`,
                  assignedRoom.id
                ));
              }
            }
            guestField.input.value = reservation.guest_id;
            roomField.input.value = reservation.room_id;
            checkInField.input.value = reservation.check_in;
            checkOutField.input.value = reservation.check_out;
            adultsField.input.value = reservation.adults;
            childrenField.input.value = reservation.children;
            reservationFormButton.textContent = "Save reservation";
            cancelEditButton.hidden = false;
            reservationForm.scrollIntoView({ behavior: "smooth", block: "start" });
          });
          actions.appendChild(edit);
        }
        if (["pending", "reserved"].includes(reservation.status)) {
          const cancel = document.createElement("button");
          cancel.type = "button";
          cancel.className = "button button-outline button-small";
          cancel.textContent = "Cancel";
          cancel.addEventListener("click", async () => {
            cancel.disabled = true;
            const { error } = await sb.rpc("transition_reservation", {
              p_reservation_id: reservation.id,
              p_status: "cancelled"
            });
            if (error) {
              notify(error.message, "error");
              cancel.disabled = false;
              return;
            }
            notify("Reservation cancelled.");
            await renderModule("Reservations");
          });
          actions.appendChild(cancel);
        }
      } else if (mode === "all" && ["admin", "manager", "receptionist", "reservation_officer"].includes(activeRole)) {
        const invoice = document.createElement("button");
        invoice.type = "button";
        invoice.className = "button button-outline button-small";
        invoice.textContent = "Create invoice";
        invoice.addEventListener("click", async () => {
          const { data, error } = await sb.rpc("create_invoice", { p_reservation_id: reservation.id });
          if (error) notify(error.message, "error");
          else {
            notify(`Invoice created: ${data}`);
            await renderModule("Reservations");
          }
        });
        actions.appendChild(invoice);
      } else if (mode && tableRows.includes(reservation)
        && (isGuest || ["admin", "manager", "receptionist", "reservation_officer"].includes(activeRole))) {
        if (mode === "cancel" && !isGuest && window.ReservationDeskCore) {
          // Staff cancel with a reason and who cancelled, so the guest gets the right email.
          ReservationDeskCore.addCancelButtons(actions, reservation, "Cancellation");
        } else {
          const button = document.createElement("button");
          button.className = "button button-outline button-small";
          button.type = "button";
          button.textContent = mode === "checkin" ? "Check in" : mode === "checkout" ? "Check out" : "Cancel";
          button.addEventListener("click", async () => {
            button.disabled = true;
            const { error } = isGuest
              ? await sb.rpc("cancel_own_reservation", { p_reservation_id: reservation.id })
              : await sb.rpc("transition_reservation", {
                p_reservation_id: reservation.id,
                p_status: mode === "checkin" ? "checked_in" : mode === "checkout" ? "checked_out" : "cancelled"
              });
            if (error) {
              notify(error.message, "error");
              button.disabled = false;
              return;
            }
            notify(`Reservation ${humanize(mode === "checkin" ? "checked_in" : mode === "checkout" ? "checked_out" : "cancelled")}.`);
            await renderModule(mode === "checkin" ? "Check-in" : mode === "checkout" ? "Check-out" : isGuest ? "My Reservations" : "Cancellation");
          });
          actions.appendChild(button);
        }
      }
      row.appendChild(actions);
    });
  };
  [statusFilter.input, fromFilter.input, toFilter.input].forEach((input) => input.addEventListener("change", drawTable));
  drawTable();

  if (isAdmin) {
    const upcoming = rows
      .filter((reservation) => ["pending", "reserved"].includes(reservation.status) && reservation.check_out >= todayLocal())
      .sort((left, right) => left.check_in.localeCompare(right.check_in));
    const schedulePanel = addPanel(content, "Upcoming reservation schedule", `${upcoming.length} upcoming stay(s).`);
    makeTable(schedulePanel, ["Arrival", "Departure", "Guest", "Room", "Status"], upcoming, (reservation, row) => {
      cell(row, formatDate(reservation.check_in));
      cell(row, formatDate(reservation.check_out));
      cell(row, reservation.guests?.full_name || "Guest");
      cell(row, reservation.rooms?.room_number);
      cell(row, humanize(reservation.status));
    });
  }
}

async function renderGuestRegistration(content) {
  const isGuest = activeRole === "guest";
  const limited = activeRole === "accountant";
  const panel = addPanel(content, "Guest registration", isGuest ? "View and update your own guest contact details." : limited ? "Limited guest details associated with invoice records." : "");
  const selection = limited
    ? "id,full_name,email,phone,created_at"
    : "id,profile_id,full_name,email,phone,identification_type,identification_number,created_at";
  let guestQuery = sb.from("guests").select(selection).order("full_name");
  if (isGuest) guestQuery = guestQuery.eq("profile_id", currentUser.id);
  const guestResult = await guestQuery;
  if (guestResult.error) throw new Error(guestResult.error.message);
  const rows = guestResult.data || [];
  const guestGroups = new Map();
  rows.forEach((guest) => {
    const nameKey = String(guest.full_name || "").normalize("NFKC").trim().replace(/\s+/g, " ").toLowerCase();
    const email = String(guest.email || "").trim().toLowerCase();
    const phone = String(guest.phone || "").replace(/\D/g, "");
    const identity = nameKey ? `name:${nameKey}` : email ? `email:${email}` : phone ? `phone:${phone}` : `id:${guest.id}`;
    const group = guestGroups.get(identity) || { latest: guest, ids: [] };
    group.ids.push(guest.id);
    if (new Date(guest.created_at || 0) > new Date(group.latest.created_at || 0)) group.latest = guest;
    guestGroups.set(identity, group);
  });
  const displayGuests = [...guestGroups.values()]
    .map(({ latest, ids }) => ({ ...latest, _guestIds: ids }))
    .sort((a, b) => String(a.full_name || "").localeCompare(String(b.full_name || "")));
  const reservations = !limited ? await loadRowsByRole("reservations", "id,guest_id,room_id,check_in,check_out,status,rooms(room_number)", "check_in") : [];
  const name = makeInput("Full name", "guestName");
  const email = makeInput("Email", "guestEmail", "email", false);
  const phone = makeInput("Phone", "guestPhone", "tel", false);
  const identificationType = makeInput("Identification type", "guestIdentificationType", "text", false);
  const identificationNumber = makeInput("Identification details", "guestIdentificationNumber", "text", false);
  let editingGuestIds = isGuest && rows[0]?.id ? [rows[0].id] : null;
  const canEdit = isGuest ? Boolean(editingGuestIds) : ["admin", "manager", "receptionist", "reservation_officer"].includes(activeRole);
  if (isGuest && editingGuestIds) {
    name.input.value = rows[0].full_name || "";
    email.input.value = rows[0].email || "";
    phone.input.value = rows[0].phone || "";
    identificationType.input.value = rows[0].identification_type || "";
    identificationNumber.input.value = rows[0].identification_number || "";
  }
  let guestForm = null;
  let guestFormButton = null;
  let cancelGuestEdit = null;
  if (canEdit) {
  guestForm = makeForm(panel, [name, email, phone, ...(isGuest ? [] : [identificationType, identificationNumber])], isGuest ? "Update my details" : "Register guest", async (form) => {
    const values = {
      full_name: name.input.value.trim(),
      email: email.input.value.trim() || null,
      phone: phone.input.value.trim() || null
    };
    if (!isGuest) {
      values.identification_type = identificationType.input.value.trim() || null;
      values.identification_number = identificationNumber.input.value.trim() || null;
    }
    const result = editingGuestIds
      ? await sb.from("guests").update(values).in("id", editingGuestIds).select("id")
      : await sb.from("guests").insert(values).select("id").single();
    const { error } = result;
    if (error) {
      notify(error.message, "error");
      return;
    }
    const wasEditing = Boolean(editingGuestIds);
    if (wasEditing && (!result.data || result.data.length !== editingGuestIds.length)) {
      notify("Guest details were not updated for every linked guest record. Refresh and try again.", "error");
      return;
    }
    notify(wasEditing ? "Guest information updated." : "Guest registered.");
    editingGuestIds = null;
    form.reset();
    guestFormButton.textContent = "Register guest";
    cancelGuestEdit.hidden = true;
    await renderModule("Guest Registration");
  });
  guestFormButton = guestForm.querySelector('button[type="submit"]');
  cancelGuestEdit = document.createElement("button");
  cancelGuestEdit.type = "button";
  cancelGuestEdit.className = "button button-outline button-small";
  cancelGuestEdit.textContent = "Cancel edit";
  cancelGuestEdit.hidden = true;
  cancelGuestEdit.addEventListener("click", () => {
    editingGuestIds = null;
    guestForm.reset();
    guestFormButton.textContent = "Register guest";
    cancelGuestEdit.hidden = true;
  });
  if (!isGuest) guestForm.querySelector(".form-actions").appendChild(cancelGuestEdit);
  }
  const search = makeInput("Search guests", "guestSearch", "search", false);
  const searchToolbar = document.createElement("div");
  searchToolbar.className = "toolbar";
  searchToolbar.appendChild(search.wrapper);
  const listPanel = addPanel(content, "Guest register", `${displayGuests.length} registered guest(s).`);
  listPanel.appendChild(searchToolbar);
  const guestTable = document.createElement("div");
  listPanel.appendChild(guestTable);
  const historyPanel = addPanel(content, "Guest reservation history", isGuest ? "Your reservation history." : "Reservation history for this registered guest.");
  historyPanel.hidden = limited || !isGuest;
  const historyContent = document.createElement("div");
  historyPanel.appendChild(historyContent);
  const drawGuests = () => {
    const query = search.input.value.trim().toLowerCase();
    const filtered = displayGuests.filter((guest) => [
      guest.id, guest.full_name, guest.email, guest.phone,
      guest.identification_type, guest.identification_number
    ].some((value) => String(value || "").toLowerCase().includes(query)));
    guestTable.replaceChildren();
    const headers = limited
      ? ["Guest ID", "Full name", "Phone", "Email", "Registered"]
      : ["Guest ID", "Full name", "Phone", "Email", "Identification", "Registered", ...(canEdit && !isGuest ? ["Actions"] : [])];
    makeTable(guestTable, headers, filtered, (guest, row) => {
      const guestRef = cell(row, String(guest.id).slice(0, 8).toUpperCase());
      guestRef.title = `Guest ID: ${String(guest.id)}`;
      cell(row, guest.full_name);
      cell(row, guest.phone);
      cell(row, guest.email);
      if (!limited) {
        cell(row, [guest.identification_type, guest.identification_number].filter(Boolean).join(" · "));
      }
      cell(row, formatManilaDate(guest.created_at));
      if (canEdit && !isGuest) {
      const actions = document.createElement("td");
      const edit = document.createElement("button");
      edit.type = "button";
      edit.className = "button button-outline button-small";
      edit.textContent = "Edit";
      edit.addEventListener("click", () => {
        editingGuestIds = guest._guestIds;
        name.input.value = guest.full_name || "";
        email.input.value = guest.email || "";
        phone.input.value = guest.phone || "";
        identificationType.input.value = guest.identification_type || "";
        identificationNumber.input.value = guest.identification_number || "";
        guestFormButton.textContent = "Save guest";
        cancelGuestEdit.hidden = false;
        guestForm.scrollIntoView({ behavior: "smooth", block: "start" });
      });
      const history = document.createElement("button");
      history.type = "button";
      history.className = "button button-outline button-small";
      history.textContent = "History";
      history.addEventListener("click", () => {
        historyPanel.hidden = false;
        const guestIds = new Set(guest._guestIds);
        const stays = reservations
          .filter((reservation) => guestIds.has(reservation.guest_id))
          .sort((a, b) => String(b.check_in).localeCompare(String(a.check_in)));
        historyContent.replaceChildren();
        const heading = document.createElement("p");
        heading.textContent = `${guest.full_name} · ${stays.length} reservation(s)`;
        historyContent.appendChild(heading);
        makeTable(historyContent, ["Reservation ID", "Room", "Check-in", "Check-out", "Status"], stays, (reservation, historyRow) => {
          cell(historyRow, String(reservation.id).slice(0, 8).toUpperCase());
          cell(historyRow, reservation.rooms?.room_number || "—");
          cell(historyRow, formatDate(reservation.check_in));
          cell(historyRow, formatDate(reservation.check_out));
          cell(historyRow, humanize(reservation.status));
        });
        historyPanel.scrollIntoView({ behavior: "smooth", block: "start" });
      });
      actions.append(edit, history);
      row.appendChild(actions);
      } else if (isGuest) {
        const stays = reservations.filter((reservation) => reservation.guest_id === guest.id);
        historyContent.replaceChildren();
        makeTable(historyContent, ["Reservation ID", "Room", "Check-in", "Check-out", "Status"], stays, (reservation, historyRow) => {
          cell(historyRow, String(reservation.id).slice(0, 8));
          cell(historyRow, reservation.rooms?.room_number || "—");
          cell(historyRow, formatDate(reservation.check_in));
          cell(historyRow, formatDate(reservation.check_out));
          cell(historyRow, humanize(reservation.status));
        });
      }
    });
  };
  search.input.addEventListener("input", drawGuests);
  search.wrapper.hidden = isGuest || limited;
  drawGuests();
}

/* Manager: bookings that guests made themselves on the website */
async function renderOnlineReservations(content) {
  const { content: page } = setContentTitle("Online reservations", "Bookings made by guests themselves through the website. The reservation officer confirms or rejects them.");
  const all = await loadRowsByRole(
    "reservations",
    "id,created_by,status,status_note,check_in,check_out,adults,children,total_amount,created_at,guests(full_name,email,phone,profile_id),rooms(room_number,room_types(name))",
    "created_at"
  );
  // Online = booked by the guest (with an account, or as a visitor). Bookings entered by staff are not listed here.
  const online = all
    .filter((r) => !r.created_by || r.created_by === r.guests?.profile_id)
    .sort((a, b) => String(b.created_at).localeCompare(String(a.created_at)));

  const byHotel = /^(Cancelled by hotel|Rejected)/;
  const statusText = (r) => {
    if (r.status === "pending") return "Awaiting confirmation";
    if (r.status === "reserved") return "Confirmed";
    if (r.status === "cancelled") return byHotel.test(String(r.status_note || "")) ? "Cancelled by hotel" : "Cancelled by guest";
    return humanize(r.status);
  };
  const dayOfIso = (iso) => {
    return manilaDateString(new Date(iso));
  };
  const nightsOf = (r) => Math.max(0, Math.round((new Date(`${r.check_out}T00:00:00`) - new Date(`${r.check_in}T00:00:00`)) / 86400000));

  const summary = addPanel(page, "Online bookings at a glance", "Counts of every booking guests made online.");
  const stats = document.createElement("div");
  stats.className = "stat-grid";
  addOverviewStat(stats, "Online bookings", online.length, "All time");
  addOverviewStat(stats, "Awaiting confirmation", online.filter((r) => r.status === "pending").length, "Need a decision");
  addOverviewStat(stats, "Confirmed", online.filter((r) => r.status === "reserved").length, "Upcoming stays");
  addOverviewStat(stats, "Checked in", online.filter((r) => r.status === "checked_in").length, "In the hotel now");
  addOverviewStat(stats, "Cancelled", online.filter((r) => r.status === "cancelled").length, "By guest or hotel");
  summary.appendChild(stats);

  const panel = addPanel(page, "Online reservations", "");
  const monthNames = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
  const years = [...new Set(online.filter((r) => r.created_at).map((r) => dayOfIso(r.created_at).slice(0, 4)).concat(todayLocal().slice(0, 4)))].sort().reverse();
  const status = makeSelect("Status", "onlineStatus", [
    ["", "All statuses"], ["pending", "Awaiting confirmation"], ["reserved", "Confirmed"],
    ["checked_in", "Checked in"], ["checked_out", "Checked out"], ["cancelled", "Cancelled"], ["no_show", "No show"]
  ], false);
  const month = makeSelect("Booked in month", "onlineMonth", [["", "All months"], ...monthNames.map((name, i) => [String(i + 1).padStart(2, "0"), name])], false);
  const year = makeSelect("Year", "onlineYear", [["", "All years"], ...years.map((y) => [y, y])], false);
  const search = makeInput("Search guest, phone, email or room", "onlineSearch", "search", false);
  const bar = document.createElement("div");
  bar.className = "toolbar";
  bar.append(status.wrapper, month.wrapper, year.wrapper, search.wrapper);
  panel.appendChild(bar);
  const host = document.createElement("div");
  panel.appendChild(host);

  const draw = () => {
    host.replaceChildren();
    const q = search.input.value.trim().toLowerCase();
    const shown = online.filter((r) => {
      const booked = r.created_at ? dayOfIso(r.created_at) : "";
      return (!status.input.value || r.status === status.input.value)
        && (!year.input.value || booked.slice(0, 4) === year.input.value)
        && (!month.input.value || booked.slice(5, 7) === month.input.value)
        && (!q || [r.guests?.full_name, r.guests?.phone, r.guests?.email, r.rooms?.room_number].some((v) => String(v || "").toLowerCase().includes(q)));
    });
    const count = document.createElement("p");
    count.className = "muted-note";
    count.textContent = `${shown.length} online booking(s)`;
    host.appendChild(count);
    makeTable(host, ["Reference", "Guest", "Contact", "Room", "Stay", "Guests", "Total", "Status", "Booked"], shown, (r, row) => {
      const ref = cell(row, String(r.id).slice(0, 8).toUpperCase());
      ref.title = String(r.id);
      cell(row, r.guests?.full_name || "Guest");
      cell(row, [r.guests?.phone, r.guests?.email].filter(Boolean).join(" · ") || "—");
      cell(row, r.rooms ? `${r.rooms.room_number} · ${r.rooms.room_types?.name || "Room"}` : "—");
      cell(row, `${formatDate(r.check_in)} → ${formatDate(r.check_out)} (${nightsOf(r)} night/s)`);
      cell(row, Number(r.adults || 0) + Number(r.children || 0));
      cell(row, currency(r.total_amount));
      cell(row, statusText(r));
      const booked = cell(row, r.created_at ? `${formatManilaDate(r.created_at)}\n${formatManilaTime(r.created_at)}` : "—");
      booked.style.whiteSpace = "pre-line";
    });
  };
  [status.input, month.input, year.input].forEach((input) => input.addEventListener("change", draw));
  search.input.addEventListener("input", draw);
  draw();
}