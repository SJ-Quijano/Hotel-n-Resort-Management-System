/* Reservation officer requests, changes, cancellations and reports. */
(function () {
  "use strict";

  const core = window.ReservationDeskCore;
  const { RES_SELECT, guestName, roomLabel, contactOf, stayOf, guestCountOf, statusLabel, hasOpenRequest,
    openRequestsOf, isRejected, outcomeLabel, shiftDate, dayOf, smallButton, askReason, runRpc,
    openEditPanel, decisionButtons, matches, emailConfirmation, lastMonths } = core;

  // Saves a CSV file that opens correctly in Excel.
  function downloadCsv(name, headers, rows) {
    const clean = (value) => {
      let text = String(value ?? "");
      if (/^[=+\-@]/.test(text)) text = `'${text}`; // stops spreadsheet formulas
      return `"${text.replace(/"/g, '""')}"`;
    };
    const text = [headers, ...rows].map((line) => line.map(clean).join(",")).join("\r\n");
    const url = URL.createObjectURL(new Blob(["\ufeff" + text], { type: "text/csv;charset=utf-8" }));
    const link = document.createElement("a");
    link.href = url;
    link.download = name;
    document.body.appendChild(link);
    link.click();
    link.remove();
    URL.revokeObjectURL(url);
  }


  async function renderRequests(content) {
    const reservations = await loadRowsByRole("reservations", RES_SELECT, "created_at");
    const editHost = document.createElement("div");
    content.appendChild(editHost);

    const pending = reservations
      .filter((r) => r.status === "pending")
      .sort((a, b) => String(a.created_at).localeCompare(String(b.created_at)));
    const panel = addPanel(
      content,
      "Bookings awaiting confirmation",
      `${pending.length} online booking(s) need a decision, oldest first. Confirm or reject each one, or edit it first.`
    );
    makeTable(panel, ["Guest", "Contact", "Room", "Stay", "Guests", "Special requests", "Booked", "Decision"], pending, (r, row) => {
      cell(row, guestName(r));
      cell(row, contactOf(r));
      cell(row, roomLabel(r));
      cell(row, stayOf(r));
      cell(row, guestCountOf(r));
      cell(row, r.special_requests);
      cell(row, r.created_at ? new Date(r.created_at).toLocaleString() : "—");
      row.appendChild(decisionButtons(r, "Reservation Requests", () => openEditPanel(editHost, r, "Reservation Requests")));
    });
  }

  /* ---------- booking changes (guest requests to change a booking) ---------- */
  async function renderChanges(content) {
    const reservations = await loadRowsByRole("reservations", RES_SELECT, "created_at");
    const editHost = document.createElement("div");
    content.appendChild(editHost);

    const open = reservations.filter(hasOpenRequest);
    const openPanel = addPanel(
      content,
      "Open change requests",
      `${open.length} request(s) to change dates, room type or guest count. Edit the reservation if needed, then mark the request as handled.`
    );
    makeTable(
      openPanel,
      ["Guest", "Contact", "Current room", "Current stay", "Guests", "Status", "Request", "Actions"],
      open,
      (r, row) => {
        cell(row, guestName(r));
        cell(row, contactOf(r));
        cell(row, roomLabel(r));
        cell(row, stayOf(r));
        cell(row, guestCountOf(r));
        cell(row, statusLabel(r));
        cell(row, openRequestsOf(r).join("\n"));
        const td = document.createElement("td");
        td.appendChild(smallButton("Edit reservation", false, () => openEditPanel(editHost, r, "Booking Changes")));
        td.appendChild(
          smallButton("Mark handled", true, async () => {
            const note = await askReason("How was this request handled? (for example: dates moved to 12-14 Dec)");
            if (!note) return;
            await runRpc("resolve_change_request", { p_reservation_id: r.id, p_note: note }, "Request marked as handled.", "Booking Changes");
          })
        );
        row.appendChild(td);
      }
    );

    const handled = reservations.filter((r) => String(r.special_requests || "").includes("[Request handled "));
    const handledLines = (r) =>
      String(r.special_requests || "")
        .split("\n")
        .filter((line) => line.startsWith("[Change request handled ") || line.startsWith("[Request handled "));
    const handledPanel = addPanel(content, "Handled change requests", "The record of requests that were dealt with, and what was done.");
    makeTable(handledPanel, ["Guest", "Stay", "Status", "Request and outcome"], handled, (r, row) => {
      cell(row, guestName(r));
      cell(row, stayOf(r));
      cell(row, statusLabel(r));
      cell(row, handledLines(r).join("\n"));
    });
  }

  /* ---------- cancellation records ---------- */
  async function renderCancellations(content) {
    const all = await loadRowsByRole("reservations", RES_SELECT, "updated_at");
    const closed = all.filter((r) => r.status === "cancelled" || r.status === "no_show");
    const cancelledCount = closed.filter((r) => r.status === "cancelled" && !isRejected(r)).length;
    const rejectedCount = closed.filter(isRejected).length;
    const noShowCount = closed.filter((r) => r.status === "no_show").length;

    const panel = addPanel(
      content,
      "Cancellation records",
      "Cancelled and rejected bookings and no-shows, with the reason that was recorded. Cancellations made by the guest online have no reason."
    );
    const stats = document.createElement("div");
    stats.className = "stat-grid";
    addOverviewStat(stats, "Cancelled", cancelledCount, "Cancelled by guest or staff");
    addOverviewStat(stats, "Rejected", rejectedCount, "Declined before confirmation");
    addOverviewStat(stats, "No-shows", noShowCount, "Confirmed but did not arrive");
    panel.appendChild(stats);

    const outcome = makeSelect(
      "Outcome",
      "orCancelOutcome",
      [["all", "All outcomes"], ["cancelled", "Cancelled"], ["rejected", "Rejected"], ["no_show", "No-show"]],
      false
    );
    const from = makeInput("Check-in from", "orCancelFrom", "date", false);
    const to = makeInput("Check-in to", "orCancelTo", "date", false);
    const search = makeInput("Search guest, phone or room", "orCancelSearch", "search", false);
    const toolbar = document.createElement("div");
    toolbar.className = "toolbar";
    toolbar.append(outcome.wrapper, from.wrapper, to.wrapper, search.wrapper);
    panel.appendChild(toolbar);
    const box = document.createElement("div");
    panel.appendChild(box);

    const reasonOf = (r) =>
      String(r.status_note || "").replace(/^(Cancelled|Rejected):\s*/, "") ||
      (r.status === "no_show" ? "Guest did not arrive" : "No reason recorded");

    const draw = () => {
      const query = search.input.value.trim().toLowerCase();
      box.replaceChildren();
      const shown = closed.filter(
        (r) =>
          (outcome.input.value === "all" ||
            (outcome.input.value === "no_show" && r.status === "no_show") ||
            (outcome.input.value === "rejected" && isRejected(r)) ||
            (outcome.input.value === "cancelled" && r.status === "cancelled" && !isRejected(r))) &&
          (!from.input.value || r.check_in >= from.input.value) &&
          (!to.input.value || r.check_in <= to.input.value) &&
          matches(query, [guestName(r), r.guests?.phone, r.guests?.email, r.rooms?.room_number])
      );
      makeTable(
        box,
        ["Reference", "Guest", "Contact", "Room", "Stay", "Outcome", "Reason", "Booked", "Closed"],
        shown,
        (r, row) => {
          cell(row, String(r.id).slice(0, 8).toUpperCase());
          cell(row, guestName(r));
          cell(row, contactOf(r));
          cell(row, roomLabel(r));
          cell(row, stayOf(r));
          cell(row, outcomeLabel(r));
          cell(row, reasonOf(r));
          cell(row, r.created_at ? new Date(r.created_at).toLocaleDateString() : "—");
          cell(row, r.updated_at ? new Date(r.updated_at).toLocaleString() : "—");
        }
      );
    };
    [outcome.input, from.input, to.input].forEach((input) => input.addEventListener("change", draw));
    search.input.addEventListener("input", draw);
    draw();
  }

  /* ---------- reservation reports (counts only, no money) ---------- */
  async function renderReports(content) {
    const [reservations, rooms] = await Promise.all([
      loadRowsByRole("reservations", RES_SELECT, "created_at"),
      loadRowsByRole("rooms", "id,status", "room_number")
    ]);
    const count = (test) => reservations.filter(test).length;
    const total = reservations.length;
    const cancelled = count((r) => r.status === "cancelled" && !isRejected(r));
    const rejected = count(isRejected);
    const noShows = count((r) => r.status === "no_show");
    const lost = cancelled + rejected + noShows;
    const rate = total ? ((lost / total) * 100).toFixed(1) : "0.0";

    const totalsPanel = addPanel(
      content,
      "Booking totals",
      "View all bookings grouped by status. "
    );
    const totalStats = document.createElement("div");
    totalStats.className = "stat-grid";
    addOverviewStat(totalStats, "Total bookings", total);
    addOverviewStat(totalStats, "Pending", count((r) => r.status === "pending"), "Awaiting confirmation");
    addOverviewStat(totalStats, "Confirmed", count((r) => r.status === "reserved"), "Not yet arrived");
    addOverviewStat(totalStats, "In house", count((r) => r.status === "checked_in"));
    addOverviewStat(totalStats, "Completed", count((r) => r.status === "checked_out"));
    addOverviewStat(totalStats, "Cancelled", cancelled);
    addOverviewStat(totalStats, "Rejected", rejected);
    addOverviewStat(totalStats, "No-shows", noShows);
    totalsPanel.appendChild(totalStats);



    const addExport = (panel, fileName, headers, rows) => {
      const button = smallButton("Export CSV", false, () => downloadCsv(`${fileName}-${todayLocal()}.csv`, headers, rows()));
      button.style.marginTop = "14px";
      panel.appendChild(button);
    };

    const months = lastMonths(6);
    const receivedByMonth = new Map(months.map((m) => [m.key, 0]));
    reservations.forEach((r) => {
      if (!r.created_at) return;
      const key = dayOf(r.created_at).slice(0, 7);
      if (receivedByMonth.has(key)) receivedByMonth.set(key, receivedByMonth.get(key) + 1);
    });
    const monthPanel = addPanel(content, "Bookings received per month", "New bookings by the month they were made, over the last 6 months.");
    addOverviewBarChart(monthPanel, months.map((m) => ({ label: m.label, value: receivedByMonth.get(m.key) })));
    addExport(monthPanel, "bookings-received-per-month", ["Month", "Bookings received"],
      () => months.map((m) => [m.label, receivedByMonth.get(m.key)]));

    const today = todayLocal();
    const usableRooms = rooms.filter((room) => !["inactive", "out_of_service"].includes(room.status)).length;
    const days = Array.from({ length: 14 }, (_, index) => shiftDate(today, index));
    const occupiedBy = new Map(days.map((d) => [d, new Set()]));
    reservations
      .filter((r) => ["pending", "reserved", "checked_in"].includes(r.status))
      .forEach((r) => {
        days.forEach((d) => {
          if (r.check_in <= d && d < r.check_out) occupiedBy.get(d).add(r.room_id);
        });
      });
    const forecastPanel = addPanel(
      content,
      "Occupancy forecast, next 14 days",
      `Share of the ${usableRooms} usable room(s) booked each night, including pending bookings. Bars are scaled to the busiest night.`
    );
    addOverviewBarChart(
      forecastPanel,
      days.map((d) => ({
        label: `${new Date(`${d}T00:00:00`).toLocaleDateString(undefined, { weekday: "short" })} ${d.slice(5)}`,
        value: usableRooms ? Math.round((occupiedBy.get(d).size / usableRooms) * 100) : 0
      })),
      (value) => `${value}%`
    );
    addExport(forecastPanel, "occupancy-forecast", ["Date", "Rooms booked", "Usable rooms", "Occupancy"],
      () => days.map((d) => [
        d,
        occupiedBy.get(d).size,
        usableRooms,
        `${usableRooms ? Math.round((occupiedBy.get(d).size / usableRooms) * 100) : 0}%`
      ]));

    const cancelPanel = addPanel(
      content,
      "Cancellation statistics",
      "Cancelled, rejected and no-show bookings as a share of all bookings."
    );
    const cancelStats = document.createElement("div");
    cancelStats.className = "stat-grid";
    addOverviewStat(cancelStats, "Cancellation rate", `${rate}%`, `${lost} of ${total} bookings`);
    addOverviewStat(cancelStats, "Cancelled", cancelled);
    addOverviewStat(cancelStats, "Rejected", rejected);
    addOverviewStat(cancelStats, "No-shows", noShows);
    cancelPanel.appendChild(cancelStats);
    const closedByMonth = new Map(months.map((m) => [m.key, 0]));
    reservations
      .filter((r) => ["cancelled", "no_show"].includes(r.status) && r.updated_at)
      .forEach((r) => {
        const key = dayOf(r.updated_at).slice(0, 7);
        if (closedByMonth.has(key)) closedByMonth.set(key, closedByMonth.get(key) + 1);
      });
    const closedPanel = addPanel(cancelPanel, "Closed per month", "Bookings cancelled, rejected or marked no-show, by the month it happened (approximate).");
    addOverviewBarChart(closedPanel, months.map((m) => ({ label: m.label, value: closedByMonth.get(m.key) })));
    addExport(cancelPanel, "cancellation-statistics", ["Section", "Item", "Value"], () => [
      ["Summary", "Cancellation rate", `${rate}%`],
      ["Summary", "Total bookings", total],
      ["Summary", "Cancelled", cancelled],
      ["Summary", "Rejected", rejected],
      ["Summary", "No-shows", noShows],
      ...months.map((m) => ["Closed per month", m.label, closedByMonth.get(m.key)])
    ]);
  }

  /* ---------- routing used by front-desk.js / dashboard.js ---------- */

  window.ReservationDeskRecords = {
    renderRequests, renderChanges, renderCancellations, renderReports
  };
})();