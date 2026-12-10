/* Reservation officer workspace for staff/dashboard.html. */
(function () {
  "use strict";

  const RES_SELECT =
    "id,guest_id,room_id,check_in,check_out,check_in_time,check_out_time,status,status_note,adults,children," +
    "nightly_rate,total_amount,special_requests,created_at,updated_at,guests(full_name,email,phone),rooms(room_number,room_types(name))";

  const ROUTES = [
    "Booking Calendar",
    "Room Availability",
    "Guest Booking Details",
    "Reservation Requests",
    "Booking Changes",
    "Cancellation Records",
    "Reservation Reports",
    "New Reservation"
  ];

  const REQUEST_MARK = "[Guest change request ";
  const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

  /* ---------- small helpers...yarn? ---------- */
  const hm = (value) => (value ? String(value).slice(0, 5) : "—");
  const guestName = (r) => r.guests?.full_name || "Guest";
  const roomLabel = (r) => (r.rooms ? `${r.rooms.room_number} · ${r.rooms.room_types?.name || "Room"}` : "—");
  const contactOf = (r) => [r.guests?.phone, r.guests?.email].filter(Boolean).join(" · ") || "—";
  const nightsOf = (r) =>
    Math.max(0, Math.round((new Date(`${r.check_out}T00:00:00`) - new Date(`${r.check_in}T00:00:00`)) / 86400000));
  const stayOf = (r) => `${formatDate(r.check_in)} → ${formatDate(r.check_out)} (${nightsOf(r)} night/s)`;
  const guestCountOf = (r) => `${Number(r.adults || 0) + Number(r.children || 0)} (${r.adults} adult/s, ${r.children} child(ren))`;
  const matches = (query, values) =>
    !query || values.some((value) => String(value || "").toLowerCase().includes(query));
  const noteOf = (r) => String(r.status_note || "");
  const cancelledByHotel = (r) => r.status === "cancelled" && /^(Cancelled by hotel|Rejected)/.test(noteOf(r));
  const cancelledByGuest = (r) => r.status === "cancelled" && !cancelledByHotel(r);
  // The reason only, without the "Cancelled by ...:" start.
  const cleanNote = (r) => noteOf(r).replace(/^(Cancelled by (guest|hotel)|Cancelled|Rejected):\s*/, "");
  const statusLabel = (r) => {
    if (r.status === "reserved") return "Confirmed";
    if (cancelledByHotel(r)) return "Cancelled by hotel";
    if (cancelledByGuest(r)) return "Cancelled by guest";
    return humanize(r.status);
  };
  const hasOpenRequest = (r) =>
    ["pending", "reserved"].includes(r.status) && String(r.special_requests || "").includes(REQUEST_MARK);
  const openRequestsOf = (r) =>
    String(r.special_requests || "").split("\n").filter((line) => line.startsWith(REQUEST_MARK));

  const isRejected = () => false; // "Rejected" no longer exists: it is now "Cancelled by hotel".
  const outcomeLabel = (r) => (r.status === "no_show" ? "No show" : statusLabel(r));

  function lastMonths(count) {
    const now = new Date();
    return Array.from({ length: count }, (_, index) => {
      const month = new Date(now.getFullYear(), now.getMonth() - (count - 1 - index), 1);
      return {
        key: `${month.getFullYear()}-${String(month.getMonth() + 1).padStart(2, "0")}`,
        label: month.toLocaleDateString(undefined, { month: "short", year: "numeric" })
      };
    });
  }

  function shiftDate(value, days) {
    const date = new Date(`${value}T00:00:00`);
    date.setDate(date.getDate() + days);
    return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
  }

  function dayOf(iso) {
    const date = new Date(iso);
    return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
  }

  function smallButton(label, primary, onClick) {
    const button = document.createElement("button");
    button.type = "button";
    button.className = `button ${primary ? "button-primary" : "button-outline"} button-small`;
    button.textContent = label;
    button.addEventListener("click", () => onClick(button));
    return button;
  }

function askReason(question) {
  return new Promise((resolve) => {
    const overlay = document.createElement("div");
    overlay.style.cssText = "position:fixed;inset:0;z-index:1000;display:flex;align-items:center;justify-content:center;background:rgba(8,26,34,.5);padding:16px";
    const card = document.createElement("div");
    card.style.cssText = "width:min(460px,100%);padding:24px;border-radius:10px;background:#fff;box-shadow:0 20px 50px rgba(0,0,0,.3)";
    const title = document.createElement("h3");
    title.textContent = "Cancel reservation";
    title.style.cssText = "margin:0 0 8px;color:#18313c;font-size:1.2rem";
    const text = document.createElement("p");
    text.textContent = question;
    text.style.cssText = "margin:0 0 12px;font-size:.88rem;color:#35484e;line-height:1.5";
    const area = document.createElement("textarea");
    area.rows = 4;
    area.placeholder = "Type the reason here";
    area.style.cssText = "width:100%;box-sizing:border-box;padding:10px;border:1px solid #cfd6d2;border-radius:6px;font:inherit;resize:vertical";
    const error = document.createElement("p");
    error.style.cssText = "margin:6px 0 0;font-size:.78rem;color:#b3261e;min-height:1em";
    const buttons = document.createElement("div");
    buttons.style.cssText = "display:flex;justify-content:flex-end;gap:8px;margin-top:12px";

    const finish = (value) => {
      overlay.remove();
      resolve(value);
    };
    const cancel = smallButton("Cancel", false, () => finish(null));
    const confirm = smallButton("Confirm", true, () => {
      const value = area.value.trim();
      if (value.length < 3) {
        error.textContent = "Please enter a reason";
        area.focus();
        return;
      }
      finish(value);
    });
    buttons.append(cancel, confirm);
    card.append(title, text, area, error, buttons);
    overlay.appendChild(card);
    overlay.addEventListener("click", (event) => { if (event.target === overlay) finish(null); });
    overlay.addEventListener("keydown", (event) => { if (event.key === "Escape") finish(null); });
    document.body.appendChild(overlay);
    area.focus();
  });
}

  async function runRpc(name, params, successMessage, refreshName) {
    const { error } = await sb.rpc(name, params);
    if (error) {
      notify(error.message, "error");
      return false;
    }
    notify(successMessage);
    await renderModule(refreshName);
    return true;
  }

  async function invokeConfirmationEmail(r, action) {
    const email = r.guests?.email;
    if (!email || email.length > 254 || !EMAIL_PATTERN.test(email.trim())) {
      throw new Error("This guest does not have a valid email address on file.");
    }
    const { data, error } = await sb.functions.invoke("booking-confirmation", {
      body: { action, reservationId: String(r.id), email: email.trim() }
    });
    if (error) throw new Error(error.message);
    if (!data || !data.status) throw new Error("The confirmation service returned no delivery status.");
    return data;
  }

  async function loadConfirmationStatuses(reservationIds) {
    const statuses = {};
    for (let index = 0; index < reservationIds.length; index += 100) {
      const { data, error } = await sb.functions.invoke("booking-confirmation", {
        body: { action: "statuses", reservationIds: reservationIds.slice(index, index + 100) }
      });
      if (error) throw new Error(error.message);
      Object.assign(statuses, data?.statuses || {});
    }
    return statuses;
  }

  async function emailConfirmation(r, button, statuses, refresh) {
    if (button) {
      button.disabled = true;
      button.textContent = "Sending…";
    }
    const action = statuses[r.id] ? "resend" : "send";
    try {
      const result = await invokeConfirmationEmail(r, action);
      statuses[r.id] = {
        status: result.status,
        attempt_count: (statuses[r.id]?.attempt_count || 0) + (result.status === "pending" ? 0 : 1),
        last_error: result.error || null,
        sent_at: result.status === "sent" ? new Date().toISOString() : null
      };
      if (result.status === "sent") {
        notify(result.alreadySent ? "The confirmation email has already been sent." : "Booking confirmation email sent.");
      } else if (result.status === "pending") {
        notify("A confirmation email is already being processed.");
      } else {
        notify(result.error || "The confirmation email could not be sent.", "error");
      }
      refresh();
    } catch (error) {
      console.error("Unable to send booking confirmation:", error);
      notify(`Confirmation email failed: ${error.message}`, "error");
    } finally {
      if (button?.isConnected) {
        button.disabled = false;
        button.textContent = action === "resend" ? "Resend email" : "Send email";
      }
    }
  }

  function printConfirmation(r) {
    if (typeof printBookingConfirmation === "function") printBookingConfirmation(r);
    else notify("Printing is unavailable: make sure the shared print module is loaded.", "error");
  }

  /* ---------- edit panel (dates, room, guests, requests) ---------- */
  async function openEditPanel(host, r, refreshName) {
    host.replaceChildren();
    const panel = addPanel(
      host,
      `Edit reservation · ${guestName(r)}`,
      "Change the dates, room, guest count or requests. The nightly rate follows the official rate of the room you choose. A reservation that already has an invoice must be changed by a manager."
    );
    const checkIn = makeInput("Check-in date", "orCheckIn", "date");
    checkIn.input.min = todayLocal();
    checkIn.input.value = r.check_in;
    const checkOut = makeInput("Check-out date", "orCheckOut", "date");
    checkOut.input.min = todayLocal();
    checkOut.input.value = r.check_out;
    const adults = makeInput("Adults", "orAdults", "number");
    adults.input.min = "1";
    adults.input.max = "20";
    adults.input.value = r.adults;
    const children = makeInput("Children", "orChildren", "number", false);
    children.input.min = "0";
    children.input.max = "20";
    children.input.value = r.children;
    const room = makeSelect("Room", "orRoom", [[String(r.room_id), `${roomLabel(r)} (current)`]]);
    const requests = makeInput("Special requests", "orRequests", "textarea", false);
    requests.input.value = r.special_requests || "";

    const loadRooms = async () => {
      if (!checkIn.input.value || !checkOut.input.value || checkOut.input.value <= checkIn.input.value) return;
      const { data, error } = await sb.rpc("get_available_rooms", {
        p_check_in: checkIn.input.value,
        p_check_out: checkOut.input.value,
        p_room_type_id: null
      });
      if (error) {
        notify(`Unable to check room availability: ${error.message}`, "error");
        return;
      }
      let readyRooms;
      try {
        readyRooms = await filterRoomsReadyForArrival(data, checkIn.input.value);
      } catch (readinessError) {
        notify(`Unable to check room readiness: ${readinessError.message}`, "error");
        return;
      }
      const previous = room.input.value;
      room.input.replaceChildren();
      room.input.appendChild(new Option(`${roomLabel(r)} (current)`, String(r.room_id)));
      readyRooms
        .filter((item) => String(item.id) !== String(r.room_id))
        .forEach((item) => {
          room.input.appendChild(
            new Option(`${item.room_number} · ${item.room_type} · ${currency(item.nightly_rate)} / night`, String(item.id))
          );
        });
      const stillThere = Array.from(room.input.options).some((option) => option.value === previous);
      room.input.value = stillThere ? previous : String(r.room_id);
    };
    [checkIn.input, checkOut.input].forEach((input) => input.addEventListener("change", loadRooms));

    const form = makeForm(panel, [checkIn, checkOut, adults, children, room, requests], "Save changes", async () => {
      if (checkIn.input.value <= todayLocal()) {
        const { data: roomStates, error: roomStateError } = await sb.rpc("get_room_cleaning_states", {
          p_room_ids: [String(room.input.value)]
        });
        if (roomStateError) {
          notify(`Unable to verify room readiness: ${roomStateError.message}`, "error");
          return;
        }
        const roomState = (roomStates || []).find((item) => String(item.room_id) === String(room.input.value));
        if (!roomState) {
          notify("Unable to verify room readiness. Refresh and try again.", "error");
          return;
        }
        if (!isRoomReadyForCheckIn(roomState)) {
          notify("This room is not ready for an immediate stay. Housekeeping must mark it clean first.", "error");
          return;
        }
      }
      const { error } = await sb.rpc("officer_update_reservation", {
        p_reservation_id: r.id,
        p_room_id: Number(room.input.value),
        p_check_in: checkIn.input.value,
        p_check_out: checkOut.input.value,
        p_adults: Number(adults.input.value),
        p_children: Number(children.input.value || 0),
        p_special_requests: requests.input.value.trim() || null
      });
      if (error) {
        notify(error.message, "error");
        return;
      }
      notify("Reservation updated.");
      await renderModule(refreshName);
    });
    form.querySelector(".form-actions").appendChild(smallButton("Close", false, () => host.replaceChildren()));
    await loadRooms();
    host.scrollIntoView({ behavior: "smooth", block: "start" });
  }

  /* ---------- action cell: buttons sit side by side and wrap neatly ---------- */
  function actionCell() {
    const td = document.createElement("td");
    const box = document.createElement("div");
    box.style.cssText = "display:flex;flex-wrap:wrap;gap:6px;min-width:200px";
    td.appendChild(box);
    td.appendChild = (node) => box.appendChild(node);
    return td;
  }

  /* ---------- the two kinds of cancellation ---------- */
  function addCancelButtons(td, r, refreshName) {
    [
      ["guest", "Guest cancelled", "Reason the guest gave"],
      ["hotel", "Hotel cancelled", "Reason for cancelling (the guest will see it in their email)"]
    ].forEach(([by, label, question]) => {
      td.appendChild(
        smallButton(label, false, async () => {
          const reason = await askReason(`${question} - ${guestName(r)}:`);
          if (!reason) return;
          await runRpc(
            "officer_cancel_reservation",
            { p_reservation_id: r.id, p_by: by, p_reason: reason },
            "Reservation cancelled. The guest will be emailed.",
            refreshName
          );
        })
      );
    });
  }

  /* ---------- confirm / cancel buttons ---------- */
  function decisionButtons(r, refreshName, onEdit) {
    const td = actionCell();
    td.appendChild(
      smallButton("Confirm", true, async (button) => {
        button.disabled = true;
        const ok = await runRpc(
          "transition_reservation",
          { p_reservation_id: r.id, p_status: "reserved" },
          "Reservation confirmed.",
          refreshName
        );
        if (!ok) button.disabled = false;
      })
    );
    if (onEdit) td.appendChild(smallButton("Edit", false, onEdit));
    addCancelButtons(td, r, refreshName);
    return td;
  }

  /* ---------- dashboard overview ---------- */

  window.ReservationDeskCore = {
    RES_SELECT, ROUTES, REQUEST_MARK, hm, guestName, roomLabel, contactOf, nightsOf, stayOf, guestCountOf,
    matches, statusLabel, hasOpenRequest, openRequestsOf, isRejected, outcomeLabel, lastMonths, shiftDate, dayOf,
    smallButton, askReason, runRpc, invokeConfirmationEmail, loadConfirmationStatuses, emailConfirmation,
    printConfirmation, openEditPanel, decisionButtons, actionCell, addCancelButtons, cleanNote
  };
})();