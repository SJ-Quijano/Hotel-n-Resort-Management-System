// Provides reservation desk reservation desk pages behavior and data handling.
/* Reservation officer pages: overview, guest register and new booking. */
(function () {
  "use strict";

  const core = window.ReservationDeskCore;
  const { RES_SELECT, guestName, roomLabel, contactOf, nightsOf, stayOf, guestCountOf, hm, matches,
    statusLabel, hasOpenRequest, openRequestEntriesOf, specialRequestsOf, isRejected, outcomeLabel, shiftDate, dayOf,
    smallButton, askReason, runRpc, invokeConfirmationEmail, loadConfirmationStatuses,
    emailConfirmation, printConfirmation, openEditPanel, decisionButtons } = core;

  async function overview() {
    const today = todayLocal();
    const weekEnd = shiftDate(today, 7);
    const { content, panel } = setContentTitle("Reservations desk", `${formatDate(today)} `);
    const reservations = await loadRowsByRole("reservations", RES_SELECT, "created_at");

    const pending = reservations
      .filter((r) => r.status === "pending")
      .sort((a, b) => String(a.created_at).localeCompare(String(b.created_at)));
    const requests = reservations.filter(hasOpenRequest);
    const upcoming = reservations.filter((r) => r.status === "reserved" && r.check_in >= today);
    const arrivalsSoon = upcoming.filter((r) => r.check_in <= weekEnd).sort((a, b) => a.check_in.localeCompare(b.check_in));
    const bookedToday = reservations.filter((r) => r.created_at && dayOf(r.created_at) === today).length;

    const stats = document.createElement("div");
    stats.className = "stat-grid";
    const confirmedCount = reservations.filter((r) => r.status === "reserved").length;
    const cancelledCount = reservations.filter((r) => r.status === "cancelled" && !isRejected(r)).length;
    const rejectedCount = reservations.filter(isRejected).length;
    const noShowCount = reservations.filter((r) => r.status === "no_show").length;
    addOverviewStat(stats, "Total bookings", reservations.length, `${bookedToday} received today`);
    addOverviewStat(stats, "Pending requests", pending.length, "Awaiting confirmation");
    addOverviewStat(stats, "Confirmed reservations", confirmedCount, `${arrivalsSoon.length} arriving in the next 7 days`);
    addOverviewStat(stats, "Cancellations", cancelledCount, `${rejectedCount} rejected · ${noShowCount} no-show`);
    addOverviewStat(stats, "Open change requests", requests.length, "Guests asking to change a booking");
    panel.appendChild(stats);
    content.appendChild(panel);

    const pendingPanel = addPanel(content, "Awaiting your decision");
    makeTable(pendingPanel, ["Guest", "Contact", "Room", "Stay", "Guests", "Booked", "Decision"], pending, (r, row) => {
      cell(row, guestName(r));
      cell(row, contactOf(r));
      cell(row, roomLabel(r));
      cell(row, stayOf(r));
      cell(row, guestCountOf(r));
      const booked = cell(row, r.created_at ? `${formatManilaDate(r.created_at)}\n${formatManilaTime(r.created_at)}` : "—");
      booked.className = "booked-date";
      row.appendChild(decisionButtons(r, "Dashboard"));
    });

    const requestPanel = addPanel(content, "Guest change requests");
    const requestEntries = requests.flatMap((r) => openRequestEntriesOf(r).map((entry) => ({ reservation: r, ...entry })));
    makeTable(requestPanel, ["Guest", "Stay", "Request"], requestEntries, (entry, row) => {
      cell(row, guestName(entry.reservation));
      cell(row, stayOf(entry.reservation));
      cell(row, entry.text);
    });

    const arrivalPanel = addPanel(content, "Confirmed arrivals in the next 7 days", "");
    makeTable(arrivalPanel, ["Arrival", "Guest", "Room", "Guests", "Special requests"], arrivalsSoon, (r, row) => {
      cell(row, `${formatDate(r.check_in)} ${hm(r.check_in_time)}`);
      cell(row, guestName(r));
      cell(row, roomLabel(r));
      cell(row, guestCountOf(r));
      cell(row, specialRequestsOf(r.special_requests));
    });
  }

  /* ---------- reservations register ---------- */
  async function renderRegister(content) {
    const reservations = await loadRowsByRole("reservations", RES_SELECT, "created_at");
    let emailStatuses = {};
    try {
      emailStatuses = await loadConfirmationStatuses(reservations.map((reservation) => String(reservation.id)));
    } catch (error) {
      console.error("Unable to load booking confirmation statuses:", error);
      notify(`Booking email status is unavailable: ${error.message}`, "error");
    }
    const editHost = document.createElement("div");
    content.appendChild(editHost);
    const panel = addPanel(
      content,
      "Guest booking details",
    );
    const status = makeSelect(
      "Status",
      "orStatus",
      [
        ["all", "All statuses"],
        ["pending", "Pending"],
        ["reserved", "Confirmed"],
        ["checked_in", "Checked in"],
        ["checked_out", "Checked out"],
        ["cancelled", "Cancelled or rejected"],
        ["no_show", "No show"]
      ],
      false
    );
    const from = makeInput("Check-in from", "orFrom", "date", false);
    const to = makeInput("Check-in to", "orTo", "date", false);
    const search = makeInput("Search guest, phone, room or reference", "orSearch", "search", false);
    const toolbar = document.createElement("div");
    toolbar.className = "toolbar reservation-register-toolbar";
    toolbar.append(status.wrapper, from.wrapper, to.wrapper, search.wrapper);
    panel.appendChild(toolbar);
    const registerSummary = document.createElement("div");
    registerSummary.className = "reservation-register-summary";
    panel.appendChild(registerSummary);
    const box = document.createElement("div");
    box.className = "reservation-register-table";
    panel.appendChild(box);
    const historyHost = document.createElement("div");
    content.appendChild(historyHost);

    const showHistory = (r) => {
      historyHost.replaceChildren();
      const stays = reservations
        .filter((item) => item.guest_id === r.guest_id)
        .sort((a, b) => b.check_in.localeCompare(a.check_in));
      const historyPanel = addPanel(historyHost, `Booking history · ${guestName(r)}`, `${stays.length} reservation(s) on record.`);
      makeTable(historyPanel, ["Reference", "Room", "Stay", "Status", "Booked"], stays, (item, row) => {
        cell(row, String(item.id).slice(0, 8).toUpperCase());
        cell(row, roomLabel(item));
        cell(row, stayOf(item));
        cell(row, statusLabel(item));
        cell(row, item.created_at ? formatManilaDate(item.created_at) : "—");
      });
      historyHost.scrollIntoView({ behavior: "smooth", block: "start" });
    };

    const draw = () => {
      const query = search.input.value.trim().toLowerCase();
      box.replaceChildren();
      const shown = reservations.filter(
        (r) =>
          (status.input.value === "all" || r.status === status.input.value) &&
          (!from.input.value || r.check_in >= from.input.value) &&
          (!to.input.value || r.check_in <= to.input.value) &&
          matches(query, [guestName(r), r.guests?.phone, r.guests?.email, r.rooms?.room_number, String(r.id).slice(0, 8)])
      );
      registerSummary.textContent = `${shown.length} ${shown.length === 1 ? "booking" : "bookings"}`;
      makeTable(
        box,
        ["Reference", "Guest", "Room", "Stay", "Guests", "Status", "Requests", "Email Status", "Actions"],
        shown,
        (r, row) => {
          cell(row, String(r.id).slice(0, 8).toUpperCase());
          cellGuestContact(row, guestName(r), r.guests?.phone, r.guests?.email);
          cell(row, roomLabel(r));
          const stay = cell(row, stayOf(r));
          stay.className = "reservation-register-stay";
          cell(row, `${r.adults ?? 0} adult(s) · ${r.children ?? 0} child(ren)`);
          const statusCell = document.createElement("td");
          statusCell.className = "reservation-register-status";
          const statusPill = document.createElement("span");
          statusPill.className = `reservation-status-pill reservation-status-${String(r.status || "unknown").replace(/[^a-z0-9]+/gi, "-")}`;
          statusPill.textContent = statusLabel(r);
          statusCell.appendChild(statusPill);
          row.appendChild(statusCell);
          const visibleRequests = specialRequestsOf(r.special_requests)
            .replace(/\r\n/g, " · ")
            .trim();
          const requestCell = cell(row, visibleRequests || "—");
          requestCell.className = "reservation-register-request";
          requestCell.title = visibleRequests || "";
          const confirmationStatus = emailStatuses[r.id]?.status || "not-sent";
          const emailStatusCell = document.createElement("td");
          emailStatusCell.className = "reservation-register-email";
          const emailPill = document.createElement("span");
          emailPill.className = `reservation-email-pill reservation-email-${confirmationStatus}`;
          emailPill.textContent = {
            sent: "Sent",
            pending: "Pending",
            failed: "Failed",
            "not-sent": "Not sent"
          }[confirmationStatus] || "Unknown";
          emailStatusCell.appendChild(emailPill);
          if (emailStatuses[r.id]?.last_error) emailStatusCell.title = emailStatuses[r.id].last_error;
          row.appendChild(emailStatusCell);
          const td = document.createElement("td");
          const actions = document.createElement("div");
          actions.className = "reservation-register-actions";
          if (["pending", "reserved"].includes(r.status)) {
            actions.appendChild(smallButton("Edit", false, () => openEditPanel(editHost, r, "Guest Booking Details")));
          }
          if (["pending", "reserved", "checked_in"].includes(r.status)) {
            actions.appendChild(smallButton(
              emailStatuses[r.id] ? "Resend email" : "Send email",
              false,
              (button) => emailConfirmation(r, button, emailStatuses, draw)
            ));
          }
          actions.appendChild(smallButton("History", false, () => showHistory(r)));
          td.appendChild(actions);
          row.appendChild(td);
        }
      );
    };
    [status.input, from.input, to.input].forEach((input) => input.addEventListener("change", draw));
    search.input.addEventListener("input", draw);
    draw();
  }

  /* ---------- new reservation (find the guest, then pick a room) ---------- */
  async function renderBooking(content, refreshName) {
    const state = { guest: null };

    // Step 1: choose the guest by searching, or add a new one.
    const guestPanel = addPanel(
      content,
      "1 · Choose the guest",
    );
    const selectedBox = document.createElement("div");
    const finder = document.createElement("div");
    const search = makeInput("Find a guest", "orGuestSearch", "search", false);
    search.input.placeholder = "Type at least 2 letters or digits";
    const resultsBox = document.createElement("div");
    const newGuestBox = document.createElement("div");
    newGuestBox.hidden = true;
    const newName = makeInput("Full name", "orNewName");
    const newPhone = makeInput("Phone", "orNewPhone", "tel", false);
    const newEmail = makeInput("Email", "orNewEmail", "email", false);
    const toggleNew = smallButton("Guest not found? Add a new guest", false, () => {
      newGuestBox.hidden = !newGuestBox.hidden;
    });
    finder.append(search.wrapper, resultsBox, toggleNew, newGuestBox);
    guestPanel.append(selectedBox, finder);

    const contactLine = (guest) => [guest.phone, guest.email].filter(Boolean).join(" · ");

    const renderSelected = () => {
      selectedBox.replaceChildren();
      finder.hidden = Boolean(state.guest);
      const line = document.createElement("p");
      if (!state.guest) {
        line.className = "muted-note";
        line.textContent = "No guest selected yet.";
        selectedBox.appendChild(line);
        return;
      }
      const contact = contactLine(state.guest);
      line.textContent = `Booking for ${state.guest.full_name}${contact ? ` · ${contact}` : ""}`;
      selectedBox.append(
        line,
        smallButton("Change guest", false, () => {
          state.guest = null;
          renderSelected();
          search.input.focus();
        })
      );
    };

    makeForm(newGuestBox, [newName, newPhone, newEmail], "Add guest and select", async () => {
      const { data, error } = await sb
        .from("guests")
        .insert({
          full_name: newName.input.value.trim(),
          phone: newPhone.input.value.trim() || null,
          email: newEmail.input.value.trim() || null
        })
        .select("id,full_name,email,phone")
        .single();
      if (error) {
        notify(error.message, "error");
        return;
      }
      state.guest = data;
      newGuestBox.hidden = true;
      resultsBox.replaceChildren();
      renderSelected();
      notify("Guest added and selected.");
    });

    let timer = null;
    let searchRun = 0;
    const runSearch = async () => {
      const mine = ++searchRun;
      const q = search.input.value.trim().replace(/[,()*%\\"]/g, " ").replace(/\s+/g, " ").trim();
      resultsBox.replaceChildren();
      if (q.length < 2) return;
      const { data, error } = await sb
        .from("guests")
        .select("id,full_name,email,phone")
        .or(`full_name.ilike.*${q}*,email.ilike.*${q}*,phone.ilike.*${q}*`)
        .order("full_name")
        .limit(8);
      if (mine !== searchRun) return;
      if (error) {
        notify(`Unable to search guests: ${error.message}`, "error");
        return;
      }
      resultsBox.replaceChildren();
      if (!data.length) {
        const none = document.createElement("p");
        none.className = "muted-note";
        none.textContent = "No guest found. Use \"Guest not found?\" below to add them.";
        resultsBox.appendChild(none);
        return;
      }
      data.forEach((guest) => {
        const row = document.createElement("div");
        row.appendChild(
          smallButton(`${guest.full_name} · ${contactLine(guest) || "no contact details"}`, false, () => {
            state.guest = guest;
            search.input.value = "";
            resultsBox.replaceChildren();
            renderSelected();
          })
        );
        resultsBox.appendChild(row);
      });
      if (data.length === 8) {
        const more = document.createElement("p");
        more.className = "muted-note";
        more.textContent = "Showing the first 8 matches. Keep typing to narrow it down.";
        resultsBox.appendChild(more);
      }
    };
    search.input.addEventListener("input", () => {
      clearTimeout(timer);
      timer = setTimeout(runSearch, 250);
    });
    renderSelected();

    // Step 2: dates, guests and free rooms.
    const stayPanel = addPanel(content, "2 · Dates and guests");
    const checkIn = makeInput("Check-in", "orBookIn", "date");
    checkIn.input.min = todayLocal();
    checkIn.input.value = dateOffset(1);
    const checkOut = makeInput("Check-out", "orBookOut", "date");
    checkOut.input.min = dateOffset(1);
    checkOut.input.value = dateOffset(2);
    const adults = makeInput("Adults", "orBookAdults", "number");
    adults.input.min = "1";
    adults.input.max = "20";
    adults.input.value = "1";
    const children = makeInput("Children", "orBookChildren", "number", false);
    children.input.min = "0";
    children.input.max = "20";
    children.input.value = "0";
    const requests = makeInput("Special requests", "orBookRequests", "textarea", false);
    const toolbar = document.createElement("div");
    toolbar.className = "toolbar";
    toolbar.append(checkIn.wrapper, checkOut.wrapper, adults.wrapper, children.wrapper);
    const roomsBox = document.createElement("div");
    const doneBox = document.createElement("div");

    const showDone = async (reservationId) => {
      doneBox.replaceChildren();
      const { data: created, error: loadError } = await sb.from("reservations").select(RES_SELECT).eq("id", reservationId).single();
      if (loadError || !created) {
        notify(`Reservation was saved, but its confirmation details could not be loaded: ${loadError?.message || "Reservation not found."}`, "error");
        return;
      }
      const panel = addPanel(doneBox, "Reservation confirmed", `Reference: ${String(reservationId).slice(0, 8).toUpperCase()}`);
      const summary = document.createElement("p");
      summary.textContent = `${guestName(created)} · ${roomLabel(created)} · ${stayOf(created)}`;
      const emailStatus = document.createElement("p");
      emailStatus.setAttribute("role", "status");
      emailStatus.textContent = "Reservation saved. Sending confirmation email…";
      const resendButton = smallButton("Resend email", false, async (button) => {
        button.disabled = true;
        emailStatus.textContent = "Resending confirmation email…";
        try {
          const result = await invokeConfirmationEmail(created, "resend");
          emailStatus.textContent = result.status === "sent"
            ? "Confirmation email sent."
            : result.status === "pending"
            ? "A confirmation email is already being processed."
            : result.error || "The confirmation email could not be sent.";
        } catch (error) {
          emailStatus.textContent = `Confirmation email failed: ${error.message}`;
          notify(emailStatus.textContent, "error");
        } finally {
          button.disabled = false;
        }
      });
      panel.append(
        summary,
        emailStatus,
        smallButton("Print confirmation", false, () => printConfirmation(created)),
        resendButton
      );
      try {
        const result = await invokeConfirmationEmail(created, "send");
        emailStatus.textContent = result.status === "sent"
          ? result.alreadySent ? "Confirmation email has already been sent." : "Confirmation email sent."
          : result.status === "pending"
          ? "A confirmation email is already being processed."
          : result.error || "The confirmation email could not be sent.";
        if (result.status === "failed") notify(emailStatus.textContent, "error");
      } catch (error) {
        emailStatus.textContent = `Confirmation email failed: ${error.message}`;
        notify(emailStatus.textContent, "error");
      }
      panel.appendChild(smallButton("Make another booking", true, () => renderModule(refreshName)));
      doneBox.scrollIntoView({ behavior: "smooth", block: "start" });
    };

    const searchButton = smallButton("Search free rooms", true, async (button) => {
      roomsBox.replaceChildren();
      doneBox.replaceChildren();
      const adultCount = Number(adults.input.value);
      const childCount = Number(children.input.value || 0);
      if (
        !checkIn.input.value ||
        !checkOut.input.value ||
        checkOut.input.value <= checkIn.input.value ||
        checkIn.input.value < todayLocal()
      ) {
        notify("Choose a future check-in and a later check-out date.", "error");
        return;
      }
      if (!Number.isInteger(adultCount) || adultCount < 1 || !Number.isInteger(childCount) || childCount < 0) {
        notify("Enter a valid number of adults and children.", "error");
        return;
      }
      button.disabled = true;
      const { data, error } = await sb.rpc("get_available_rooms", {
        p_check_in: checkIn.input.value,
        p_check_out: checkOut.input.value,
        p_room_type_id: null
      });
      button.disabled = false;
      if (error) {
        notify(`Availability search failed: ${error.message}`, "error");
        return;
      }
      let readyRooms;
      try {
        readyRooms = await filterRoomsReadyForArrival(data, checkIn.input.value);
      } catch (readinessError) {
        notify(`Unable to check room readiness: ${readinessError.message}`, "error");
        return;
      }
      const suitable = readyRooms.filter((room) => Number(room.capacity) >= adultCount + childCount);
      const nights = Math.round(
        (new Date(`${checkOut.input.value}T00:00:00`) - new Date(`${checkIn.input.value}T00:00:00`)) / 86400000
      );
      const note = document.createElement("p");
      note.className = "muted-note";
      note.textContent = `${suitable.length} room(s) free for ${nights} night(s) and ${adultCount + childCount} guest(s).`;
      roomsBox.appendChild(note);
      makeTable(roomsBox, ["Room", "Type", "Capacity", "Rate / night", "Total for stay", "Book"], suitable, (room, row) => {
        cell(row, room.room_number);
        cell(row, room.room_type);
        cell(row, `Up to ${room.capacity} guests`);
        cell(row, currency(room.nightly_rate));
        cell(row, currency(Number(room.nightly_rate) * nights));
        const td = document.createElement("td");
        td.appendChild(
          smallButton("Book this room", true, async (book) => {
            if (!state.guest) {
              notify("Choose a guest first (step 1).", "error");
              return;
            }
            book.disabled = true;
            const { data: reservationId, error: bookError } = await sb.rpc("reserve_room_for_guest", {
              p_guest_id: state.guest.id,
              p_room_id: String(room.id),
              p_check_in: checkIn.input.value,
              p_check_out: checkOut.input.value,
              p_adults: adultCount,
              p_children: childCount,
              p_special_requests: requests.input.value.trim() || null
            });
            if (bookError) {
              notify(bookError.message, "error");
              book.disabled = false;
              return;
            }
            notify("Reservation confirmed.");
            roomsBox.replaceChildren();
            await showDone(reservationId);
          })
        );
        row.appendChild(td);
      });
    });
    stayPanel.append(toolbar, requests.wrapper, searchButton, roomsBox);
    content.appendChild(doneBox);
  }

  /* ---------- booking calendar ---------- */

  window.ReservationDeskPages = { overview, renderRegister, renderBooking };
})();