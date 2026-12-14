// Provides housekeeping housekeeping cleaning behavior and data handling.
// Housekeeping: rooms, cleaning tasks, inspection, guest requests, room reports, history and dashboard numbers.
"use strict";

// Renders the stats view or data.
function renderStats() {
  const tasks = data.tasks.filter((task) => !task.isRequest);
  const today = localDate();
  const todaysTasks = tasks.filter((task) => String(task.date || "").slice(0, 10) === today);
  const waitingInspection = tasks.filter((task) => task.status === "clean");
  const distinctRooms = (rooms) => new Set(rooms.map((room) => String(room.roomId))).size;
  document.getElementById("statTotal").textContent = String(data.rooms.length);
  document.getElementById("statToClean").textContent = String(data.rooms.filter((room) => room.cleaningStatus === "dirty").length);
  document.getElementById("statInProgress").textContent = String(data.rooms.filter((room) => room.cleaningStatus === "cleaning").length);
  document.getElementById("statCleaned").textContent = String(data.rooms.filter((room) => room.cleaningStatus === "inspected").length);
  document.getElementById("statPendingTasks").textContent = String(tasks.filter((task) => task.status === "dirty").length);
  document.getElementById("statInspection").textContent = String(distinctRooms(waitingInspection));
  document.getElementById("statStaffOnDuty").textContent = String(new Set(todaysTasks.map((task) => task.assignedTo).filter(Boolean)).size);
  document.getElementById("reportRooms").textContent = String(data.rooms.length);
  document.getElementById("reportOpenTasks").textContent = String(tasks.filter((task) => ["dirty", "cleaning", "clean"].includes(task.status)).length);
  document.getElementById("reportCompletedTasks").textContent = String(tasks.filter((task) => ["clean", "inspected"].includes(task.status)).length);
  document.getElementById("reportInspectedRooms").textContent = String(data.rooms.filter((room) => room.cleaningStatus === "inspected").length);
  renderTodaySchedule(todaysTasks);
  renderCleaningActivities(tasks);
}

// Handles append activity behavior for this page.
function appendActivity(list, title, detail, time) {
  const item = document.createElement("li");
  const copy = element("div", "hk-activity-copy");
  copy.appendChild(element("strong", "", title));
  copy.appendChild(element("small", "", detail));
  item.append(copy, element("time", "hk-activity-time", displayTime(time)));
  list.appendChild(item);
}

// Renders the today schedule view or data.
function renderTodaySchedule(tasks) {
  const list = document.getElementById("todayScheduleList");
  list.replaceChildren();
  if (!tasks.length) {
    list.appendChild(element("li", "hk-empty-note", "No cleaning tasks are scheduled for today."));
    return;
  }
  tasks.slice().sort((a, b) => String(a.time || "").localeCompare(String(b.time || ""))).slice(0, 6)
    .forEach((task) => appendActivity(
      list,
      `Room ${task.room} · ${task.type}`,
      `${task.staff} · ${cleaningLabel(task.status)}`,
      task.time
    ));
}

// Renders the cleaning activities view or data.
function renderCleaningActivities(tasks) {
  const list = document.getElementById("cleaningActivityList");
  list.replaceChildren();
  const recent = tasks.slice().sort((a, b) => String(b.completedAt || b.time || "").localeCompare(String(a.completedAt || a.time || ""))).slice(0, 6);
  if (!recent.length) {
    list.appendChild(element("li", "hk-empty-note", "No cleaning activity has been recorded."));
    return;
  }
  recent.forEach((task) => appendActivity(
    list,
    `Room ${task.room} · ${cleaningLabel(task.status)}`,
    `${task.type} · ${task.staff}`,
    task.completedAt || task.time
  ));
}

// Renders the inspections view or data.
function renderInspections() {
  const body = document.getElementById("inspectionBody");
  body.replaceChildren();
  const tasks = data.tasks.filter((task) => task.taskType === "cleaning" && task.status === "clean");
  if (!tasks.length) {
    emptyRow(body, 5, "No rooms are waiting for inspection.");
    return;
  }
  tasks.forEach((task) => {
    const row = document.createElement("tr");
    appendCell(row, `Room ${task.room}`);
    appendCell(row, task.roomType);
    appendCell(row, displayDate(task.checkoutDate));
    appendCell(row, task.staff);
    const action = document.createElement("td");
    const button = element("button", "hk-button hk-button-primary hk-button-small", "Checked");
    button.type = "button";
    button.dataset.action = "inspect-task";
    button.dataset.taskId = task.id;
    action.appendChild(button);
    row.appendChild(action);
    body.appendChild(row);
  });
}

