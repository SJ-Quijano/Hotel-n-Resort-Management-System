// Provides reception desk front desk behavior and data handling.
/* Receptionist workspace for staff/dashboard.html. */
(function () {
  "use strict";

  const RES_SELECT =
    "id,guest_id,room_id,check_in,check_out,check_in_time,check_out_time,checked_in_at,checked_out_at," +
    "status,adults,children,nightly_rate,special_requests," +
    "guests(full_name,email,phone),rooms(room_number,status,cleaning_status,room_types(name))";

  const ROUTES = ["Room Availability", "Walk-in Booking", "Reservations", "Check-in", "Check-out", "Payment", "Guest Requests"];

  /* ---------- small helpers ---------- */
  const hm = (value) => (value ? String(value).slice(0, 5) : "—");
  const guestName = (r) => r.guests?.full_name || "Guest";
  const roomLabel = (r) => (r.rooms ? `${r.rooms.room_number} · ${r.rooms.room_types?.name || "Room"}` : "—");
  const contactOf = (r) => [r.guests?.phone, r.guests?.email].filter(Boolean).join(" · ") || "—";
  const nightsOf = (r) =>
    Math.max(0, Math.round((new Date(`${r.check_out}T00:00:00`) - new Date(`${r.check_in}T00:00:00`)) / 86400000));
  const scheduleOf = (r) =>
    `${formatDate(r.check_in)} ${hm(r.check_in_time)} → ${formatDate(r.check_out)} ${hm(r.check_out_time)}`;
  const guestCountOf = (r) =>
    `${r.adults ?? 0} adult(s) · ${r.children ?? 0} child(ren)`;
  const matches = (query, values) =>
    !query || values.some((value) => String(value || "").toLowerCase().includes(query));
  const markerTextOf = (line) => {
    const text = String(line || "").trim();
    if (!text.startsWith("[")) return "";
    const close = text.indexOf("]");
    return close >= 0 ? text.slice(0, close + 1) : "";
  };
  const requestLinesOf = (value) => String(value || "")
    .replace(/\r\n?/g, "\n")
    .split("\n")
    .map((line) => line.trim())
    .filter(Boolean);
  const visibleSpecialRequests = (value) => requestLinesOf(value)
    .filter((line) => {
      const marker = markerTextOf(line).toLowerCase();
      return !marker.startsWith("[guest change request") && !marker.startsWith("[change request handled") && !marker.startsWith("[request handled");
    });
  const openChangeRequests = (value) => requestLinesOf(value)
    .filter((line) => markerTextOf(line).toLowerCase().startsWith("[guest change request"))
    .map((line) => ({ text: line.slice(markerTextOf(line).length).trim(), status: "Pending" }))
    .filter((item) => item.text);
  const handledChangeRequests = (value) => requestLinesOf(value)
    .filter((line) => markerTextOf(line).toLowerCase().startsWith("[change request handled"))
    .map((line) => ({ text: line.slice(markerTextOf(line).length).trim(), status: "Completed" }))
    .filter((item) => item.text);

  function openReservationRequests(r) {
    const overlay = document.createElement("div");
    overlay.className = "reservation-request-overlay";

    const card = document.createElement("section");
    card.className = "reservation-request-card";
    card.setAttribute("role", "dialog");
    card.setAttribute("aria-modal", "true");

    const header = document.createElement("div");
    header.className = "reservation-request-header";
    const heading = document.createElement("div");
    const title = document.createElement("h3");
    title.textContent = "Reservation requests";
    const subtitle = document.createElement("p");
    subtitle.textContent = `${guestName(r)} · ${String(r.id).slice(0, 8).toUpperCase()}`;
    heading.append(title, subtitle);
    const close = smallButton("Close", false, () => overlay.remove());
    header.append(heading, close);

    const summary = document.createElement("div");
    summary.className = "reservation-request-summary";
    [["Room", roomLabel(r)], ["Stay", scheduleOf(r)], ["Guests", guestCountOf(r)], ["Status", humanize(r.status)]].forEach(([label, value]) => {
      const item = document.createElement("div");
      const key = document.createElement("span");
      key.textContent = label;
      const detail = document.createElement("strong");
      detail.textContent = value;
      item.append(key, detail);
      summary.appendChild(item);
    });

    const body = document.createElement("div");
    body.className = "reservation-request-sections";

    const addSection = (label, items, emptyText) => {
      const section = document.createElement("section");
      section.className = "reservation-request-section";
      const sectionTitle = document.createElement("h4");
      sectionTitle.textContent = label;
      section.appendChild(sectionTitle);
      const list = document.createElement("ul");
      if (items.length) {
        items.forEach((item) => {
          const li = document.createElement("li");
          li.textContent = typeof item === "string" ? item : item.text;
          if (typeof item !== "string") {
            const badge = document.createElement("span");
            badge.className = `reservation-request-status ${item.status.toLowerCase()}`;
            badge.textContent = item.status;
            li.appendChild(badge);
          }
          list.appendChild(li);
        });
      } else {
        const li = document.createElement("li");
        li.className = "reservation-request-empty";
        li.textContent = emptyText;
        list.appendChild(li);
      }
      section.appendChild(list);
      body.appendChild(section);
    };

    addSection("Special requests", visibleSpecialRequests(r.special_requests), "No special requests");
    addSection("Change requests", [...openChangeRequests(r.special_requests), ...handledChangeRequests(r.special_requests)], "No change requests");

    card.append(header, summary, body);
    overlay.appendChild(card);
    overlay.addEventListener("click", (event) => {
      if (event.target === overlay) overlay.remove();
    });
    document.addEventListener("keydown", function escapeListener(event) {
      if (event.key === "Escape") {
        overlay.remove();
        document.removeEventListener("keydown", escapeListener);
      }
    });
    document.body.appendChild(overlay);
  }

  function paymentLookup(invoices, payments) {
    const invoiceByReservation = new Map(invoices.map((invoice) => [invoice.reservation_id, invoice]));
    const paidByInvoice = new Map();
    payments
      .filter((payment) => payment.status === "completed")
      .forEach((payment) => {
        paidByInvoice.set(payment.invoice_id, (paidByInvoice.get(payment.invoice_id) || 0) + Number(payment.amount));
      });
    return {
      invoiceByReservation,
      paidByInvoice,
      of(reservation) {
        const invoice = invoiceByReservation.get(reservation.id);
        if (!invoice) {
          const estimate = nightsOf(reservation) * Number(reservation.nightly_rate || 0);
          return { text: `Not invoiced · est. ${currency(estimate)}`, balance: estimate, invoiced: false };
        }
        if (invoice.status === "void") return { text: "Invoice void", balance: 0, invoiced: true };
        const paid = paidByInvoice.get(invoice.id) || 0;
        const balance = Math.max(0, Number(invoice.total) - paid);
        if (balance <= 0) return { text: "Paid in full", balance: 0, invoiced: true };
        return {
          text: `${paid > 0 ? "Partially paid" : "Unpaid"} · ${currency(balance)} due`,
          balance,
          invoiced: true
        };
      }
    };
  }

  async function loadFinance() {
    const [invoices, payments] = await Promise.all([
      loadRowsByRole("invoices", "id,reservation_id,total,status", "issued_at"),
      loadRowsByRole("payments", "invoice_id,amount,status", "paid_at")
    ]);
    return paymentLookup(invoices, payments);
  }

  function smallButton(label, primary, onClick) {
    const button = document.createElement("button");
    button.type = "button";
    button.className = `button ${primary ? "button-primary" : "button-outline"} button-small`;
    button.textContent = label;
    button.addEventListener("click", () => onClick(button));
    return button;
  }

  // Styled "are you sure" box for money actions. Resolves true or false.
  function confirmAction({ title, message = "", confirmText = "Confirm" }) {
    return new Promise((resolve) => {
      const overlay = document.createElement("div");
      overlay.className = "reception-confirm-overlay";
      overlay.setAttribute("role", "dialog");
      overlay.setAttribute("aria-modal", "true");
      const card = document.createElement("div");
      card.className = "reception-confirm-card";
      const heading = document.createElement("h3");
      heading.textContent = title;
      const text = document.createElement("p");
      text.className = "reception-confirm-message";
      text.textContent = message;
      const row = document.createElement("div");
      row.className = "reception-confirm-actions";
      const finish = (value) => { overlay.remove(); resolve(value); };
      const cancel = document.createElement("button");
      cancel.type = "button";
      cancel.textContent = "Cancel";
      cancel.className = "reception-confirm-button reception-confirm-cancel";
      cancel.addEventListener("click", () => finish(false));
      const ok = document.createElement("button");
      ok.type = "button";
      ok.textContent = confirmText;
      ok.className = "reception-confirm-button reception-confirm-primary";
      ok.addEventListener("click", () => finish(true));
      row.append(cancel, ok);
      card.append(heading, text, row);
      overlay.appendChild(card);
      overlay.addEventListener("click", (event) => { if (event.target === overlay) finish(false); });
      overlay.addEventListener("keydown", (event) => { if (event.key === "Escape") finish(false); });
      document.body.appendChild(overlay);
      ok.focus();
    });
  }

    // Redraw the Payment page but stay where you were scrolled to
  async function refreshKeepingPlace(name) {
    const y = window.scrollY;
    await renderModule(name);
    window.scrollTo(0, y);
  }


  /* ---------- printing (booking confirmations and receipts) ---------- */
  function printConfirmation(reservation) {
    printBookingConfirmation(reservation);
  }

  async function printReceipt(payment, invoice, reservation) {
    try {
      const [invoiceRes, paymentRes, stayRes, paymentsRes, usageRes, servicesRes, settingsRes] = await Promise.all([
        sb.from("invoices").select("*").eq("id", invoice.id).maybeSingle(),
        sb.from("payments").select("*").eq("id", payment.id).maybeSingle(),
        sb.from("reservations").select(RES_SELECT).eq("id", invoice.reservation_id).maybeSingle(),
        sb.from("payments").select("*").eq("invoice_id", invoice.id).order("paid_at", { ascending: true }),
        sb.from("service_usage").select("service_id,quantity,unit_price").eq("invoice_id", invoice.id),
        sb.from("services").select("id,name"),
        sb.from("system_settings").select("key,value").in("key", ["hotel_name", "support_email"])
      ]);
      const failure = invoiceRes.error || paymentRes.error || stayRes.error || paymentsRes.error || usageRes.error || servicesRes.error;
      if (failure) { notify(`Unable to load the latest receipt details: ${failure.message}`, "error"); return; }
      if (!invoiceRes.data || !paymentRes.data) { notify("This payment receipt is no longer available.", "error"); return; }

      const currentInvoice = invoiceRes.data;
      const currentPayment = paymentRes.data;
      if (settingsRes.error) console.warn("Unable to load optional hotel contact details for the receipt:", settingsRes.error);
      const settings = new Map((settingsRes.data || []).map((setting) => [setting.key, String(setting.value || "").trim()]));
      const propertyInfo = [
        settings.get("hotel_name") && settings.get("hotel_name").toLowerCase() !== "lunara hotel & resort"
          ? settings.get("hotel_name")
          : "",
        settings.get("support_email") ? `Contact: ${settings.get("support_email")}` : ""
      ].filter(Boolean).join(" · ");
      if (currentPayment.status !== "completed") {
        notify("This payment is no longer completed. Refresh the payments list before printing.", "error");
        return;
      }
      const stay = stayRes.data || reservation;
      const transactions = paymentsRes.data || [];
      const completed = transactions.filter((item) => item.status === "completed");
      const paidTotal = completed.reduce((sum, item) => sum + Number(item.amount || 0), 0);
      const balance = Math.max(0, Number(currentInvoice.total) - paidTotal);
      const serviceNames = new Map((servicesRes.data || []).map((service) => [service.id, service.name]));
      const charges = (usageRes.data || []).map((usage) => ({
        label: `${serviceNames.get(usage.service_id) || "Service"} × ${usage.quantity}`,
        amount: Number(usage.unit_price) * Number(usage.quantity)
      }));
      const additionalCharges = charges.reduce((sum, charge) => sum + charge.amount, 0);
      const roomSubtotal = Math.max(0, Number(currentInvoice.subtotal || 0) - additionalCharges);
      const chargeRows = stay && nightsOf(stay) > 0
        ? [[`Room · ${nightsOf(stay)} night(s) @ ${currency(stay.nightly_rate || 0)}`, currency(roomSubtotal)], ...charges.map((charge) => [charge.label, currency(charge.amount)])]
        : charges.map((charge) => [charge.label, currency(charge.amount)]);
      const methods = [...new Set(completed.map((item) => humanize(item.method)).filter(Boolean))];
      const invoiceStatus = humanize(currentInvoice.status);

      printDocument({
        heading: "Payment receipt",
        layout: "receipt",
        reference: `Invoice ${currentInvoice.invoice_number || `#${currentInvoice.id}`}`,
        propertyInfo,
        sections: [
          {
            title: "Guest information",
            rows: [
              ["Guest", stay ? guestName(stay) : "Guest"],
              ["Contact", stay ? contactOf(stay) : "—"],
              ["Room", stay ? roomLabel(stay) : "—"],
              ["Stay", stay ? `${scheduleOf(stay)} · ${nightsOf(stay)} night(s)` : `Reservation ${currentInvoice.reservation_id}`],
              ...(stay ? [["Guests", guestCountOf(stay)]] : [])
            ]
          },
          {
            title: "Transaction details",
            rows: [
              ["Payment received", currency(currentPayment.amount)],
              ["Received", currentPayment.paid_at ? formatManilaDateTime(currentPayment.paid_at) : "—"],
              ["Transaction reference", currentPayment.transaction_reference || currentPayment.reference_number || currentPayment.reference || "—"],
              ["Invoice status", invoiceStatus],
              ...(currentInvoice.issued_at ? [["Invoice date", formatManilaDate(currentInvoice.issued_at)]] : [])
            ]
          },
          {
            title: "Payment summary",
            rows: [
              ["Room subtotal", currency(roomSubtotal)],
              ["Additional charges", currency(additionalCharges)],
              ["Subtotal", currency(currentInvoice.subtotal ?? currentInvoice.total)],
              ...(currentInvoice.discount_amount != null ? [["Discount", currency(currentInvoice.discount_amount)]] : []),
              ...(Number(currentInvoice.tax_amount) > 0 ? [["Tax", currency(currentInvoice.tax_amount)]] : []),
              ["Total amount", currency(currentInvoice.total), true],
              ["Payment method", methods.join(", ") || "No payment recorded"],
              ["Payment status", String(currentInvoice.status || "").toLowerCase() === "void"
                ? "Void"
                : balance <= 0.005
                  ? "Paid"
                  : paidTotal > 0
                    ? "Partially paid"
                    : invoiceStatus],
              ["Total paid", currency(paidTotal)],
              ["Balance due", currency(balance), true]
            ]
          },
          {
            title: "Charges",
            rows: chargeRows.length ? chargeRows : [["Charge details", "Not available"]]
          },
          {
            title: "Payment transactions",
            table: {
              headers: ["Date", "Reference", "Method", "Amount", "Status"],
              rows: transactions.length ? transactions.map((item) => [
                item.paid_at ? formatManilaDate(item.paid_at) : "—",
                item.transaction_reference || item.reference_number || item.reference || "—",
                humanize(item.method),
                currency(item.amount),
                humanize(item.status)
              ]) : [["No payment yet", "—", "—", "—", "—"]]
            }
          }
        ],
        footer: balance <= 0.005 ? "PAID IN FULL. Thank you for staying with LUNARA." : "Thank you for staying with LUNARA."
      });
    } catch (error) {
      notify(`Unable to print the receipt: ${error.message}`, "error");
    }
  }

  /* ---------- dashboard overview ---------- */
  async function overview() {
    const today = todayLocal();
    const { content, panel } = setContentTitle(
      "Front desk",
      `${formatDate(today)}`
    );
    const [rooms, reservations, lookup] = await Promise.all([
      loadRowsByRole("rooms", "id,room_number,floor,status,cleaning_status,room_types(name)", "room_number"),
      loadRowsByRole("reservations", RES_SELECT, "check_in"),
      loadFinance()
    ]);

    const inHouse = reservations.filter((r) => r.status === "checked_in");
    const occupiedRoomIds = new Set(inHouse.map((r) => r.room_id));
    const arrivals = reservations
      .filter((r) => r.check_in === today && ["reserved", "checked_in"].includes(r.status))
      .sort((a, b) => hm(a.check_in_time).localeCompare(hm(b.check_in_time)));
    const departures = reservations
      .filter((r) => r.check_out === today && ["checked_in", "checked_out"].includes(r.status))
      .sort((a, b) => hm(a.check_out_time).localeCompare(hm(b.check_out_time)));
    const arrivingRoomIds = new Set(arrivals.filter((r) => r.status === "reserved").map((r) => r.room_id));

    const roomState = (room) => {
      if (["inactive", "out_of_service"].includes(room.status)) return "Out of service";
      if (room.status === "maintenance") return "Under maintenance";
      if (room.status === "occupied" || occupiedRoomIds.has(room.id)) return "Occupied";
      if (room.cleaning_status === "dirty") return "Dirty · waiting for housekeeping";
      if (room.cleaning_status === "cleaning" || room.status === "cleaning") return "Dirty · being cleaned";
      if (arrivingRoomIds.has(room.id) && ["clean", "inspected"].includes(room.cleaning_status)) return "Vacant · arriving today";
      if (room.status === "available" && room.cleaning_status === "clean") return "Vacant · clean";
      if (room.status === "available" && room.cleaning_status === "inspected") return "Vacant · inspected";
      if (room.cleaning_status === "clean") return "Reserved · clean";
      if (room.cleaning_status === "inspected") return "Reserved · inspected";
      if (room.status === "available") return "Vacant · clean";
      return humanize(room.status);
    };
    const states = rooms.map((room) => ({ room, state: roomState(room) }));
    const count = (prefix) => states.filter((item) => item.state.startsWith(prefix)).length;
    const dueToday = departures.filter((r) => r.status === "checked_in" && lookup.of(r).balance > 0).length;

    const stats = document.createElement("div");
    stats.className = "stat-grid";
    addOverviewStat(stats, "Arrivals today", arrivals.length, `${arrivals.filter((r) => r.status === "checked_in").length} checked in`);
    addOverviewStat(stats, "Departures today", departures.length, `${departures.filter((r) => r.status === "checked_out").length} checked out`);
    addOverviewStat(stats, "Occupied rooms", count("Occupied"), `${inHouse.length} reservation(s) in house`);
    addOverviewStat(stats, "Vacant rooms", count("Vacant"), "Ready or arriving today");
    addOverviewStat(stats, "Dirty rooms", count("Dirty"), "Waiting for housekeeping");
    addOverviewStat(stats, "Departures with a balance", dueToday, "Collect payment before check-out");
    panel.appendChild(stats);
    content.appendChild(panel);

    renderArrivalCheck(content, reservations);
            /*sa baba ng arrival sa dashboard ng front desk */
    const arrivalPanel = addPanel(content, "Today's arrivals");
    makeTable(
      arrivalPanel,
      ["Guest", "Contact", "Room", "Arrival", "Guests", "Special requests", "Payment", "Status"],
      arrivals,
      (r, row) => {
        cell(row, guestName(r));
        cell(row, contactOf(r));
        cell(row, roomLabel(r));
        cell(row, hm(r.check_in_time));
        cell(row, guestCountOf(r));
        cell(row, visibleSpecialRequests(r.special_requests));
        cell(row, lookup.of(r).text);
        cell(row, humanize(r.status));
      }
    );

    const departurePanel = addPanel(content, "Today's departures");
    makeTable(
      departurePanel,
      ["Guest", "Contact", "Room", "Departure", "Special requests", "Payment", "Status"],
      departures,
      (r, row) => {
        cell(row, guestName(r));
        cell(row, contactOf(r));
        cell(row, roomLabel(r));
        cell(row, hm(r.check_out_time));
        cell(row, visibleSpecialRequests(r.special_requests));
        cell(row, lookup.of(r).text);
        cell(row, humanize(r.status));
      }
    );

    const boardPanel = addPanel(content, "Room status");
    makeTable(boardPanel, ["Room", "Type", "Floor", "Status"], states, (item, row) => {
      cell(row, item.room.room_number);
      cell(row, item.room.room_types?.name);
      cell(row, item.room.floor);
      cell(row, item.state);
    });
  }

  /* ---------- confirmed guests who are 2 hours past their check-in time ---------- */
  function renderArrivalCheck(content, reservations) {
    const limit = Date.now() - 2 * 3600000;
    const expectedAt = (r) => new Date(`${r.check_in}T${r.check_in_time ? String(r.check_in_time).slice(0, 5) : "14:00"}:00+08:00`);
    const late = reservations
      .filter((r) => ["pending", "reserved"].includes(r.status) && expectedAt(r).getTime() <= limit)
      .sort((a, b) => expectedAt(a) - expectedAt(b));
    const panel = addPanel(
      content,
      "Needs arrival check",
    );
    const markRoomUrgent = async (r) => {
      const roomId = r.room_id;
      if (!roomId) throw new Error("This reservation has no assigned room.");
      const { data, error } = await sb.rpc("mark_arrival_room_urgent", {
        p_room_id: Number(roomId),
        p_reservation_id: r.id,
        p_guest_name: guestName(r)
      });
      if (error) throw new Error(error.message);
      notify(`Room ${r.rooms?.room_number || roomId} marked urgent for housekeeping. Task ${data}.`, "success");
    };

    const change = async (r, status, done) => {
      const { error } = await sb.rpc("transition_reservation", { p_reservation_id: r.id, p_status: status });
      if (error) {
        notify(error.message, "error");
        return;
      }
      notify(done);
      await renderModule("Dashboard");
    };
    makeTable(panel, ["Guest", "Contact", "Room", "Expected", "Actions"], late, (r, row) => {
      cell(row, guestName(r));
      cell(row, contactOf(r));
      cell(row, roomLabel(r));
      cell(row, `${formatDate(r.check_in)} ${r.check_in_time ? hm(r.check_in_time) : "14:00"}`);
      const td = document.createElement("td");
      const roomReady = isRoomReadyForCheckIn(r.rooms);
      const checkIn = smallButton(roomReady ? "Check in" : "URGENT · Room not ready", true, async (button) => {
        if (!roomReady) {
          button.disabled = true;
          try {
            await markRoomUrgent(r);
          } catch (error) {
            notify(`Unable to mark room urgent: ${error.message}`, "error");
          } finally {
            button.disabled = false;
          }
          return;
        }
        button.disabled = true;
        await change(r, "checked_in", "Guest checked in.");
      });
      if (!roomReady) {
        checkIn.textContent = "URGENT · Room not ready";
        checkIn.className = "button button-danger button-small";
        checkIn.title = "Mark housekeeping cleaning as urgent for this arrival.";
        checkIn.onclick = null;
      }
      td.appendChild(checkIn);
      const noShow = smallButton("Mark no-show", false, (button) => {
        if (!window.confirm(`Mark ${guestName(r)} as no-show? The room will be released.`)) return;
        button.disabled = true;
        change(r, "no_show", "Marked as no-show. The room is free again.");
      });
      noShow.classList.add("button-no-show");
      td.appendChild(noShow);
      row.appendChild(td);
    });
  }

  /* ---------- check-in and check-out ---------- */
  async function renderStay(mode, content) {
    const isCheckIn = mode === "checkin";
    const today = todayLocal();
    const [reservations, lookup] = await Promise.all([
      loadRowsByRole("reservations", RES_SELECT, "check_in"),
      loadFinance()
    ]);

    const panel = addPanel(
      content,
      isCheckIn ? "Arrivals waiting to check in" : "Guests currently in house",
      isCheckIn
    );
    const search = makeInput("Search guest, phone or room", "fdStaySearch", "search", false);
    const toolbar = document.createElement("div");
    toolbar.className = "toolbar";
    toolbar.appendChild(search.wrapper);
    panel.appendChild(toolbar);
    const box = document.createElement("div");
    box.className = "reservation-layout-table";
    panel.appendChild(box);

    const rows = isCheckIn
      ? reservations.filter((r) => r.status === "reserved" && r.check_in <= today).sort((a, b) => a.check_in.localeCompare(b.check_in))
      : reservations.filter((r) => r.status === "checked_in").sort((a, b) => a.check_out.localeCompare(b.check_out));

    const actionCell = (r) => {
      const td = document.createElement("td");
      const state = lookup.of(r);
      const roomReady = isRoomReadyForCheckIn(r.rooms);
      const stayAction = smallButton(isCheckIn ? "Authorize check-in" : "Authorize check-out", true, async (button) => {
          if (isCheckIn && !roomReady) {
            notify("Housekeeping must mark this room clean before check-in.", "error");
            return;
          }
          if (!isCheckIn && (!state.invoiced || state.balance > 0)) {
              const proceed = await confirmAction({
              title: state.invoiced ? "Balance still due" : "No invoice issued yet",
              message: `${guestName(r)} · Room ${r.rooms?.room_number || "—"}\n${state.invoiced ? `${currency(state.balance)} is still due.` : "No invoice has been issued for this stay."}\nCheck out anyway?`,
              confirmText: "Check out anyway"
            });
            if (!proceed) return;
          }
          button.disabled = true;
          const { error } = await sb.rpc("transition_reservation", {
            p_reservation_id: r.id,
            p_status: isCheckIn ? "checked_in" : "checked_out"
          });
          if (error) {
            notify(error.message, "error");
            button.disabled = false;
            return;
          }
          notify(isCheckIn ? "Guest checked in." : "Guest checked out.");
          await renderModule(isCheckIn ? "Check-in" : "Check-out");
        });
      if (isCheckIn && !roomReady) {
        stayAction.disabled = true;
        stayAction.textContent = "Room not ready";
        stayAction.title = "Housekeeping must mark the room clean before check-in.";
      }
      const actions = document.createElement("div");
      actions.className = "reservation-stay-actions";
      actions.appendChild(stayAction);
      addActionMenu(actions, [{ label: "Print confirmation", onClick: () => printConfirmation(r) }]);
      td.appendChild(actions);
      return td;
    };

    const draw = () => {
      const query = search.input.value.trim().toLowerCase();
      box.replaceChildren();
      const shown = rows.filter((r) => matches(query, [guestName(r), r.guests?.phone, r.guests?.email, r.rooms?.room_number]));
      makeTable(
        box,
        ["Reference", "Guest", "Room", "Stay schedule", "Guests", "Status", "Payment", "Actions"],
        shown,
        (r, row) => {
          cell(row, String(r.id).slice(0, 8).toUpperCase());
          cellGuestContact(row, guestName(r), r.guests?.phone, r.guests?.email);
          cellRoomDetails(row, r.rooms?.room_number, r.rooms?.room_types?.name);
          cellStaySchedule(row, r.check_in, r.check_in_time, r.check_out, r.check_out_time);
          cellGuestCount(row, r.adults, r.children);
          cellStatusBadge(row, r.status);
          const paymentCell = cell(row, lookup.of(r).text);
          paymentCell.style.textAlign = "left";
          paymentCell.style.whiteSpace = "nowrap";
          row.appendChild(actionCell(r));
        }
      );
    };
    search.input.addEventListener("input", draw);
    draw();

    if (isCheckIn) {
      const doneToday = reservations.filter((r) => r.status === "checked_in" && r.check_in === today);
      const donePanel = addPanel(content, "Checked in today");
      makeTable(donePanel, ["Guest", "Room", "Checked in", "Departure", "Payment"], doneToday, (r, row) => {
        cell(row, guestName(r));
        cell(row, roomLabel(r));
        cell(row, r.checked_in_at ? formatManilaTime(r.checked_in_at, { timeStyle: "short" }) : "—");
        cell(row, `${formatDate(r.check_out)} ${hm(r.check_out_time)}`);
        cell(row, lookup.of(r).text);
      });
    }
  }

  /* ---------- reservation register ---------- */
  async function renderReservationList(content) {
    const [reservations, lookup] = await Promise.all([
      loadRowsByRole("reservations", RES_SELECT, "check_in"),
      loadFinance()
    ]);
    const panel = addPanel(
      content,
      "Reservation register",
    );
    const status = makeSelect(
      "Status",
      "fdResStatus",
      [
        ["all", "All statuses"],
        ["pending", "Pending approval"],
        ["reserved", "Confirmed"],
        ["checked_in", "Checked in"],
        ["checked_out", "Checked out"],
        ["cancelled", "Cancelled"],
        ["no_show", "No show"]
      ],
      false
    );
    const from = makeInput("Check-in from", "fdResFrom", "date", false);
    const to = makeInput("Check-in to", "fdResTo", "date", false);
    const search = makeInput("Search guest, phone or room", "fdResSearch", "search", false);
    const toolbar = document.createElement("div");
    toolbar.className = "toolbar";
    toolbar.append(status.wrapper, from.wrapper, to.wrapper, search.wrapper);
    panel.appendChild(toolbar);
    const box = document.createElement("div");
    box.className = "reservation-layout-table";
    panel.appendChild(box);

    const draw = () => {
      const query = search.input.value.trim().toLowerCase();
      box.replaceChildren();
      const shown = reservations.filter(
        (r) =>
          (status.input.value === "all" || r.status === status.input.value) &&
          (!from.input.value || r.check_in >= from.input.value) &&
          (!to.input.value || r.check_in <= to.input.value) &&
          matches(query, [guestName(r), r.guests?.phone, r.guests?.email, r.rooms?.room_number])
      );
      makeTable(
        box,
        ["Reference", "Guest", "Room", "Stay schedule", "Guests", "Status", "Payment", "Actions"],
        shown,
        (r, row) => {
          cell(row, String(r.id).slice(0, 8).toUpperCase());
          cellGuestContact(row, guestName(r), r.guests?.phone, r.guests?.email);
          cellRoomDetails(row, r.rooms?.room_number, r.rooms?.room_types?.name);
          cellStaySchedule(row, r.check_in, r.check_in_time, r.check_out, r.check_out_time);
          cellGuestCount(row, r.adults, r.children);
          cellStatusBadge(row, r.status);
          const paymentCell = cell(row, lookup.of(r).text);
          paymentCell.style.textAlign = "left";
          paymentCell.style.whiteSpace = "nowrap";
          const td = document.createElement("td");
          const actions = document.createElement("div");
          actions.className = "reservation-layout-actions";
          actions.appendChild(smallButton("View", false, () => openReservationRequests(r)));
          addActionMenu(actions, [{ label: "Print confirmation", onClick: () => printConfirmation(r) }]);
          td.appendChild(actions);
          row.appendChild(td);
        }
      );
    };
    [status.input, from.input, to.input].forEach((input) => input.addEventListener("change", draw));
    search.input.addEventListener("input", draw);
    draw();
  }

  /* ---------- payments ---------- */
  async function renderPayments(content) {
    const [invoices, payments, reservations] = await Promise.all([
      loadRowsByRole("invoices", "id,invoice_number,reservation_id,total,status,issued_at", "issued_at"),
      loadRowsByRole("payments", "id,invoice_id,amount,method,status,paid_at", "paid_at"),
      loadRowsByRole("reservations", "id,check_in,check_out,status,nightly_rate,guests(full_name),rooms(room_number)", "check_in")
    ]);
    const reservationById = new Map(reservations.map((r) => [r.id, r]));
    const invoiceById = new Map(invoices.map((invoice) => [invoice.id, invoice]));
    const invoicedReservations = new Set(invoices.map((invoice) => invoice.reservation_id));
    const paidByInvoice = new Map();
    payments
      .filter((payment) => payment.status === "completed")
      .forEach((payment) => {
        paidByInvoice.set(payment.invoice_id, (paidByInvoice.get(payment.invoice_id) || 0) + Number(payment.amount));
      });
    const balanceOf = (invoice) => Math.max(0, Number(invoice.total) - (paidByInvoice.get(invoice.id) || 0));
    const describe = (invoice) => {
      const r = reservationById.get(invoice.reservation_id);
      return `${invoice.invoice_number || `#${invoice.id}`} · ${r ? guestName(r) : "Guest"} · Room ${r?.rooms?.room_number || "—"}`;
    };

    // 1. Record a payment
    const recordPanel = addPanel(
      content,
      "Record a payment",
    );
    const outstanding = invoices.filter((invoice) => ["unpaid", "partial", "partially_paid"].includes(invoice.status) && balanceOf(invoice) > 0);
    if (!outstanding.length) {
      const note = document.createElement("p");
      note.className = "muted-note";
      note.textContent = "No invoices are waiting for payment.";
      recordPanel.appendChild(note);
    } else {
      const invoiceField = makeSelect(
        "Invoice",
        "fdPayInvoice",
        outstanding.map((invoice) => [invoice.id, describe(invoice)])
      );
      const amountField = makeInput("Amount received", "fdPayAmount", "number");
      amountField.input.min = "0.01";
      amountField.input.step = "0.01";
      const methodField = makeSelect("Method", "fdPayMethod", [
        ["cash", "Cash"],
        ["card", "Card"],
        ["online", "Online"]
      ]);
      const syncAmount = () => {
        const invoice = invoiceById.get(Number(invoiceField.input.value));
        if (!invoice) return;
        const balance = balanceOf(invoice).toFixed(2);
        amountField.input.value = balance;
        amountField.input.max = balance;
      };
      invoiceField.input.addEventListener("change", syncAmount);
      syncAmount();
      let submittingPayment = false;
      makeForm(recordPanel, [invoiceField, amountField, methodField], "Record payment", async () => {
        if (submittingPayment) return;
        const chosen = invoiceById.get(Number(invoiceField.input.value));
        if (!chosen) {
          notify("Select an invoice before recording payment.", "error");
          return;
        }

        const amount = Number(amountField.input.value);
        const balance = balanceOf(chosen);
        if (!Number.isFinite(amount) || amount <= 0) {
          notify("Enter a valid payment amount.", "error");
          return;
        }
        if (amount > balance) {
          notify(`Payment cannot exceed the remaining balance of ${currency(balance)}.`, "error");
          return;
        }

        const reservation = reservationById.get(chosen.reservation_id);
        const remainingBalance = Math.max(0, balance - amount);
        const proceed = await confirmAction({
          title: "Confirm payment",
          message: `Guest: ${reservation ? guestName(reservation) : "Guest"}\nInvoice: ${chosen.invoice_number || `#${chosen.id}`}\nInvoice total: ${currency(chosen.total)}\nAmount: ${currency(amount)}\nMethod: ${humanize(methodField.input.value)}\nRemaining balance: ${currency(remainingBalance)}`,
          confirmText: "Confirm payment"
        });

        if (!proceed) return;
        submittingPayment = true;
        const { data: paymentId, error } = await sb.rpc("record_payment", {
          p_invoice_id: chosen.id,
          p_amount: amount,
          p_method: methodField.input.value
        });
        submittingPayment = false;
        if (error) {
          notify(error.message, "error");
          return;
        }

        notify("Payment recorded successfully. Print the receipt from Recent payments.");
        await refreshKeepingPlace("Payment");
      });
    }

    // 1b. Post a guest service (minibar, laundry...) to a stay
    const services = (await loadRowsByRole("services", "id,name,unit_price,active", "name")).filter((item) => item.active !== false);
    const servicePanel = addPanel(
      content,
      "Post a guest service",
    );
    const stays = reservations
      .filter((r) => ["reserved", "checked_in"].includes(r.status))
      .sort((a, b) => (a.status === "checked_in" ? 0 : 1) - (b.status === "checked_in" ? 0 : 1));
    if (!stays.length || !services.length) {
      const note = document.createElement("p");
      note.className = "muted-note";
      note.textContent = !stays.length ? "There are no confirmed or in-house stays to charge." : "No services have been set up yet. Ask the manager to add them.";
      servicePanel.appendChild(note);
    } else {
      const stayField = makeSelect(
        "Reservation",
        "fdServiceStay",
        stays.map((r) => [r.id, `${guestName(r)} · Room ${r.rooms?.room_number || "—"} · ${formatDate(r.check_in)}${r.status === "checked_in" ? " · In house" : ""}`])
      );
      const serviceField = makeSelect("Service", "fdServiceItem", services.map((item) => [item.id, `${item.name} · ${currency(item.unit_price)}`]));
      const quantityField = makeInput("Quantity", "fdServiceQty", "number");
      quantityField.input.min = "1";
      quantityField.input.max = "1000";
      quantityField.input.step = "1";
      quantityField.input.value = "1";
      makeForm(servicePanel, [stayField, serviceField, quantityField], "Add service charge", async () => {
        const stayChosen = stays.find((r) => String(r.id) === String(stayField.input.value));
        const serviceChosen = services.find((item) => String(item.id) === String(serviceField.input.value));
        const qty = Number(quantityField.input.value);
        const proceed = await confirmAction({
          title: "Post this service charge?",
          message: `${serviceChosen?.name || "Service"} × ${qty} = ${currency(Number(serviceChosen?.unit_price || 0) * qty)}\nFor ${stayChosen ? guestName(stayChosen) : "the guest"} · Room ${stayChosen?.rooms?.room_number || "—"}`,
          confirmText: "Add charge"
        });
        if (!proceed) return;
        const { error } = await sb.rpc("record_service_usage", {
          p_reservation_id: stayField.input.value,
          p_service_id: serviceField.input.value,
          p_quantity: Number(quantityField.input.value)
        });
        if (error) {
          notify(error.message, "error");
          return;
        }
        notify("Service charge added.");
        await refreshKeepingPlace("Payment");
      });
    }


    const chargePanel = addPanel(content, "Service charges posted");
    const chargeRows = (await loadRowsByRole("service_usage", "id,reservation_id,service_id,quantity,unit_price,used_at,invoice_id", "used_at"))
      .sort((a, b) => new Date(b.used_at) - new Date(a.used_at));
    makeTable(chargePanel, ["Guest", "Room", "Service", "Qty", "Price", "Total", "Posted", "Billed", ""], chargeRows, (c, row) => {
      const stay = reservations.find((x) => x.id === c.reservation_id);
      const svc = services.find((x) => x.id === c.service_id);
      cell(row, stay?.guests?.full_name || "Guest");
      cell(row, stay?.rooms?.room_number || "—");
      cell(row, svc?.name || "Service");
      cell(row, c.quantity);
      cell(row, currency(c.unit_price));
      cell(row, currency(Number(c.unit_price) * Number(c.quantity)));
      cell(row, formatDate(c.used_at));
      cell(row, c.invoice_id ? "Invoiced" : "Not yet");
      const td = cell(row, "");
      if (["manager", "admin"].includes(activeRole) && !c.invoice_id) {
        const btn = document.createElement("button");
        btn.type = "button";
        btn.className = "btn btn-small";
        btn.textContent = "Remove";
        btn.addEventListener("click", async () => {
          if (!window.confirm("Remove this service charge?")) return;
          const { error } = await sb.rpc("delete_service_usage", { p_id: c.id });
          if (error) { notify(error.message, "error"); return; }
          notify("Service charge removed.");
          await refreshKeepingPlace("Payment");
        });
        td.appendChild(btn);
      }
    });
    // Invoice extras: services posted after the room invoice was issued
    const extrasTotals = new Map();
    chargeRows.filter((c) => !c.invoice_id).forEach((c) => {
      extrasTotals.set(c.reservation_id, (extrasTotals.get(c.reservation_id) || 0) + Number(c.unit_price) * Number(c.quantity));
    });
    const extraStays = reservations.filter((r) => extrasTotals.has(r.id) && invoices.some((inv) => inv.reservation_id === r.id));
    const extrasTemplate = document.getElementById("invoice-extras-template");
    let extrasPanel;
    let extrasState;
    let extrasForm;
    if (extrasTemplate) {
      extrasPanel = extrasTemplate.content.firstElementChild.cloneNode(true);
      extrasState = extrasPanel.querySelector("[data-extra-state]");
      extrasForm = extrasPanel.querySelector("[data-extra-form]");
      content.appendChild(extrasPanel);
    } else {
      extrasPanel = addPanel(content, "Invoice extras", "Services posted after the room invoice was issued. A second invoice containing only those services.");
    }
    if (!extraStays.length) {
      if (extrasState) {
        extrasState.textContent = "No unbilled extras. Every posted service is already on an invoice.";
        extrasForm.remove();
      } else {
        const note = document.createElement("p");
        note.className = "muted-note";
        note.textContent = "No unbilled extras. Every posted service is already on an invoice.";
        extrasPanel.appendChild(note);
      }
    } else {
      const extrasStay = makeSelect("Reservation", "extrasStay", extraStays.map((r) => [r.id, `${r.guests?.full_name || "Guest"} · Room ${r.rooms?.room_number || "—"} · ${currency(extrasTotals.get(r.id))} unbilled`]));
      if (extrasForm) {
        extrasState.textContent = "";
        const actions = extrasForm.querySelector(".form-actions");
        extrasForm.insertBefore(extrasStay.wrapper, actions);
        const submitButton = extrasForm.querySelector("button[type='submit']");
        extrasForm.addEventListener("submit", async (event) => {
          event.preventDefault();
          const extraChosen = extraStays.find((r) => String(r.id) === String(extrasStay.input.value));
          const proceed = await confirmAction({
            title: "Create an extras invoice?",
            message: `${extraChosen ? guestName(extraChosen) : "Guest"} · Room ${extraChosen?.rooms?.room_number || "—"}\nUnbilled services: ${currency(extrasTotals.get(extrasStay.input.value) || 0)}`,
            confirmText: "Create invoice"
          });
          if (!proceed) return;
          submitButton.disabled = true;
          try {
            const { error } = await sb.rpc("create_extras_invoice", { p_reservation_id: extrasStay.input.value });
            if (error) { notify(error.message, "error"); return; }
            notify("Extras invoice created. Record the payment next.");
            await refreshKeepingPlace("Payment");
          } finally {
            submitButton.disabled = false;
          }
        });
      } else {
        makeForm(extrasPanel, [extrasStay], "Create extras invoice", async () => {
        const extraChosen = extraStays.find((r) => String(r.id) === String(extrasStay.input.value));
        const proceed = await confirmAction({
          title: "Create an extras invoice?",
          message: `${extraChosen ? guestName(extraChosen) : "Guest"} · Room ${extraChosen?.rooms?.room_number || "—"}\nUnbilled services: ${currency(extrasTotals.get(extrasStay.input.value) || 0)}`,
          confirmText: "Create invoice"
        });
        if (!proceed) return;
          const { error } = await sb.rpc("create_extras_invoice", { p_reservation_id: extrasStay.input.value });
          if (error) { notify(error.message, "error"); return; }
          notify("Extras invoice created. Record the payment next.");
          await refreshKeepingPlace("Payment");
        });
      }
    }

    // 2. Issue an invoice
    const invoicePanel = addPanel(
      content,
      "Issue an invoice",

    );
    const candidates = reservations.filter(
      (r) => ["reserved", "checked_in", "checked_out"].includes(r.status) && !invoicedReservations.has(r.id)
    );
    if (!candidates.length) {
      const note = document.createElement("p");
      note.className = "muted-note";
      note.textContent = "Every active reservation already has an invoice.";
      invoicePanel.appendChild(note);
    } else {
      const reservationField = makeSelect(
        "Reservation",
        "fdInvoiceReservation",
        candidates.map((r) => [r.id, `${guestName(r)} · Room ${r.rooms?.room_number || "—"} · ${formatDate(r.check_in)}`])
      );
      makeForm(invoicePanel, [reservationField], "Issue invoice", async () => {
        const stayChosen = candidates.find((r) => String(r.id) === String(reservationField.input.value));
        const proceed = await confirmAction({
          title: "Issue this invoice?",
          message: `${stayChosen ? guestName(stayChosen) : "Guest"} · Room ${stayChosen?.rooms?.room_number || "—"}\nThe total is calculated from the booked rate and posted services.`,
          confirmText: "Issue invoice"
        });
        if (!proceed) return;
        const { error } = await sb.rpc("create_invoice", { p_reservation_id: reservationField.input.value });
        if (error) {
          notify(error.message, "error");
          return;
        }
        notify("Invoice issued.");
        await refreshKeepingPlace("Payment");
      });
    }

    // 3. Recent payments and receipts
    const listPanel = addPanel(content, "Recent payments");
    makeTable(
      listPanel,
      ["Invoice", "Guest", "Amount", "Method", "Status", "Received", "Receipt"],
      payments.slice(0, 50),
      (payment, row) => {
        const invoice = invoiceById.get(payment.invoice_id);
        const reservation = invoice ? reservationById.get(invoice.reservation_id) : null;
        cell(row, invoice?.invoice_number || `#${payment.invoice_id}`);
        cell(row, reservation ? guestName(reservation) : "—");
        cell(row, currency(payment.amount));
        cell(row, humanize(payment.method));
        cell(row, humanize(payment.status));
        cell(row, payment.paid_at ? formatManilaDateTime(payment.paid_at) : "—");
        const td = document.createElement("td");
        if (invoice && payment.status === "completed") {
          td.appendChild(
            smallButton("Print receipt", false, () =>
              printReceipt(payment, invoice, reservation)
            )
          );
        } else {
          td.textContent = "—";
        }
        row.appendChild(td);
      }
    );
  }

  async function renderComplaintManagement(content, complaints, inHouse) {
    const panel = addPanel(content, "Guest complaints");
    const createPanel = addPanel(content, "Record a guest complaint");
    const complaintGuest = makeSelect("Guest / stay", "deskComplaintGuest", inHouse.map((reservation) => [
      reservation.id,
      `${guestName(reservation)} · Room ${reservation.rooms?.room_number || "—"}`
    ]));
    const complaintCategory = makeSelect("Category", "deskComplaintCategory", [
      ["room", "Room or facilities"], ["cleanliness", "Cleanliness"], ["maintenance", "Maintenance"],
      ["staff", "Staff service"], ["billing", "Billing"], ["service", "Other service"], ["other", "Other"]
    ]);
    const complaintDescription = makeInput("Describe the problem", "deskComplaintDescription", "textarea");
    makeForm(createPanel, [complaintGuest, complaintCategory, complaintDescription], "Record complaint", async (form) => {
      const reservation = inHouse.find((item) => String(item.id) === complaintGuest.input.value);
      const profileId = reservation?.guests?.profile_id;
      if (!profileId) {
        notify("This guest has no linked account, so complaint tracking cannot notify them.", "error");
        return;
      }
      const { error } = await sb.from("guest_complaints").insert({
        guest_profile_id: profileId,
        guest_id: String(reservation.guest_id),
        reservation_id: String(reservation.id),
        room_id: reservation.room_id == null ? null : String(reservation.room_id),
        guest_name: guestName(reservation),
        room_number: reservation.rooms?.room_number == null ? null : String(reservation.rooms.room_number),
        category: complaintCategory.input.value,
        description: complaintDescription.input.value.trim()
      });
      if (error) return notify(error.message, "error");
      notify("Complaint recorded.");
      form.reset();
      await renderModule("Guest Requests");
    });
    const statusFilter = makeSelect("Status", "complaintStatusFilter", [
        ["", "All statuses"], ["submitted", "Submitted"], ["in_progress", "In Progress"], ["resolved", "Resolved"]
    ], false);
    const categoryFilter = makeSelect("Category", "complaintCategoryFilter", [
      ["", "All categories"], ["room", "Room or facilities"], ["cleanliness", "Cleanliness"],
      ["maintenance", "Maintenance"], ["staff", "Staff service"], ["billing", "Billing"],
      ["service", "Other service"], ["other", "Other"]
    ], false);
    const filters = document.createElement("div");
    filters.className = "toolbar";
    filters.append(statusFilter.wrapper, categoryFilter.wrapper);
    panel.appendChild(filters);
    const tableHost = document.createElement("div");
    panel.appendChild(tableHost);
    const detail = addPanel(content, "Complaint details", "Select a complaint to respond or forward it.");
    detail.hidden = true;

    const draw = () => {
      tableHost.replaceChildren();
      const rows = complaints.filter((item) =>
        (!statusFilter.input.value || item.status === statusFilter.input.value) &&
        (!categoryFilter.input.value || item.category === categoryFilter.input.value)
      );
      makeTable(tableHost, ["Guest / Room", "Category", "Complaint", "Submitted", "Status", "Forwarded work", "Handled by", "Action"], rows, (item, row) => {
        cell(row, `${item.guest_name || "Guest"}${item.room_number ? ` · Room ${item.room_number}` : ""}`);
        cell(row, humanize(item.category));
        cell(row, item.description);
        cell(row, formatManilaDateTime(item.created_at));
        cell(row, humanize(item.status));
        cell(row, item.forwarded_to ? `${humanize(item.forwarded_to)} · ${forwardedWorkStatus(item)}` : "—");
        cell(row, item.assigned_to === currentUser.id ? currentUserName : item.assigned_to ? "Other staff" : "Unassigned");
        const actionCell = document.createElement("td");
        actionCell.appendChild(smallButton("Open", false, () => openComplaint(item)));
        row.appendChild(actionCell);
      });
    };

    function openComplaint(complaint) {
      detail.replaceChildren();
      const heading = document.createElement("h3");
      heading.textContent = `${complaint.guest_name || "Guest"}${complaint.room_number ? ` · Room ${complaint.room_number}` : ""} · ${humanize(complaint.category)}`;
      const description = document.createElement("p");
      description.textContent = complaint.description;
      detail.append(heading, description);
      if (complaint.forwarded_to) {
        detail.appendChild(node("p", "muted-note", `Forwarded to ${humanize(complaint.forwarded_to)} · ${forwardedWorkStatus(complaint)}.`));
      }

      const status = makeSelect("Status", `complaintStatus-${complaint.id}`, [
        ["submitted", "Submitted"], ["in_progress", "In Progress"], ["resolved", "Resolved"]
      ]);
      status.input.value = complaint.status;
      const reply = makeInput("Reply to guest", `complaintReply-${complaint.id}`, "textarea", false);
      reply.input.value = complaint.staff_reply || "";
      const resolution = makeInput("Resolution note (required to resolve)", `complaintResolution-${complaint.id}`, "textarea", false);
      resolution.input.value = complaint.resolution_note || "";
      const form = document.createElement("form");
      form.className = "form-grid";
      form.append(status.wrapper, reply.wrapper, resolution.wrapper);
      const save = document.createElement("button");
      save.type = "submit";
      save.className = "button button-primary";
      save.textContent = "Save update";
      form.appendChild(save);
      form.addEventListener("submit", async (event) => {
        event.preventDefault();
        const nextStatus = status.input.value;
        if (nextStatus === "resolved" && !resolution.input.value.trim()) {
          notify("Add a resolution note before closing this complaint.", "error");
          resolution.input.focus();
          return;
        }
        save.disabled = true;
        const { data, error } = await sb.from("guest_complaints").update({
          status: nextStatus,
          staff_reply: reply.input.value.trim() || complaint.staff_reply,
          resolution_note: nextStatus === "resolved" ? resolution.input.value.trim() : complaint.resolution_note,
          assigned_to: currentUser.id,
          resolved_at: nextStatus === "resolved" ? new Date().toISOString() : null,
          updated_at: new Date().toISOString()
        }).eq("id", complaint.id).select().maybeSingle();
        save.disabled = false;
        if (error || !data) return notify(error?.message || "The complaint was not updated.", "error");
        Object.assign(complaint, data);
        notify("Complaint updated.");
        draw();
        openComplaint(complaint);
      });
      detail.appendChild(form);

      if (complaint.forwarded_to) {
        detail.appendChild(node("p", "muted-note", `Already forwarded to ${humanize(complaint.forwarded_to)}.`));
        detail.hidden = false;
        detail.scrollIntoView({ behavior: "smooth", block: "start" });
        return;
      }

      const forward = makeSelect("Forward to", "complaintForwardTo", [["", "Do not forward"], ["housekeeping", "Housekeeping"], ["maintenance", "Maintenance"]], false);
      const maintenanceCategory = makeSelect("Maintenance category", "complaintMaintenanceCategory", [
        ["", "Choose a category"],
        ["Air Conditioning", "Air Conditioning"], ["Electrical Problems", "Electrical Problems"],
        ["Plumbing and Water Leakage", "Plumbing and Water Leakage"], ["Furniture Damage", "Furniture Damage"],
        ["Appliance Problems", "Appliance Problems"], ["General Facility Repairs", "General Facility Repairs"]
      ], false);
      const forwardForm = document.createElement("form");
      forwardForm.className = "form-grid";
      forwardForm.append(forward.wrapper, maintenanceCategory.wrapper);
      const forwardButton = document.createElement("button");
      forwardButton.type = "submit";
      forwardButton.className = "button button-outline";
      forwardButton.textContent = "Forward";
      forwardForm.appendChild(forwardButton);
      forwardForm.addEventListener("submit", async (event) => {
        event.preventDefault();
        const target = forward.input.value;
        if (!target) return notify("Choose a team to forward this complaint to.", "error");
        if (target === "maintenance" && !maintenanceCategory.input.value) return notify("Choose a maintenance category.", "error");
        if (!complaint.room_id) return notify("This complaint needs a room before it can be forwarded.", "error");
        forwardButton.disabled = true;
        const { error } = await sb.rpc("forward_guest_complaint", {
          p_complaint_id: complaint.id,
          p_target: target,
          p_maintenance_category: target === "maintenance" ? maintenanceCategory.input.value : null
        });
        forwardButton.disabled = false;
        if (error) return notify(error.message, "error");
        notify(`Complaint forwarded to ${humanize(target)}.`);
        await renderModule("Guest Requests");
      });
      detail.appendChild(forwardForm);
      detail.hidden = false;
      detail.scrollIntoView({ behavior: "smooth", block: "start" });
    }

    statusFilter.input.addEventListener("change", draw);
    categoryFilter.input.addEventListener("change", draw);
    draw();
  }

  async function renderReceptionLostFound(content) {
    const records = await loadRowsByRole(
      "housekeeping_lost_found",
      "id,item_name,description,found_location,date_found,reported_by_name,item_status,claimant_name,claimant_contact,date_returned,updated_at",
      "date_found"
    );
    const panel = addPanel(content, "Lost & Found");
    const search = document.createElement("input");
    search.type = "search";
    search.placeholder = "Search item, description, location, or claimant";
    search.setAttribute("aria-label", "Search lost and found records");
    const status = makeSelect("Status", "lostFoundStatus", [
      ["", "All statuses"], ["unclaimed", "Unclaimed"], ["claimed", "Claimed"], ["returned", "Returned"]
    ], false);
    const toolbar = document.createElement("div");
    toolbar.className = "toolbar";
    const searchWrap = document.createElement("label");
    searchWrap.textContent = "Search records";
    searchWrap.appendChild(search);
    toolbar.append(searchWrap, status.wrapper);
    panel.appendChild(toolbar);
    const tableHost = document.createElement("div");
    panel.appendChild(tableHost);
    const details = addPanel(content, "Update lost-property record", "Claimant details are recorded by reception.");
    details.hidden = true;

    const draw = () => {
      tableHost.replaceChildren();
      const term = search.value.trim().toLowerCase();
      const filtered = records.filter((record) =>
        (!status.input.value || record.item_status === status.input.value) &&
        (!term || [record.item_name, record.description, record.found_location, record.claimant_name, record.claimant_contact]
          .some((value) => String(value || "").toLowerCase().includes(term)))
      );
      makeTable(tableHost, ["Item", "Description", "Found at", "Date found", "Status", "Claimant", "Returned", "Action"], filtered, (record, row) => {
        cell(row, record.item_name);
        cell(row, record.description);
        cell(row, record.found_location);
        cell(row, formatDate(record.date_found));
        cell(row, humanize(record.item_status));
        cell(row, record.claimant_name);
        cell(row, formatDate(record.date_returned));
        const action = document.createElement("td");
        action.appendChild(smallButton("Update", false, () => openRecord(record)));
        row.appendChild(action);
      });
    };

    function openRecord(record) {
      details.replaceChildren();
      const heading = document.createElement("h3");
      heading.textContent = `${record.item_name} · ${record.found_location}`;
      const description = document.createElement("p");
      description.textContent = record.description || "No description provided.";
      details.append(heading, description);
      const itemStatus = makeSelect("Status", `lostItemStatus-${record.id}`, [
        ["unclaimed", "Unclaimed"], ["claimed", "Claimed"], ["returned", "Returned"]
      ]);
      itemStatus.input.value = record.item_status;
      const claimant = makeInput("Claimant name", `lostItemClaimant-${record.id}`, "text", false);
      claimant.input.maxLength = 120;
      claimant.input.value = record.claimant_name || "";
      const contact = makeInput("Claimant contact", `lostItemContact-${record.id}`, "text", false);
      contact.input.maxLength = 160;
      contact.input.value = record.claimant_contact || "";
      const returned = makeInput("Date returned", `lostItemReturned-${record.id}`, "date", false);
      returned.input.value = record.date_returned || "";
      const form = document.createElement("form");
      form.className = "form-grid";
      form.append(itemStatus.wrapper, claimant.wrapper, contact.wrapper, returned.wrapper);
      const save = document.createElement("button");
      save.type = "submit";
      save.className = "button button-primary";
      save.textContent = "Save record";
      form.appendChild(save);
      form.addEventListener("submit", async (event) => {
        event.preventDefault();
        if (itemStatus.input.value !== "unclaimed" && !claimant.input.value.trim()) {
          notify("Enter the claimant name before marking the item claimed or returned.", "error");
          claimant.input.focus();
          return;
        }
        if (itemStatus.input.value === "returned" && !returned.input.value) {
          notify("Enter the return date before marking the item returned.", "error");
          returned.input.focus();
          return;
        }
        if (returned.input.value && returned.input.value < record.date_found) {
          notify("The return date cannot be earlier than the date found.", "error");
          return;
        }
        save.disabled = true;
        const { data, error } = await sb.from("housekeeping_lost_found").update({
          item_status: itemStatus.input.value,
          claimant_name: claimant.input.value.trim() || null,
          claimant_contact: contact.input.value.trim() || null,
          date_returned: itemStatus.input.value === "returned" ? returned.input.value : null,
          updated_at: new Date().toISOString()
        }).eq("id", record.id).select().maybeSingle();
        save.disabled = false;
        if (error || !data) return notify(error?.message || "The lost-property record was not updated.", "error");
        Object.assign(record, data);
        notify("Lost-property record updated.");
        draw();
        openRecord(record);
      });
      details.appendChild(form);
      details.hidden = false;
      details.scrollIntoView({ behavior: "smooth", block: "start" });
    }

    search.addEventListener("input", draw);
    status.input.addEventListener("change", draw);
    draw();
  }

  /* ---------- forward a complaint or request ---------- */
  async function renderGuestRequests(content) {
    const [rooms, reservations, tasks, issues, complaints, serviceRequests, housekeepersResult] = await Promise.all([
      loadRowsByRole("rooms", "id,room_number", "room_number"),
      loadRowsByRole("reservations", "id,guest_id,room_id,check_in,check_out,status,guests(full_name,profile_id),rooms(room_number)", "check_in"),
      loadRowsByRole("housekeeping_tasks", "id,task_type,status,request_type,request_status,notes,scheduled_for,rooms(room_number)", "scheduled_for"),
      loadRowsByRole("maintenance_requests", "id,title,priority,status,created_at,assigned_to,rooms(room_number)", "created_at"),
      loadRowsByRole("guest_complaints", "id,guest_profile_id,guest_id,reservation_id,room_id,guest_name,room_number,category,description,status,staff_reply,resolution_note,assigned_to,forwarded_to,forwarded_work_item_id,is_escalated,created_at,resolved_at", "created_at"),
      loadRowsByRole("guest_service_requests", "id,guest_name,room_number,request_type,description,status,created_at,accepted_at,completed_at,confirmed_at", "created_at"),
      sb.rpc("list_housekeeping_staff")
    ]);
    const inHouse = reservations.filter((r) => r.status === "checked_in");

    const roomNumberOf = (id) => rooms.find((room) => String(room.id) === String(id))?.room_number;
    const forwardedWorkStatus = (complaint) => {
      if (!complaint.forwarded_to) return "—";
      const workItemId = String(complaint.forwarded_work_item_id || "");
      if (!workItemId) return "Forwarded";
      if (complaint.forwarded_to === "housekeeping") {
        const task = tasks.find((item) => String(item.id) === workItemId);
        return task ? humanize(task.status) : "Work item unavailable";
      }
      const request = issues.find((item) => String(item.id) === workItemId);
      if (!request) return "Work item unavailable";
      if (request.status === "resolved" || request.status === "completed") return "Completed";
      if (request.status === "in_progress") return "In Progress";
      return request.assigned_to ? "Assigned" : "Pending";
    };

    // RECEPTIONIST yung dating guest request
    const panel = addPanel(
      content,
      "Create Service Request",
    );
    const dept = makeSelect("Send to", "frDept", [["housekeeping", "Housekeeping"], ["maintenance", "Maintenance"]]);
    const guest = makeSelect(
      "Guest",
      "frGuest",
      [["", "Not linked to a guest"], ...inHouse.map((r) => [r.id, `${guestName(r)} · Room ${r.rooms?.room_number || "—"}`])],
      false
    );
    const room = makeSelect("Room", "frRoom", [["", "No specific room"], ...rooms.map((r) => [r.id, r.room_number])], false);
    const priority = makeSelect(
      "Priority",
      "frPriority",
      [["low", "Low"], ["normal", "Normal"], ["high", "High"], ["urgent", "Urgent"]],
      false
    );
    priority.input.value = "normal";
    const housekeepers = (housekeepersResult.data || []).map((staff) => [staff.id, staff.full_name || staff.email]);
    if (housekeepersResult.error) console.error("Unable to load housekeepers:", housekeepersResult.error);
    const housekeeper = makeSelect(
      "Assign to housekeeper",
      "frHousekeeper",
      [["", "Unassigned"], ...housekeepers],
      false
    );
    const maintenanceCategory = makeSelect("Maintenance category", "frMaintenanceCategory", [
      ["", "Choose a category"],
      ["Air Conditioning", "Air Conditioning"], ["Electrical Problems", "Electrical Problems"],
      ["Plumbing and Water Leakage", "Plumbing and Water Leakage"], ["Furniture Damage", "Furniture Damage"],
      ["Appliance Problems", "Appliance Problems"], ["General Facility Repairs", "General Facility Repairs"]
    ], false);
    const details = makeInput("Details", "frDetails", "textarea");
    const updateDepartmentFields = () => {
      const housekeepingSelected = dept.input.value === "housekeeping";
      housekeeper.wrapper.hidden = !housekeepingSelected;
      maintenanceCategory.wrapper.hidden = housekeepingSelected;
      housekeeper.input.value = "";
      maintenanceCategory.input.value = "";
      details.input.placeholder = housekeepingSelected
        ? "Describe the cleaning or service needed"
        : "Describe the repair needed";
    };
    dept.input.addEventListener("change", updateDepartmentFields);
    updateDepartmentFields();
    const syncGuestRoom = () => {
      const match = inHouse.find((r) => r.id === guest.input.value);
      if (guest.input.value) {
        room.input.value = match?.room_id == null ? "" : String(match.room_id);
        room.input.disabled = true;
        room.input.title = "Room is linked to the selected guest's in-house stay.";
      } else {
        room.input.disabled = false;
        room.input.title = "Choose a room when the request is not linked to an in-house guest.";
      }
    };
    guest.input.addEventListener("change", syncGuestRoom);

    makeForm(panel, [dept, guest, room, maintenanceCategory, housekeeper, priority, details], "Forward request", async (form) => {
      const selectedGuest = inHouse.find((r) => r.id === guest.input.value);
      const roomId = room.input.value ? Number(room.input.value) : null;
      if (dept.input.value === "maintenance" && !maintenanceCategory.input.value) {
        notify("Choose a maintenance category.", "error");
        return;
      }
      const label = "Guest request";
      const text = details.input.value.trim();
      const note = `${label}${selectedGuest ? ` (${guestName(selectedGuest)})` : ""}: ${text}`;
      let result;
      if (dept.input.value === "housekeeping") {
        if (!roomId) {
          notify("Choose the room for a housekeeping task.", "error");
          return;
        }
        const housekeepingPayload = {
          room_id: roomId,
          task_type: "cleaning",
          cleaning_status: "dirty",
          request_type: "guest_service",
          request_status: "sent",
          status: "pending",
          assigned_to: housekeeper.input.value || null,
          notes: note
        };
        result = await sb.from("housekeeping_tasks").insert({
          ...housekeepingPayload,
          priority: priority.input.value || "normal"
        });
        if (result.error && /priority|column/i.test(result.error.message || "")) {
          result = await sb.from("housekeeping_tasks").insert(housekeepingPayload);
        }
      } else {
        result = await sb.from("maintenance_requests").insert({
          title: `${maintenanceCategory.input.value} · ${label}${roomId ? ` · Room ${roomNumberOf(roomId) || roomId}` : ""}`,
          description: note,
          priority: priority.input.value || "normal",
          room_id: roomId,
          reported_by: currentUser.id,
          reported_by_name: currentUserName,
          source: "receptionist"
        });
      }
      if (result.error) {
        notify(result.error.message, "error");
        return;
      }
      notify(dept.input.value === "housekeeping" && housekeeper.input.value
        ? `Forwarded to housekeeping and assigned to the selected housekeeper.`
        : `Forwarded to ${dept.input.value}.`);
      form.reset();
      await renderModule("Guest Requests");
    });

    const taskPanel = addPanel(content, "Open housekeeping tasks");
    makeTable(
      taskPanel,
      ["Room", "Task", "Notes", "Scheduled", "Status"],
      tasks.filter((task) => ["pending", "in_progress"].includes(task.status)).slice(0, 15),
      (task, row) => {
        cell(row, task.rooms?.room_number);
        cell(row, humanize(task.task_type));
        cell(row, task.notes);
        cell(row, task.scheduled_for ? formatManilaDateTime(task.scheduled_for) : "—");
        cell(row, humanize(task.status));
      }
    );
    const completedTaskPanel = addPanel(content, "Completed housekeeping requests");
    makeTable(
      completedTaskPanel,
      ["Room", "Request", "Notes", "Completed", "Status / Action"],
      tasks.filter((task) => task.request_type && task.status === "done").slice(0, 30),
      (task, row) => {
        cell(row, task.rooms?.room_number);
        cell(row, humanize(task.request_type));
        cell(row, task.notes);
        cell(row, task.scheduled_for ? formatManilaDateTime(task.scheduled_for) : "—");
        const action = document.createElement("td");
        if (task.task_type === "cleaning") {
          action.textContent = "Completed";
        } else if (task.request_status === "done") {
          action.appendChild(smallButton("Confirm", true, async (button) => {
            button.disabled = true;
            const { data, error } = await sb.rpc("confirm_housekeeping_guest_request", {
              p_task_id: task.id
            });
            if (error || data !== true) {
              button.disabled = false;
              return notify(error?.message || "The request could not be confirmed.", "error");
            }
            notify("Housekeeping request confirmed.");
            await renderModule("Guest Requests");
          }));
        } else {
          action.textContent = humanize(task.request_status || "done");
        }
        row.appendChild(action);
      }
    );
    const openServices = addPanel(content, "Guest service requests");
    makeTable(openServices, ["Guest", "Room", "Request", "Sent", "Status"], serviceRequests.filter((request) => ["sent", "accepted"].includes(request.status)), (request, row) => {
      cell(row, request.guest_name);
      cell(row, request.room_number);
      cell(row, `${humanize(request.request_type)}${request.description ? ` · ${request.description}` : ""}`);
      cell(row, formatManilaDateTime(request.created_at));
      cell(row, humanize(request.status));
    });
    const completedServices = addPanel(content, "Completed service requests");
    makeTable(completedServices, ["Guest", "Room", "Request", "Completed", "Status"], serviceRequests.filter((request) => ["done", "confirmed"].includes(request.status)), (request, row) => {
      cell(row, request.guest_name);
      cell(row, request.room_number);
      cell(row, `${humanize(request.request_type)}${request.description ? ` · ${request.description}` : ""}`);
      cell(row, request.completed_at ? formatManilaDateTime(request.completed_at) : "—");
      cell(row, humanize(request.status));
    });
    const issuePanel = addPanel(content, "Open maintenance requests");
    makeTable(
      issuePanel,
      ["Room", "Request", "Priority", "Reported", "Status"],
      issues.filter((issue) => ["open", "in_progress"].includes(issue.status)).slice(0, 15),
      (issue, row) => {
        cell(row, issue.rooms?.room_number || "—");
        cell(row, issue.title);
        cell(row, humanize(issue.priority));
        cell(row, formatManilaDate(issue.created_at));
        cell(row, humanize(issue.status));
      }
    );
    const completedIssuePanel = addPanel(content, "Completed maintenance requests");
    makeTable(
      completedIssuePanel,
      ["Room", "Request", "Priority", "Reported", "Status"],
      issues.filter((issue) => ["resolved", "completed", "cancelled"].includes(issue.status)).slice(0, 30),
      (issue, row) => {
        cell(row, issue.rooms?.room_number || "—");
        cell(row, issue.title);
        cell(row, humanize(issue.priority));
        cell(row, formatManilaDate(issue.created_at));
        cell(row, humanize(issue.status));
      }
    );
    await renderComplaintManagement(content, complaints, inHouse);
    await renderReceptionLostFound(content);
  }

  /* ---------- room availability (look only, no booking) ---------- */
  async function renderRoomAvailability(content) {
    const types = await loadRowsByRole("room_types", "id,name,active", "name");
    const panel = addPanel(content, "Room availability");
    const checkIn = makeInput("Check-in", "fdAvailIn", "date");
    checkIn.input.min = todayLocal();
    checkIn.input.value = dateOffset(0);
    const checkOut = makeInput("Check-out", "fdAvailOut", "date");
    checkOut.input.min = dateOffset(1);
    checkOut.input.value = dateOffset(1);
    const type = makeSelect(
      "Room type",
      "fdAvailType",
      [["", "All room types"], ...types.filter((item) => item.active).map((item) => [item.id, item.name])],
      false
    );
    const toolbar = document.createElement("div");
    toolbar.className = "toolbar";
    toolbar.append(checkIn.wrapper, checkOut.wrapper, type.wrapper);
    panel.appendChild(toolbar);
    const results = document.createElement("div");
    panel.appendChild(smallButton("Search availability", true, async (button) => {
      results.replaceChildren();
      if (!checkIn.input.value || !checkOut.input.value || checkOut.input.value <= checkIn.input.value) {
        notify("Choose a check-out date after the check-in date.", "error");
        return;
      }
      button.disabled = true;
      const { data, error } = await sb.rpc("get_available_rooms", {
        p_check_in: checkIn.input.value,
        p_check_out: checkOut.input.value,
        p_room_type_id: type.input.value || null
      });
      button.disabled = false;
      if (error) {
        notify(`Availability search failed: ${error.message}`, "error");
        return;
      }
      const nights = Math.round((new Date(`${checkOut.input.value}T00:00:00`) - new Date(`${checkIn.input.value}T00:00:00`)) / 86400000);
      const heading = document.createElement("p");
      heading.className = "muted-note";
      heading.textContent = `${(data || []).length} room(s) free for ${nights} night(s).`;
      results.appendChild(heading);
      makeTable(results, ["Room", "Type", "Capacity", "Rate / night", "Total for stay"], data || [], (room, row) => {
        cell(row, room.room_number);
        cell(row, room.room_type);
        cell(row, `Up to ${room.capacity} guests`);
        cell(row, currency(room.nightly_rate));
        cell(row, currency(Number(room.nightly_rate) * nights));
      });
    }));
    panel.appendChild(results);
  }

  /* ---------- walk-in booking: find a room first, then ask for the guest's name and phone ---------- */
  async function renderWalkIn(content) {
    const types = await loadRowsByRole("room_types", "id,name,active", "name");
    const state = { room: null, nights: 0, guestId: null, busy: false };

    // 1 · Find a room
    const findPanel = addPanel(
      content,
      "1 · Find a room",
    );
    const checkIn = makeInput("Check-in", "fdWalkIn", "date");
    checkIn.input.min = todayLocal();
    checkIn.input.value = dateOffset(0);
    const checkOut = makeInput("Check-out", "fdWalkOut", "date");
    checkOut.input.min = dateOffset(1);
    checkOut.input.value = dateOffset(1);
    const adults = makeInput("Adults", "fdWalkAdults", "number");
    adults.input.min = "1";
    adults.input.max = "20";
    adults.input.value = "1";
    const children = makeInput("Children", "fdWalkChildren", "number", false);
    children.input.min = "0";
    children.input.max = "20";
    children.input.value = "0";
    const type = makeSelect(
      "Room type",
      "fdWalkType",
      [["", "All room types"], ...types.filter((item) => item.active).map((item) => [item.id, item.name])],
      false
    );
    const toolbar = document.createElement("div");
    toolbar.className = "toolbar";
    toolbar.append(checkIn.wrapper, checkOut.wrapper, adults.wrapper, children.wrapper, type.wrapper);
    findPanel.appendChild(toolbar);
    const roomsBox = document.createElement("div");

    // 2 · Guest details (shown after a room is chosen)
    const guestPanel = addPanel(content, "2 · Guest details", "Only the name and a phone number are needed.");
    guestPanel.hidden = true;
    const summary = document.createElement("p");
    summary.className = "muted-note";
    const lookup = makeInput("Returning guest? Search by name or phone", "fdWalkLookup", "search", false);
    const lookupResults = document.createElement("div");
    const nameField = makeInput("Full name", "fdWalkName");
    nameField.input.maxLength = 120;
    nameField.input.autocomplete = "off";
    const phoneField = makeInput("Phone", "fdWalkPhone", "tel");
    phoneField.input.maxLength = 11;
    phoneField.input.inputMode = "tel";
    phoneField.input.placeholder = "+63";
    phoneField.input.autocomplete = "off";
    const requests = makeInput("Special requests", "fdWalkRequests", "textarea", false);
    const confirm = smallButton("Confirm walk-in booking", true, () => book());
    const fieldRow = document.createElement("div");
    fieldRow.className = "toolbar";
    fieldRow.append(nameField.wrapper, phoneField.wrapper);
    guestPanel.append(summary, lookup.wrapper, lookupResults, fieldRow, requests.wrapper, confirm);
    const doneBox = document.createElement("div");
    content.append(doneBox);
    findPanel.appendChild(roomsBox);

    // A returning guest picked from the search is reused; changing the name or phone makes it a new guest.
    const forgetGuest = () => { state.guestId = null; };
    nameField.input.addEventListener("input", forgetGuest);
    phoneField.input.addEventListener("input", forgetGuest);
    // Philippine mobile numbers only: exactly 11 digits, 09XXXXXXXXX. Letters and extra digits are blocked as they are typed.
    phoneField.input.addEventListener("input", () => {
      phoneField.input.value = phoneField.input.value.replace(/\D/g, "").slice(0, 11);
    });
    let timer = null;
    let run = 0;
    lookup.input.addEventListener("input", () => {
      clearTimeout(timer);
      timer = setTimeout(async () => {
        const mine = ++run;
        const q = lookup.input.value.trim().replace(/[,()*%\\"]/g, " ").replace(/\s+/g, " ").trim();
        lookupResults.replaceChildren();
        if (q.length < 2) return;
        const { data, error } = await sb
          .from("guests")
          .select("id,full_name,email,phone")
          .or(`full_name.ilike.*${q}*,phone.ilike.*${q}*`)
          .order("full_name")
          .limit(6);
        if (mine !== run) return;
        if (error) {
          notify(`Unable to search guests: ${error.message}`, "error");
          return;
        }
        if (!data.length) {
          const none = document.createElement("p");
          none.className = "muted-note";
          none.textContent = "No match. Just type the guest's name and phone below.";
          lookupResults.appendChild(none);
          return;
        }
        data.forEach((guest) => {
          const line = document.createElement("div");
          line.appendChild(
            smallButton(`${guest.full_name} · ${guest.phone || "no phone"}`, false, () => {
              nameField.input.value = guest.full_name || "";
              phoneField.input.value = guest.phone || "";
              state.guestId = guest.id;
              lookup.input.value = "";
              lookupResults.replaceChildren();
              if (!guest.phone) phoneField.input.focus();
            })
          );
          lookupResults.appendChild(line);
        });
      }, 250);
    });

    const validDay = (value) => /^\d{4}-\d{2}-\d{2}$/.test(value) && value <= dateOffset(730);

    const chooseRoom = (room, nights) => {
      state.room = room;
      state.nights = nights;
      summary.textContent =
        `${room.room_type} · Room ${room.room_number} · ${formatDate(checkIn.input.value)} → ${formatDate(checkOut.input.value)} ` +
        `(${nights} night${nights === 1 ? "" : "s"}) · ${currency(room.nightly_rate)} per night · ${currency(Number(room.nightly_rate) * nights)} total`;
      guestPanel.hidden = false;
      doneBox.replaceChildren();
      guestPanel.scrollIntoView({ behavior: "smooth", block: "start" });
      nameField.input.focus();
    };

    const search = smallButton("Search free rooms", true, async (button) => {
      roomsBox.replaceChildren();
      guestPanel.hidden = true;
      state.room = null;
      doneBox.replaceChildren();
      const adultCount = Number(adults.input.value);
      const childCount = Number(children.input.value || 0);
      if (!validDay(checkIn.input.value) || !validDay(checkOut.input.value)) {
        notify("Enter the dates with a four-digit year, within the next two years.", "error");
        return;
      }
      if (checkOut.input.value <= checkIn.input.value || checkIn.input.value < todayLocal()) {
        notify("Choose a check-in from today on and a later check-out date.", "error");
        return;
      }
      if (!Number.isInteger(adultCount) || adultCount < 1 || !Number.isInteger(childCount) || childCount < 0) {
        notify("Enter a valid number of adults and children.", "error");
        return;
      }
      button.disabled = true;
      try {
        const { data, error } = await sb.rpc("get_available_rooms", {
          p_check_in: checkIn.input.value,
          p_check_out: checkOut.input.value,
          p_room_type_id: type.input.value || null
        });
        if (error) throw new Error(error.message);
        // For a guest arriving today, only rooms housekeeping has marked clean are offered.
        const ready = await filterRoomsReadyForArrival(data || [], checkIn.input.value);
        const needed = adultCount + childCount;
        const suitable = ready.filter((room) => Number(room.capacity) >= needed);
        const nights = Math.round(
          (new Date(`${checkOut.input.value}T00:00:00`) - new Date(`${checkIn.input.value}T00:00:00`)) / 86400000
        );
        const note = document.createElement("p");
        note.className = "muted-note";
        if (!suitable.length) {
          note.textContent = ready.length
            ? "Rooms are free, but none has enough capacity for this group. Try a smaller group or another room type."
            : checkIn.input.value === todayLocal()
              ? "No clean rooms are ready for an immediate stay. Try another room type or date."
              : "No rooms are free for those dates. Try another date range.";
          roomsBox.appendChild(note);
          return;
        }
        note.textContent = `${suitable.length} room(s) free for ${nights} night(s) and ${needed} guest(s). Choose one.`;
        roomsBox.appendChild(note);
        const cards = document.createElement("div");
        cards.className = "room-cards";
        suitable.forEach((room) => {
          const card = document.createElement("article");
          card.className = "room-card";
          const heading = document.createElement("h3");
          heading.textContent = `${room.room_type} · ${room.room_number}`;
          const capacity = document.createElement("p");
          capacity.textContent = `Up to ${room.capacity} guests`;
          const rate = document.createElement("p");
          rate.textContent = `${currency(room.nightly_rate)} per night · ${currency(Number(room.nightly_rate) * nights)} for the stay`;
          const choose = document.createElement("button");
          choose.type = "button";
          choose.className = "button button-primary";
          choose.textContent = "Choose this room";
          choose.addEventListener("click", () => chooseRoom(room, nights));
          card.append(heading, capacity, rate, choose);
          cards.appendChild(card);
        });
        roomsBox.appendChild(cards);
      } catch (error) {
        notify(`Availability search failed: ${error.message}`, "error");
      } finally {
        button.disabled = false;
      }
    });
    findPanel.insertBefore(search, roomsBox);

    // Saves the guest (unless they already exist), then books the room.
    async function findOrCreateGuest(fullName, phone) {
      if (state.guestId) return state.guestId;
      const same = (value) => String(value || "").normalize("NFKC").trim().replace(/\s+/g, " ").toLowerCase();
      const { data: found, error: findError } = await sb.from("guests").select("id,full_name").eq("phone", phone).limit(10);
      if (findError) throw new Error(findError.message);
      const match = (found || []).find((guest) => same(guest.full_name) === same(fullName));
      if (match) return match.id;
      const { data: created, error: createError } = await sb
        .from("guests")
        .insert({ full_name: fullName, phone })
        .select("id")
        .single();
      if (createError) throw new Error(createError.message);
      return created.id;
    }

    async function book() {
      if (state.busy || !state.room) return;
      const fullName = nameField.input.value.trim().replace(/\s+/g, " ");
      const phone = phoneField.input.value.trim();
      if (fullName.length < 2) {
        notify("Enter the guest's full name.", "error");
        nameField.input.focus();
        return;
      }
      if (!/^09\d{9}$/.test(phone)) {
        notify("Invalid phone number. Please enter an 11-digit number starting with 09.", "error");
        phoneField.input.focus();
        return;
      }
      state.busy = true;
      confirm.disabled = true;
      try {
        const guestId = await findOrCreateGuest(fullName, phone);
        state.guestId = guestId; // a retry after a failed booking reuses this guest
        const { data: reservationId, error } = await sb.rpc("reserve_room_for_guest", {
          p_guest_id: guestId,
          p_room_id: String(state.room.id),
          p_check_in: checkIn.input.value,
          p_check_out: checkOut.input.value,
          p_adults: Number(adults.input.value),
          p_children: Number(children.input.value || 0),
          p_special_requests: requests.input.value.trim() || null
        });
        if (error) throw new Error(error.message);
        await showDone(reservationId);
      } catch (error) {
        notify(error.message, "error");
        confirm.disabled = false;
      } finally {
        state.busy = false;
      }
    }

    async function showDone(reservationId) {
      notify("Walk-in booking confirmed.");
      guestPanel.hidden = true;
      roomsBox.replaceChildren();
      doneBox.replaceChildren();
      const { data: created } = await sb.from("reservations").select(RES_SELECT).eq("id", reservationId).single();
      const panel = addPanel(doneBox, "Walk-in booking confirmed", `Reference: ${String(reservationId).slice(0, 8).toUpperCase()}`);
      const line = document.createElement("p");
      line.textContent = created
        ? `${guestName(created)} · ${roomLabel(created)} · ${scheduleOf(created)}`
        : `${nameField.input.value.trim()} · ${state.room.room_type} · Room ${state.room.room_number}`;
      panel.appendChild(line);
      if (checkIn.input.value === todayLocal()) {
        const hint = document.createElement("p");
        hint.className = "muted-note";
        hint.textContent = "The guest is arriving today. Open Check-in to authorize the arrival.";
        panel.appendChild(hint);
      }
      if (created) panel.appendChild(smallButton("Print confirmation", false, () => printConfirmation(created)));
      panel.appendChild(smallButton("New walk-in", true, () => renderModule("Walk-in Booking")));
      doneBox.scrollIntoView({ behavior: "smooth", block: "start" });
    }
  }

  /* ---------- routing used by the receptionist page ---------- */
  function handles(name) {
    return ROUTES.includes(name);
  }

  async function render(name) {
    // Always start from a clean page, so one page never stacks under another.
    const { content } = setContentTitle(name, "");
    if (name === "Room Availability") return renderRoomAvailability(content);
    if (name === "Walk-in Booking") return renderWalkIn(content);
    if (name === "Reservations") return renderReservationList(content);
    if (name === "Check-in") return renderStay("checkin", content);
    if (name === "Check-out") return renderStay("checkout", content);
    if (name === "Payment") return renderPayments(content);
    if (name === "Guest Requests") return renderGuestRequests(content);
  }

  window.FrontDesk = { handles, render, overview, printConfirmation };
})();