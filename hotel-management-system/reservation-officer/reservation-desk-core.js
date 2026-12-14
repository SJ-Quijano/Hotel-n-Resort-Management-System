// Provides reservation desk reservation desk core behavior and data handling.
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
  const guestCountOf = (r) => `${r.adults ?? 0} adult(s) · ${r.children ?? 0} child(ren)`;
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
  const cleanRequestText = (value) => String(value || "")
    .replace(/\r\n?/g, "\n")
    .split("\n")
    .map((line) => {
      const text = line.trim();
      const marker = internalMarkerText(text);
      return marker ? text.slice(marker.length).trim() : text;
    })
    .filter(Boolean)
    .join(" · ");
  const internalMarkerText = (line) => {
    const text = String(line || "").trim();
    if (!text.startsWith("[")) return "";
    const close = text.indexOf("]");
    if (close < 0) return "";
    return text.slice(0, close + 1);
  };
  const internalRequestLine = (line) => {
    const marker = internalMarkerText(line).toLowerCase();
    return marker.startsWith("[guest change request") || marker.startsWith("[change request handled") || marker.startsWith("[request handled");
  };
  const stripInternalRequestPrefix = (line) => {
    const text = String(line || "").trim();
    const marker = internalMarkerText(text);
    return marker ? text.slice(marker.length).trim() : text;
  };
  const specialRequestsOf = (value) => String(value || "")
    .replace(/\r\n?/g, "\n")
    .split("\n")
    .map((line) => line.trim())
    .filter((line) => line && !internalRequestLine(line))
    .join("\n")
    .trim();
  const internalRequestLinesOf = (value) => String(value || "")
    .replace(/\r\n?/g, "\n")
    .split("\n")
    .map((line) => line.trim())
    .filter(internalRequestLine);
  const handledRequestLinesOf = (r) => String(r.special_requests || "")
    .replace(/\r\n?/g, "\n")
    .split("\n")
    .map((line) => line.trim())
    .filter(internalRequestLine)
    .filter((line) => {
      const marker = internalMarkerText(line).toLowerCase();
      return marker.startsWith("[change request handled") || marker.startsWith("[request handled");
    });
  const openRequestEntriesOf = (r) => {
    const handledTexts = handledRequestLinesOf(r).map(stripInternalRequestPrefix).filter(Boolean);
    return String(r.special_requests || "")
      .replace(/\r\n?/g, "\n")
      .split("\n")
      .map((line) => line.trim())
      .filter((line) => internalMarkerText(line).toLowerCase().startsWith("[guest change request"))
      .map((line) => ({ marker: line, text: stripInternalRequestPrefix(line) }))
      .filter((entry) => entry.text && !handledTexts.includes(entry.text));
  };
  const openRequestsOf = (r) => openRequestEntriesOf(r).map((entry) => entry.text);
  const handledRequestEntriesOf = (r) => {
    const lines = String(r.special_requests || "")
      .replace(/\r\n?/g, "\n")
      .split("\n")
      .map((line) => line.trim())
      .filter(Boolean);
    const requests = lines
      .filter((line) => internalMarkerText(line).toLowerCase().startsWith("[change request handled"))
      .map((line) => stripInternalRequestPrefix(line));
    const outcomes = lines
      .filter((line) => internalMarkerText(line).toLowerCase().startsWith("[request handled"))
      .map((line) => stripInternalRequestPrefix(line));
    if (requests.length) {
      return requests.map((request, index) => ({
        request,
        outcome: outcomes[index] || outcomes[0] || ""
      })).filter((entry) => entry.request);
    }
    return outcomes.map((outcome) => ({ request: "", outcome }));
  };
  const handledRequestsOf = (r) => handledRequestEntriesOf(r);
  const hasOpenRequest = (r) =>
    ["pending", "reserved"].includes(r.status) && openRequestsOf(r).length > 0;

  const isRejected = () => false; // "Rejected" no longer exists: it is now "Cancelled by hotel".
  const outcomeLabel = (r) => (r.status === "no_show" ? "No show" : statusLabel(r));

  function lastMonths(count) {
    const [year, month, day] = manilaDateString().split("-").map(Number);
    const now = new Date(Date.UTC(year, month - 1, day));
    return Array.from({ length: count }, (_, index) => {
      const month = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - (count - 1 - index), 1));
      return {
        key: `${month.getUTCFullYear()}-${String(month.getUTCMonth() + 1).padStart(2, "0")}`,
        label: new Intl.DateTimeFormat(undefined, { month: "short", year: "numeric", timeZone: HOTEL_TIME_ZONE }).format(month)
      };
    });
  }

  function shiftDate(value, days) {
    return calendarDateOffset(value, days);
  }

  function dayOf(iso) {
    const date = new Date(iso);
    return manilaDateString(date);
  }

  function smallButton(label, primary, onClick) {
    const button = document.createElement("button");
    button.type = "button";
    button.className = `button ${primary ? "button-primary" : "button-outline"} button-small`;
    button.textContent = label;
    button.addEventListener("click", () => onClick(button));
    return button;
  }