// Renders the tasks view or data.
function renderTasks() {
  const body = document.getElementById("tasksBody");
  body.replaceChildren();
  const tasks = data.tasks.filter((task) => !task.isRequest && ["dirty", "cleaning"].includes(task.status));
  if (!tasks.length) {
    emptyRow(body, 9, "No active room cleaning tasks.");
    return;
  }

  tasks.forEach((task) => {
    const row = document.createElement("tr");
    row.dataset.taskId = task.id;
    appendCell(row, task.room);
    appendCell(row, task.roomType);
    appendCell(row, displayDate(task.checkoutDate));
    appendCell(row, task.guest);
    appendCell(row, task.type);
    appendCell(row, task.staff);
    const priorityCell = document.createElement("td");
    priorityCell.appendChild(priorityBadge(task.priority));
    row.appendChild(priorityCell);
    const statusCell = document.createElement("td");
    statusCell.appendChild(cleaningBadge(task.status));
    row.appendChild(statusCell);

    const actionCell = document.createElement("td");
    if (task.status === "dirty" && !task.assignedTo) {
      const button = element("button", "hk-button hk-button-primary hk-button-small", "Accept room");
      button.type = "button";
      button.dataset.action = "update-task";
      button.dataset.taskId = task.id;
      actionCell.appendChild(button);
    } else if (task.status === "dirty" && task.assignedTo) {
      actionCell.appendChild(element("span", "hk-assignment-note", "Assigned to another staff member"));
    } else if (task.status === "cleaning") {
      if (String(task.assignedTo) === String(currentUser.id)) {
        const button = element("button", "hk-button hk-button-primary hk-button-small", "Mark done");
        button.type = "button";
        button.dataset.action = "update-task";
        button.dataset.taskId = task.id;
        actionCell.appendChild(button);
      } else {
        actionCell.appendChild(element("span", "hk-assignment-note", task.assignedTo ? "Cleaning by another housekeeper" : "Not yet assigned"));
      }
    } else {
      actionCell.appendChild(element("span", "", task.status === "clean" ? "Awaiting inspection" : "Complete"));
    }
    row.appendChild(actionCell);
    body.appendChild(row);
  });
}

// Handles room label behavior for this page.
function roomLabel(room) {
  if (["maintenance", "out_of_service", "inactive"].includes(room.status)) return "Under Maintenance";
  if (room.status === "occupied") return "Occupied";
  return cleaningLabel(room.cleaningStatus);
}

// Renders the rooms view or data.
function renderRooms() {
  const grid = document.getElementById("roomGrid");
  grid.replaceChildren();
  document.getElementById("roomCount").textContent = `${data.rooms.length} rooms monitored`;
  data.rooms.forEach((room) => {
    const card = element("article", "room-card");
    const head = element("div", "room-card-head");
    head.append(element("strong", "", `Room ${room.number}`), element("span", "room-type-icon", "⌂"));
    card.appendChild(head);
    card.appendChild(element("p", "", room.type));
    const specialState = ["maintenance", "out_of_service", "inactive"].includes(room.status) || room.status === "occupied";
    card.appendChild(specialState ? statusBadge(roomLabel(room)) : cleaningBadge(room.cleaningStatus));
    if (room.urgentToday) card.appendChild(priorityBadge("Urgent · arriving today"));
    grid.appendChild(card);
  });
}

// Renders the schedule view or data.
function renderSchedule() {
  const body = document.getElementById("scheduleBody");
  body.replaceChildren();
  const tasks = data.tasks.filter((task) => !task.isRequest && ["dirty", "cleaning"].includes(task.status))
    .sort((a, b) => String(a.date || "").localeCompare(String(b.date || "")));
  if (!tasks.length) {
    emptyRow(body, 5, "No active cleaning tasks are scheduled.");
    return;
  }
  tasks.forEach((task) => {
    const row = document.createElement("tr");
    appendCell(row, displayDate(task.date));
    appendCell(row, task.room);
    appendCell(row, task.staff);
    appendCell(row, displayTime(task.time));
    const cell = document.createElement("td");
    cell.appendChild(cleaningBadge(task.status));
    row.appendChild(cell);
    body.appendChild(row);
  });
}

