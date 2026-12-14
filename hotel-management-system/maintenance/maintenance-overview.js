// Provides maintenance maintenance overview behavior and data handling.
// Maintenance: dashboard numbers, staff, equipment, history, reports and the preventive schedule.
"use strict";

// Adds activity to the interface.
function addActivity(action, title, detail) {
  data.activities.unshift({
    id: `A-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
    action,
    title,
    detail,
    time: new Date().toISOString()
  });
  data.activities = data.activities.slice(0, 12);
}

// Renders the stats view or data.
function renderStats() {
  const requests = data.requests;
  $("statTotal").textContent = String(requests.length);
  $("statPending").textContent = String(requests.filter((request) => ["Pending", "Assigned"].includes(request.status)).length);
  $("statInProgress").textContent = String(requests.filter((request) => request.status === "In Progress").length);
  $("statCompleted").textContent = String(requests.filter((request) => request.status === "Completed").length);
  $("statUrgent").textContent = String(requests.filter((request) =>
    request.priority === "Urgent" && request.status !== "Completed" && request.status !== "Cancelled").length);
}

// Handles append dashboard item behavior for this page.
function appendDashboardItem(list, title, detail, time) {
  const item = document.createElement("li");
  const copy = node("div", "mt-dashboard-list-copy");
  copy.append(node("strong", "", title), node("small", "", detail));
  item.append(copy, node("span", "mt-dashboard-time", time));
  list.appendChild(item);
}

// Renders the dashboard details view or data.
function renderDashboardDetails() {
  const today = localDate(new Date());
  const upcoming = data.schedule.filter((task) => String(task.date || "") >= today)
    .sort((a, b) => String(a.date).localeCompare(String(b.date)));
  $("upcomingPreviewCount").textContent = `${upcoming.length} scheduled`;
  const upcomingList = $("upcomingPreview");
  upcomingList.replaceChildren();
  if (!upcoming.length) {
    upcomingList.appendChild(node("li", "mt-empty-note", "No preventive maintenance is scheduled."));
  } else {
    upcoming.slice(0, 5).forEach((task) => appendDashboardItem(
      upcomingList,
      task.title,
      `${task.type} · ${task.location}`,
      formatDate(task.date)
    ));
  }

  const activeShiftIds = new Set(data.shifts.filter((shift) => !shift.ended_at).map((shift) => String(shift.staff_id)));
  $("staffOnDutyCount").textContent = String(activeShiftIds.size);
  $("maintenanceShiftStatus").textContent = activeShiftIds.has(String(currentUser.id))
    ? "Your Maintenance shift is active."
    : "You are not currently on a recorded Maintenance shift.";
  $("startShiftButton").hidden = activeShiftIds.has(String(currentUser.id));
  $("endShiftButton").hidden = !activeShiftIds.has(String(currentUser.id));
  const active = data.requests.filter(isOpenRequest);
  const equipmentRequests = active.filter((request) => EQUIPMENT_CATEGORIES.has(request.category));
  $("equipmentAttentionCount").textContent = `${equipmentRequests.length} open`;
  const equipmentList = $("equipmentAttentionList");
  equipmentList.replaceChildren();
  if (!equipmentRequests.length) {
    equipmentList.appendChild(node("li", "mt-empty-note", "No open equipment or facility requests."));
  } else {
    equipmentRequests.slice(0, 5).forEach((request) => appendDashboardItem(
      equipmentList,
      request.title,
      `${request.location} · ${request.priority}`,
      request.status
    ));
  }
}

// Renders the maintenance staff view or data.
function renderMaintenanceStaff() {
  const body = $("maintenanceStaffBody");
  body.replaceChildren();
  const assignments = new Map();
  data.requests.filter(isOpenRequest).filter((request) => request.assignedTo).forEach((request) => {
    if (!assignments.has(request.assignedTo)) assignments.set(request.assignedTo, []);
    assignments.get(request.assignedTo).push(request);
  });
  const staff = Array.from(assignments.entries()).sort(([a], [b]) => a.localeCompare(b));
  $("maintenanceStaffCount").textContent = `${staff.length} assigned staff`;
  if (!staff.length) {
    emptyRow(body, 4, "No staff are assigned to open maintenance work.");
    return;
  }
  const priorityRank = { Urgent: 0, High: 1, Medium: 2, Low: 3 };
  staff.forEach(([userId, requests]) => {
    const row = document.createElement("tr");
    appendCell(row, userId === currentUser.id ? currentUserName : "Assigned staff (profile name unavailable)");
    appendCell(row, String(requests.length));
    const highestPriority = requests.slice().sort((a, b) => priorityRank[a.priority] - priorityRank[b.priority])[0].priority;
    appendCell(row, highestPriority);
    const dueDates = requests.map((request) => request.dueDate).filter(Boolean).sort();
    appendCell(row, formatDate(dueDates[0]));
    body.appendChild(row);
  });
}

// Renders the equipment requests view or data.
function renderEquipmentRequests() {
  const body = $("equipmentRequestsBody");
  body.replaceChildren();
  const requests = data.requests.filter(isOpenRequest)
    .filter((request) => EQUIPMENT_CATEGORIES.has(request.category));
  if (!requests.length) {
    emptyRow(body, 5, "No open equipment or facility requests.");
    return;
  }
  requests.forEach((request) => {
    const row = document.createElement("tr");
    appendCell(row, request.title);
    appendCell(row, request.location);
    appendCell(row, request.category);
    const priorityCell = document.createElement("td");
    priorityCell.appendChild(badge(request.priority, "priority"));
    row.appendChild(priorityCell);
    const statusCell = document.createElement("td");
    statusCell.appendChild(badge(request.status, "status"));
    row.appendChild(statusCell);
    body.appendChild(row);
  });
}

// Renders the history view or data.
function renderHistory() {
  const body = $("historyBody");
  body.replaceChildren();
  const term = $("historySearch").value.trim().toLowerCase();
  const completed = data.requests.filter((request) => request.status === "Completed").filter((request) =>
    [request.title, request.room, request.location, request.technician, request.category].join(" ").toLowerCase().includes(term))
    .sort((a, b) => String(b.completedAt || b.dateReported).localeCompare(String(a.completedAt || a.dateReported)));
  if (!completed.length) {
    emptyRow(body, 6, "No completed maintenance records match your search.");
    return;
  }
  completed.forEach((request) => {
    const row = document.createElement("tr");
    appendCell(row, request.title);
    appendCell(row, request.room || "—");
    appendCell(row, request.location);
    appendCell(row, request.technician || "Unassigned");
    appendCell(row, formatDate(request.completedAt || request.dateReported));
    const statusCell = document.createElement("td");
    statusCell.appendChild(badge("Completed", "status"));
    row.appendChild(statusCell);
    body.appendChild(row);
  });
}

// Renders the maintenance room blocks view or data.
function renderMaintenanceRoomBlocks() {
  const body = $("maintenanceRoomBlocksBody");
  body.replaceChildren();
  if (!data.rooms.length) {
    emptyRow(body, 4, "No rooms are available.");
    return;
  }
  data.rooms.forEach((room) => {
    const blocked = room.status === "maintenance";
    const row = document.createElement("tr");
    appendCell(row, `Room ${room.room_number}`);
    appendCell(row, blocked ? "Under Maintenance" : String(room.status || "Available"));
    appendCell(row, String(room.cleaning_status || "dirty").replaceAll("_", " "));
    const actionCell = document.createElement("td");
    const button = node("button", "mt-button mt-button-small", blocked ? "Release room" : "Block room");
    button.type = "button";
    button.dataset.roomBlock = room.id;
    button.dataset.action = blocked ? "release" : "block";
    button.className = `mt-button mt-button-small ${blocked ? "mt-button-primary" : "mt-button-outline"}`;
    actionCell.appendChild(button);
    row.appendChild(actionCell);
    body.appendChild(row);
  });
}

// Updates maintenance room block state or configuration.
async function setMaintenanceRoomBlock(roomId, release) {
  const payload = release
    ? { status: "available", cleaning_status: "dirty", maintenance_released_at: new Date().toISOString() }
    : { status: "maintenance", maintenance_released_at: null };
  const { error } = await sb.from("rooms").update(payload).eq("id", roomId);
  if (error) {
    notify(`Room status could not be updated: ${error.message}`, "error");
    return;
  }
  notify(release ? "Room maintenance block released." : "Room blocked for maintenance.");
  await loadData();
}

// Renders the repeat problems view or data.
function renderRepeatProblems() {
  const body = $("repeatProblemsBody");
  body.replaceChildren();
  const groups = new Map();
  data.requests.forEach((request) => {
    const location = request.location || "Unspecified location";
    const key = `${location}|${request.category || "General"}`;
    if (!groups.has(key)) groups.set(key, { location, category: request.category || "General", count: 0, latest: "" });
    const group = groups.get(key);
    group.count += 1;
    if (String(request.createdAt || "") > String(group.latest || "")) {
      group.latest = request.createdAt || "";
    }
  });
  const repeats = [...groups.values()].filter((group) => group.count >= 2)
    .sort((a, b) => b.count - a.count || b.latest.localeCompare(a.latest));
  if (!repeats.length) {
    emptyRow(body, 4, "No repeated room or equipment problems detected.");
    return;
  }
  repeats.forEach((group) => {
    const row = document.createElement("tr");
    appendCell(row, group.location);
    appendCell(row, group.category);
    appendCell(row, String(group.count));
    appendCell(row, formatDate(group.latest));
    body.appendChild(row);
  });
}

// Handles start maintenance shift behavior for this page.
async function startMaintenanceShift() {
  const active = data.shifts.find((shift) => String(shift.staff_id) === String(currentUser.id) && !shift.ended_at);
  if (active) {
    notify("You already have an active Maintenance shift.", "error");
    return;
  }
  const { error } = await sb.from("maintenance_staff_shifts").insert({ staff_id: currentUser.id, started_at: new Date().toISOString() });
  if (error) {
    notify(`Shift could not be started: ${error.message}`, "error");
    return;
  }
  notify("Maintenance shift started.");
  await loadData();
}

// Handles end maintenance shift behavior for this page.
async function endMaintenanceShift() {
  const active = data.shifts.find((shift) => String(shift.staff_id) === String(currentUser.id) && !shift.ended_at);
  if (!active) {
    notify("You do not have an active Maintenance shift.", "error");
    return;
  }
  const { error } = await sb.from("maintenance_staff_shifts")
    .update({ ended_at: new Date().toISOString() })
    .eq("id", active.id);
  if (error) {
    notify(`Shift could not be ended: ${error.message}`, "error");
    return;
  }
  notify("Maintenance shift ended.");
  await loadData();
}

// Handles matches report behavior for this page.
function matchesReport(request) {
  const from = $("reportFrom").value;
  const to = $("reportTo").value;
  const category = $("reportCategory").value;
  const priority = $("reportPriority").value;
  const status = $("reportStatus").value;
  return (!from || request.dateReported >= from) &&
    (!to || request.dateReported <= to) &&
    (!category || request.category === category) &&
    (!priority || request.priority === priority) &&
    (!status || request.status === status);
}

// Renders the report view or data.
function renderReport() {
  const results = data.requests.filter(matchesReport);
  $("reportCompleted").textContent = String(results.filter((request) => request.status === "Completed").length);
  $("reportPending").textContent = String(results.filter((request) => request.status === "Pending").length);
  $("reportOngoing").textContent = String(results.filter((request) => request.status === "Assigned" || request.status === "In Progress").length);
  $("reportTotal").textContent = String(results.length);
  $("reportCaption").textContent = results.length
    ? `Showing ${results.length} ${results.length === 1 ? "request" : "requests"} reported in the selected range.`
    : "No requests match the selected report filters.";

  const completed = results.filter((request) => request.status === "Completed")
    .sort((a, b) => String(b.completedAt || b.dateReported).localeCompare(String(a.completedAt || a.dateReported)));
  const body = $("reportHistoryBody");
  body.replaceChildren();
  $("reportHistoryCount").textContent = `${completed.length} ${completed.length === 1 ? "record" : "records"}`;
  if (!completed.length) {
    emptyRow(body, 6, "No completed maintenance records match the selected filters.");
    return;
  }
  completed.forEach((request) => {
    const row = document.createElement("tr");
    appendCell(row, request.title);
    appendCell(row, request.location);
    appendCell(row, request.category);
    appendCell(row, request.technician || "Unassigned");
    const priorityCell = document.createElement("td");
    priorityCell.appendChild(badge(request.priority, "priority"));
    row.appendChild(priorityCell);
    appendCell(row, formatDate(request.completedAt || request.dateReported));
    body.appendChild(row);
  });
}

// Downloads report csv data for the user.
function downloadReportCsv() {
  const results = data.requests.filter(matchesReport);
  const columns = ["Repair", "Location", "Room", "Category", "Priority", "Status", "Reported by", "Assigned technician", "Date reported", "Date completed", "Description", "Completion note"];
  const rows = results.map((request) => [
    request.title,
    request.location,
    request.room || "",
    request.category,
    request.priority,
    request.status,
    request.reportedBy,
    request.technician || "Unassigned",
    request.dateReported,
    request.completedAt ? formatDate(request.completedAt) : "",
    request.description,
    request.completionNote || ""
  ]);
  const escapeCsv = (value) => `"${String(value ?? "").replaceAll('"', '""')}"`;
  const csv = [columns, ...rows].map((row) => row.map(escapeCsv).join(",")).join("\r\n");
  const blob = new Blob(["\uFEFF", csv], { type: "text/csv;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = `lunara-maintenance-report-${localDate(new Date())}.csv`;
  document.body.appendChild(link);
  link.click();
  link.remove();
  URL.revokeObjectURL(url);
}

// Renders the activities view or data.
function renderActivities() {
  const list = $("activityList");
  list.replaceChildren();
  if (!data.activities.length) {
    list.appendChild(node("li", "empty-row", "No recent maintenance activity."));
    return;
  }
  data.activities.slice(0, 8).forEach((activity) => {
    const item = document.createElement("li");
    item.appendChild(node("span", "mt-activity-dot"));
    const text = document.createElement("div");
    text.className = "mt-activity-text";
    const actionLabel = {
      reported: "New request reported",
      edited: "Request details updated",
      assigned: "Work order assigned",
      status: "Work order status updated",
      completed: "Maintenance completed",
      deleted: "Request deleted",
      scheduled: "Maintenance scheduled",
      unscheduled: "Scheduled maintenance removed"
    }[activity.action] || "Maintenance activity";
    text.appendChild(node("strong", "", actionLabel));
    text.appendChild(document.createTextNode(` · ${activity.title}${activity.detail ? ` — ${activity.detail}` : ""}`));
    item.appendChild(text);
    item.appendChild(node("time", "mt-activity-time", formatDateTime(activity.time)));
    list.appendChild(item);
  });
}

// Renders the schedule view or data.
function renderSchedule() {
  const list = $("scheduleList");
  list.replaceChildren();
  const upcoming = data.schedule.slice().sort((a, b) => String(a.date).localeCompare(String(b.date)));
  if (!upcoming.length) {
    list.appendChild(node("p", "empty-row", "No upcoming maintenance is scheduled."));
    return;
  }
  upcoming.forEach((task) => {
    const card = node("article", "mt-schedule-card");
    const remove = node("button", "mt-icon-button delete", "Remove");
    remove.type = "button";
    remove.dataset.scheduleDelete = task.id;
    remove.setAttribute("aria-label", `Delete scheduled task: ${task.title}`);
    card.appendChild(remove);
    card.appendChild(node("span", "mt-schedule-type", task.type));
    card.appendChild(node("h3", "", task.title));
    card.appendChild(node("p", "mt-schedule-date", formatDate(task.date)));
    card.appendChild(node("p", "", task.location));
    card.appendChild(node("p", "", `Technician: ${task.technician || "Unassigned"}`));
    list.appendChild(card);
  });
}

// Opens or closes the schedule form interface element.
function openScheduleForm(show) {
  const form = $("scheduleForm");
  form.hidden = !show;
  if (show) {
    form.reset();
    $("scheduleDate").value = today;
    $("scheduleDate").min = today;
    $("scheduleTitleInput").focus();
  }
}

// Handles schedule submit submission or user actions.
async function handleScheduleSubmit(event) {
  event.preventDefault();
  const formData = new FormData(event.currentTarget);
  const task = {
    title: String(formData.get("title")).trim(),
    type: String(formData.get("type")),
    location: String(formData.get("location")).trim(),
    technician: String(formData.get("technician") || "").trim(),
    date: String(formData.get("date"))
  };
  const { error } = await sb.from("maintenance_schedule").insert({
    title: task.title,
    task_type: task.type,
    location: task.location,
    technician: task.technician || null,
    scheduled_for: task.date,
    created_by: currentUser.id
  });
  if (error) return notify(`Schedule could not be saved: ${error.message}`, "error");
  addActivity("scheduled", task.title, `${task.location} · ${formatDate(task.date)}`);
  openScheduleForm(false);
  await loadData();
  notify("Maintenance added to the shared schedule.");
}

// Removes or cancels schedule.
async function removeSchedule(id) {
  const task = data.schedule.find((item) => item.id === id);
  if (!task || !window.confirm(`Remove "${task.title}" from the maintenance schedule?`)) return;
  const { error } = await sb.from("maintenance_schedule").delete().eq("id", id);
  if (error) return notify(`Schedule item could not be removed: ${error.message}`, "error");
  addActivity("unscheduled", task.title, task.location);
  await loadData();
  notify("Scheduled maintenance removed.");
}