// Prompts the user for reason.
function askReason(question) {
  return new Promise((resolve) => {
    const template = document.getElementById("reason-dialog-template");
    let overlay;
    let text;
    let area;
    let error;
    let buttons;
    if (template) {
      overlay = template.content.firstElementChild.cloneNode(true);
      text = overlay.querySelector(".reason-dialog-question");
      area = overlay.querySelector(".reason-dialog-area");
      error = overlay.querySelector(".reason-dialog-error");
      buttons = overlay.querySelector(".reason-dialog-actions");
      const title = overlay.querySelector("h3");
      if (title) title.textContent = /^How was this request handled/i.test(question) ? "Request handled" : "Cancel reservation";
    } else {
      overlay = document.createElement("div");
      overlay.className = "reason-dialog-overlay";
      const card = document.createElement("div");
      card.className = "reason-dialog-card";
      const title = document.createElement("h3");
      title.textContent = /^How was this request handled/i.test(question) ? "Request handled" : "Cancel reservation";
      text = document.createElement("p");
      text.className = "reason-dialog-question";
      area = document.createElement("textarea");
      area.className = "reason-dialog-area";
      area.rows = 4;
      area.placeholder = "Type the reason here";
      error = document.createElement("p");
      error.className = "reason-dialog-error";
      buttons = document.createElement("div");
      buttons.className = "reason-dialog-actions";
      card.append(title, text, area, error, buttons);
      overlay.appendChild(card);
    }
    text.textContent = question;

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
  async function openEditPanel(host, r, refreshName, selectedRequest = null) {
    host.replaceChildren();
    const panel = addPanel(
      host,
      `Edit reservation · ${guestName(r)}`,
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
    const changeRequest = makeInput("Change request", "orChangeRequest", "textarea", false);
    changeRequest.input.value = selectedRequest?.text || "";
    changeRequest.input.readOnly = true;
    changeRequest.input.style.height = "94px";
    changeRequest.input.style.resize = "none";
    changeRequest.wrapper.style.gridColumn = "2";
    const requests = makeInput("Special requests", "orRequests", "textarea", false);
    requests.input.value = specialRequestsOf(r.special_requests);
    requests.input.style.height = "94px";
    requests.input.style.resize = "none";
    requests.wrapper.style.gridColumn = "1";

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

    const form = makeForm(panel, [checkIn, checkOut, adults, children, room, requests, changeRequest], "Save changes", async () => {
      const saveButton = form.querySelector("button[type='submit']") || form.querySelector(".form-actions button");
      const restoreSaveButton = () => {
        if (saveButton) {
          saveButton.disabled = false;
          saveButton.textContent = "Save changes";
        }
      };
      const withRpcTimeout = (promise) => Promise.race([
        promise,
        new Promise((_, reject) => window.setTimeout(() => reject(new Error("The save request timed out. Check your connection and try again.")), 20000))
      ]);

      if (saveButton) {
        saveButton.disabled = true;
        saveButton.textContent = "Saving...";
      }

      try {
        if (checkIn.input.value <= todayLocal()) {
          const { data: roomStates, error: roomStateError } = await withRpcTimeout(sb.rpc("get_room_cleaning_states", {
            p_room_ids: [String(room.input.value)]
          }));
          if (roomStateError) throw new Error(`Unable to verify room readiness: ${roomStateError.message}`);
          const roomState = (roomStates || []).find((item) => String(item.room_id) === String(room.input.value));
          if (!roomState) throw new Error("Unable to verify room readiness. Refresh and try again.");
          if (!isRoomReadyForCheckIn(roomState)) {
            throw new Error("This room is not ready for an immediate stay. Housekeeping must mark it clean first.");
          }
        }

        const visibleRequests = requests.input.value.trim();
        const internalRequests = internalRequestLinesOf(r.special_requests)
          .filter((line) => !selectedRequest || line.trim() !== selectedRequest.marker);
        if (selectedRequest) {
          const handledRequest = selectedRequest.marker.replace("[Guest change request", "[Change request handled");
          internalRequests.push(handledRequest);
          internalRequests.push(`[Request handled ${todayLocal()}] Reservation updated to match the guest's request.`);
        }
        const savedRequests = [visibleRequests, ...internalRequests].filter(Boolean).join("\n") || null;
        const { error } = await withRpcTimeout(sb.rpc("officer_update_reservation", {
          p_reservation_id: r.id,
          p_room_id: Number(room.input.value),
          p_check_in: checkIn.input.value,
          p_check_out: checkOut.input.value,
          p_adults: Number(adults.input.value),
          p_children: Number(children.input.value || 0),
          p_special_requests: savedRequests
        }));
        if (error) throw error;

        notify(selectedRequest ? "Reservation updated and change request marked handled." : "Reservation updated.");
        await renderModule(refreshName);
      } catch (error) {
        console.error("Reservation save failed:", error);
        notify(error?.message || "Unable to save reservation changes.", "error");
      } finally {
        restoreSaveButton();
      }
    });
    form.querySelector(".form-actions").appendChild(smallButton("Close", false, () => host.replaceChildren()));
    await loadRooms();
    host.scrollIntoView({ behavior: "smooth", block: "start" });
  }

  /* ---------- action cell: buttons sit side by side and wrap neatly ---------- */
  function actionCell() {
    const td = document.createElement("td");
    const box = document.createElement("div");
    box.className = "action-button-box";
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
    matches, statusLabel, hasOpenRequest, openRequestsOf, openRequestEntriesOf, handledRequestsOf, cleanRequestText, specialRequestsOf, isRejected, outcomeLabel, lastMonths, shiftDate, dayOf,
    smallButton, askReason, runRpc, invokeConfirmationEmail, loadConfirmationStatuses, emailConfirmation,
    printConfirmation, openEditPanel, decisionButtons, actionCell, addCancelButtons, cleanNote
  };
})();