// Renders the requests view or data.
function renderRequests() {
  const body = document.getElementById("requestsBody");
  body.replaceChildren();
  if (!data.requests.length) {
    emptyRow(body, 6, "No special cleaning requests at this time.");
    return;
  }
  [...data.requests].reverse().forEach((request) => {
    const row = document.createElement("tr");
    appendCell(row, request.id);
    appendCell(row, request.room);
    appendCell(row, request.description);
    appendCell(row, displayTime(request.time));
    const statusCell = document.createElement("td");
    statusCell.appendChild(statusBadge(request.status.replaceAll("_", " ").toUpperCase()));
    row.appendChild(statusCell);
    const actionCell = document.createElement("td");
    const nextStatus = request.status === "sent" ? "accepted"
      : request.status === "accepted" && !(request.source === "service" && request.requestType === "room_cleaning") ? "done"
        : null;
    const isWaitingForInspection = request.source === "service" && request.requestType === "room_cleaning" && request.status === "accepted";
    const label = nextStatus === "accepted" ? "Accept"
      : nextStatus === "done" ? "Mark done"
        : isWaitingForInspection ? "Awaiting inspection"
          : request.status === "done" ? "Await receptionist"
            : "Confirmed";
    const button = element("button", "hk-button hk-button-primary hk-button-small", label);
    button.type = "button";
    button.dataset.action = "update-request";
    button.dataset.requestId = request.id;
    button.disabled = !nextStatus;
    actionCell.appendChild(button);
    row.appendChild(actionCell);
    body.appendChild(row);
  });
}

// Renders the reports view or data.
function renderReports() {
  const body = document.getElementById("reportsBody");
  body.replaceChildren();
  if (!data.reports.length) {
    emptyRow(body, 5, "No maintenance or damage reports submitted yet.");
    return;
  }
  data.reports.forEach((report) => {
    const row = document.createElement("tr");
    appendCell(row, report.room);
    appendCell(row, report.category);
    appendCell(row, report.description);
    appendCell(row, displayDate(report.date));
    appendCell(row, report.status.replaceAll("_", " "));
    body.appendChild(row);
  });
}

// Renders the history view or data.
function renderHistory() {
  const body = document.getElementById("historyBody");
  const search = document.getElementById("historySearch").value.trim().toLowerCase();
  const status = document.getElementById("historyFilter").value;
  const type = document.getElementById("historyTypeFilter").value;
  const history = data.history.filter((record) => {
    const matchesSearch = [record.room, record.type, record.staff, record.status]
      .some((value) => String(value || "").toLowerCase().includes(search));
    return matchesSearch && (!status || record.status === status) && (!type || record.type === type);
  }).sort((a, b) => String(b.date || "").localeCompare(String(a.date || "")));

  body.replaceChildren();
  if (!history.length) {
    emptyRow(body, 5, "No completed tasks match your search.");
    return;
  }
  history.forEach((record) => {
    const row = document.createElement("tr");
    appendCell(row, record.room);
    appendCell(row, record.type);
    appendCell(row, record.staff);
    appendCell(row, displayDate(record.date));
    const cell = document.createElement("td");
    cell.appendChild(cleaningBadge(record.status));
    row.appendChild(cell);
    body.appendChild(row);
  });
}

// Renders the all view or data.
function renderAll() {
  renderStats();
  renderTasks();
  renderInspections();
  renderRooms();
  renderSchedule();
  renderRequests();
  renderReports();
  renderHistory();
}

