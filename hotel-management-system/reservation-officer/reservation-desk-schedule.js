/* Reservation officer calendar and availability pages. */
(function () {
  "use strict";

  const core = window.ReservationDeskCore;
  const { RES_SELECT, shiftDate, guestName, stayOf, contactOf, statusLabel, smallButton } = core;

  const CALENDAR_COLORS = {
    pending: ["#f5dfa8", "Pending"],
    reserved: ["#bfe0c8", "Confirmed"],
    checked_in: ["#a9c9ea", "Checked in"],
    checked_out: ["#dcdfe3", "Checked out"]
  };

  async function renderCalendar(content) {
    const [rooms, reservations] = await Promise.all([
      loadRowsByRole("rooms", "id,room_number,room_types(name)", "room_number"),
      loadRowsByRole("reservations", RES_SELECT, "check_in")
    ]);
    rooms.sort((a, b) => String(a.room_number).localeCompare(String(b.room_number), undefined, { numeric: true }));

    const panel = addPanel(
      content,
      "Booking calendar",
      "Each row is a room and each column is a night. Click a coloured cell for the booking details."
    );
    const start = makeInput("Start date", "orCalStart", "date", false);
    start.input.value = todayLocal();
    const span = makeSelect("Days shown", "orCalSpan", [["14", "14 days"], ["21", "21 days"], ["30", "30 days"]], false);
    const toolbar = document.createElement("div");
    toolbar.className = "toolbar";
    const previous = smallButton("◀ Earlier", false, () => {
      start.input.value = shiftDate(start.input.value || todayLocal(), -Number(span.input.value));
      draw();
    });
    const next = smallButton("Later ▶", false, () => {
      start.input.value = shiftDate(start.input.value || todayLocal(), Number(span.input.value));
      draw();
    });
    const today = smallButton("Today", false, () => {
      start.input.value = todayLocal();
      draw();
    });
    toolbar.append(start.wrapper, span.wrapper, previous, today, next);
    panel.appendChild(toolbar);

    const legend = document.createElement("p");
    legend.className = "muted-note";
    legend.textContent = Object.values(CALENDAR_COLORS).map(([, label]) => label).join(" · ") + " · White = free";
    panel.appendChild(legend);
    const box = document.createElement("div");
    panel.appendChild(box);
    const detail = document.createElement("p");
    detail.className = "muted-note";
    detail.textContent = "Click a coloured cell to see who is staying.";
    panel.appendChild(detail);

    const draw = () => {
      const first = start.input.value || todayLocal();
      const days = Number(span.input.value);
      const dates = Array.from({ length: days }, (_, index) => shiftDate(first, index));
      const last = shiftDate(first, days);

      const byRoomDate = new Map();
      reservations
        .filter((r) => CALENDAR_COLORS[r.status] && r.check_in < last && r.check_out > first)
        .forEach((r) => {
          for (let d = r.check_in; d < r.check_out; d = shiftDate(d, 1)) byRoomDate.set(`${r.room_id}|${d}`, r);
        });

      box.replaceChildren();
      const wrap = document.createElement("div");
      wrap.className = "table-wrap";
      const table = document.createElement("table");
      const head = document.createElement("tr");
      const corner = document.createElement("th");
      corner.textContent = "Room";
      head.appendChild(corner);
      dates.forEach((date) => {
        const th = document.createElement("th");
        th.style.cssText = "text-align:center;font-size:12px;min-width:40px;padding:4px";
        const weekday = new Date(`${date}T00:00:00`).toLocaleDateString(undefined, { weekday: "short" });
        th.textContent = `${weekday} ${date.slice(5)}`;
        head.appendChild(th);
      });
      const thead = document.createElement("thead");
      thead.appendChild(head);
      table.appendChild(thead);

      const body = document.createElement("tbody");
      rooms.forEach((room) => {
        const tr = document.createElement("tr");
        const label = document.createElement("td");
        label.style.whiteSpace = "nowrap";
        label.textContent = `${room.room_number} · ${room.room_types?.name || ""}`;
        tr.appendChild(label);
        dates.forEach((date) => {
          const td = document.createElement("td");
          td.style.cssText = "text-align:center;font-size:11px;padding:4px;border:1px solid #e2e5df;height:30px";
          const r = byRoomDate.get(`${room.id}|${date}`);
          if (r) {
            td.style.background = CALENDAR_COLORS[r.status][0];
            td.style.color = "#17201f";
            td.style.cursor = "pointer";
            td.title = `${guestName(r)} · ${stayOf(r)} · ${statusLabel(r)}`;
            if (date === r.check_in || date === first) td.textContent = guestName(r).slice(0, 6);
            td.addEventListener("click", () => {
              detail.textContent = `${guestName(r)} · Room ${r.rooms?.room_number} · ${stayOf(r)} · ${statusLabel(r)} · ${contactOf(r)}`;
            });
          }
          tr.appendChild(td);
        });
        body.appendChild(tr);
      });
      table.appendChild(body);
      wrap.appendChild(table);
      box.appendChild(wrap);
    };
    [start.input, span.input].forEach((input) => input.addEventListener("change", draw));
    draw();
  }

  /* ---------- room availability ---------- */
  async function renderAvailabilityPage(content) {
    const types = await loadRowsByRole("room_types", "id,name,description,capacity,nightly_rate,active", "name");
    const panel = addPanel(content, "Room availability", "Check which rooms are free for a date range and what they cost for the stay.");
    const checkIn = makeInput("Check-in", "orAvailIn", "date");
    checkIn.input.min = todayLocal();
    checkIn.input.value = dateOffset(1);
    const checkOut = makeInput("Check-out", "orAvailOut", "date");
    checkOut.input.min = dateOffset(1);
    checkOut.input.value = dateOffset(2);
    const type = makeSelect(
      "Room type",
      "orAvailType",
      [["", "All room types"], ...types.filter((item) => item.active).sort((a, b) => a.name.localeCompare(b.name)).map((item) => [item.id, item.name])],
      false
    );
    const toolbar = document.createElement("div");
    toolbar.className = "toolbar";
    toolbar.append(checkIn.wrapper, checkOut.wrapper, type.wrapper);
    panel.appendChild(toolbar);
    const results = document.createElement("div");
    const search = smallButton("Search availability", true, async (button) => {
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
      let readyRooms;
      try {
        readyRooms = await filterRoomsReadyForArrival(data, checkIn.input.value);
      } catch (readinessError) {
        notify(`Unable to check room readiness: ${readinessError.message}`, "error");
        return;
      }
      const nights = Math.round((new Date(`${checkOut.input.value}T00:00:00`) - new Date(`${checkIn.input.value}T00:00:00`)) / 86400000);
      const heading = document.createElement("p");
      heading.className = "muted-note";
      heading.textContent = `${readyRooms.length} room(s) free for ${nights} night(s).`;
      results.appendChild(heading);
      makeTable(results, ["Room", "Type", "Capacity", "Rate / night", "Total for stay"], readyRooms, (room, row) => {
        cell(row, room.room_number);
        cell(row, room.room_type);
        cell(row, `Up to ${room.capacity} guests`);
        cell(row, currency(room.nightly_rate));
        cell(row, currency(Number(room.nightly_rate) * nights));
      });
    });
    panel.appendChild(search);
    panel.appendChild(results);

    const ratesPanel = addPanel(content, "Room types and rates", "Official nightly rates. Only a manager can change them.");
    makeTable(
      ratesPanel,
      ["Room type", "Description", "Capacity", "Nightly rate", "Status"],
      [...types].sort((a, b) => a.name.localeCompare(b.name)),
      (item, row) => {
        cell(row, item.name);
        cell(row, item.description);
        cell(row, `Up to ${item.capacity} guests`);
        cell(row, currency(item.nightly_rate));
        cell(row, item.active ? "Active" : "Inactive");
      }
    );
  }

  /* ---------- reservation requests (bookings awaiting confirmation) ---------- */

  window.ReservationDeskSchedule = { renderCalendar, renderAvailabilityPage };
})();