// Updates task state or display.
async function updateTask(button) {
  const task = data.tasks.find((entry) => String(entry.id) === button.dataset.taskId);
  const nextStatus = task?.status === "dirty" ? "cleaning"
    : task?.status === "cleaning" ? "clean"
      : null;
  if (!task || !nextStatus) {
    notify("That cleaning task could not be updated. Refresh and try again.", "error");
    return;
  }
  button.disabled = true;
  try {
    let updated;
    let error;
    if (nextStatus === "cleaning") {
      const result = await sb.rpc("accept_housekeeping_task", { p_task_id: task.id });
      updated = result.data;
      error = result.error;
    } else {
      const result = await sb.rpc("complete_housekeeping_task", { p_task_id: task.id });
      updated = result.data;
      error = result.error;
    }
    if (error) throw error;
    if (!updated) throw new Error("No task was updated. Check your housekeeping access and try again.");
    await loadData();
    notify(nextStatus === "cleaning" ? `Room ${task.room} accepted for cleaning.` : `Room ${task.room} marked done and set to Clean.`);
  } catch (error) {
    const message = String(error?.message || "");
    if (message.includes("Complete the room checklist")) {
      notify("Complete the room checklist for this room before marking it done.", "error");
    } else if (message.includes("Accept and own") || message.includes("assigned")) {
      notify("Another housekeeper is already cleaning this room, or this task is assigned to someone else.", "error");
    } else {
      reportError(error, "Unable to update the cleaning task:");
    }
    button.disabled = false;
  }
}

// Handles inspect task behavior for this page.
async function inspectTask(button) {
  const task = data.tasks.find((entry) => String(entry.id) === button.dataset.taskId);
  if (!task || task.taskType !== "cleaning" || task.status !== "clean") {
    notify("That room is not awaiting inspection. Refresh and try again.", "error");
    return;
  }
  button.disabled = true;
  try {
    const { data: updated, error } = await sb.from("housekeeping_tasks")
      .update({ cleaning_status: "inspected" })
      .eq("id", task.id)
      .select("id")
      .maybeSingle();
    if (error) throw error;
    if (!updated) throw new Error("No task was updated. Check your housekeeping access and try again.");
    await loadData();
    notify(`Room ${task.room} passed inspection and is now Clean. It can be booked.`);
  } catch (error) {
    reportError(error, "Unable to inspect the room:");
    button.disabled = false;
  }
}

// Updates request state or display.
async function updateRequest(button) {
  const request = data.requests.find((entry) => String(entry.id) === button.dataset.requestId);
  const nextStatus = request?.status === "sent" ? "accepted"
    : request?.status === "accepted" && !(request.source === "service" && request.requestType === "room_cleaning") ? "done"
      : null;
  if (!request || !nextStatus) {
    notify("That request could not be updated. Refresh and try again.", "error");
    return;
  }
  button.disabled = true;
  try {
    const result = request.source === "service"
      ? await sb.from("guest_service_requests")
        .update({ status: nextStatus, assigned_to: currentUser.id })
        .eq("id", request.taskId)
        .select("id")
        .maybeSingle()
      : await sb.from("housekeeping_tasks")
        .update({
          request_status: nextStatus,
          status: ({ accepted: "in_progress", done: "done" })[nextStatus],
          assigned_to: currentUser.id
        })
        .eq("id", request.taskId)
        .select("id")
        .maybeSingle();
    const { data: updated, error } = result;
    if (error) throw error;
    if (!updated) throw new Error("No request was updated. Check your housekeeping access and try again.");
    await loadData();
    notify(`Request ${request.id} updated.`);
  } catch (error) {
    reportError(error, "Unable to update the cleaning request:");
    button.disabled = false;
  }
}

// Handles report submit submission or user actions.
async function handleReportSubmit(event) {
  event.preventDefault();
  const form = event.currentTarget;
  const formData = new FormData(form);
  const roomNumber = String(formData.get("room") || "").trim();
  const category = String(formData.get("category") || "");
  const description = String(formData.get("description") || "").trim();
  const date = String(formData.get("date") || "");
  const room = data.rooms.find((entry) => entry.number === roomNumber);
  if (!room || !category || !description || !date) {
    notify("Choose a room and complete all report fields.", "error");
    return;
  }

  try {
    const { error } = await sb.from("maintenance_requests").insert({
      title: `${category} · Housekeeping report`,
      description,
      priority: "normal",
      room_id: room.id,
      reported_by: currentUser.id,
      reported_by_name: currentUser.user_metadata?.full_name || currentUser.email || "Housekeeping staff",
      reported_on: date,
      source: "housekeeping"
    });
    if (error) throw error;
    await loadData();
    form.reset();
    document.getElementById("reportDate").value = localDate();
    notify(`Room ${room.number} report submitted.`);
  } catch (error) {
    reportError(error, "Unable to submit the maintenance report:");
  }
}