// Maintenance: dashboard numbers, staff, equipment, history, reports and the preventive schedule.
"use strict";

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

function renderStats() {
  const requests = data.requests;
  $("statTotal").textContent = String(requests.length);
  $("statPending").textContent = String(requests.filter((request) => ["Pending", "Assigned"].includes(request.status)).length);
  $("statInProgress").textContent = String(requests.filter((request) => request.status === "In Progress").length);
  $("statCompleted").textContent = String(requests.filter((request) => request.status === "Completed").length);
  $("statUrgent").textContent = String(requests.filter((request) =>
    request.priority === "Urgent" && request.status !== "Completed" && request.status !== "Cancelled").length);
}

function appendDashboardItem(list, title, detail, time) {
  const item = document.createElement("li");
  const copy = node("div", "mt-dashboard-list-copy");
  copy.append(node("strong", "", title), node("small", "", detail));
  item.append(copy, node("span", "mt-dashboard-time", time));
  list.appendChild(item);
}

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

  const active = data.requests.filter(isOpenRequest);
  const staffIds = new Set(active.map((request) => request.assignedTo).filter(Boolean));
  $("staffOnDutyCount").textContent = String(staffIds.size);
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

function renderHistory() {
  const body = $("historyBody");
  body.replaceChildren();
  const term = $("historySearch").value.trim().toLowerCase();
  const completed = data.requests.filter((request) => request.status === "Completed").filter((request) =>
    [request.title, request.location, request.technician, request.category].join(" ").toLowerCase().includes(term))
    .sort((a, b) => String(b.completedAt || b.dateReported).localeCompare(String(a.completedAt || a.dateReported)));
  if (!completed.length) {
    emptyRow(body, 5, "No completed maintenance records match your search.");
    return;
  }
  completed.forEach((request) => {
    const row = document.createElement("tr");
    appendCell(row, request.title);
    appendCell(row, request.location);
    appendCell(row, request.technician || "Unassigned");
    appendCell(row, formatDate(request.completedAt || request.dateReported));
    const statusCell = document.createElement("td");
    statusCell.appendChild(badge("Completed", "status"));
    row.appendChild(statusCell);
    body.appendChild(row);
  });
}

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

function renderReport() {
  const results = data.requests.filter(matchesReport);
  $("reportCompleted").textContent = String(results.filter((request) => request.status === "Completed").length);
  $("reportPending").textContent = String(results.filter((request) => request.status === "Pending").length);
  $("reportOngoing").textContent = String(results.filter((request) => request.status === "Assigned" || request.status === "In Progress").length);
  $("reportTotal").textContent = String(results.length);
  $("reportCaption").textContent = results.length
    ? `Showing ${results.length} ${results.length === 1 ? "request" : "requests"} reported in the selected range.`
    : "No requests match the selected report filters.";
}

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

function readData() {
  try {
    const saved = localStorage.getItem(STORAGE_KEY);
    const parsed = saved ? JSON.parse(saved) : {};
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
      throw new Error("Saved maintenance schedule has an unexpected format.");
    }
    data.schedule = Array.isArray(parsed.schedule)
      ? parsed.schedule.filter((task) => !LEGACY_SAMPLE_SCHEDULE_IDS.has(task.id))
      : [];
    storageWarning = "";
  } catch (error) {
    data.schedule = [];
    storageWarning = `Saved maintenance schedule could not be loaded: ${error.message}`;
    console.error("Unable to load the maintenance schedule:", error);
  }
}

function saveData() {
  try {
    const saved = localStorage.getItem(STORAGE_KEY);
    const stored = saved ? JSON.parse(saved) : {};
    if (!stored || typeof stored !== "object" || Array.isArray(stored)) {
      throw new Error("Saved maintenance data has an unexpected format.");
    }
    stored.schedule = data.schedule;
    localStorage.setItem(STORAGE_KEY, JSON.stringify(stored));
    storageWarning = "";
    updateStorageNotice();
    return true;
  } catch (error) {
    storageWarning = `Schedule changes could not be saved in this browser: ${error.message}`;
    console.error("Unable to save the maintenance schedule:", error);
    updateStorageNotice();
    return false;
  }
}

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

function handleScheduleSubmit(event) {
  event.preventDefault();
  const formData = new FormData(event.currentTarget);
  const task = {
    id: `MS-${Date.now().toString().slice(-8)}`,
    title: String(formData.get("title")).trim(),
    type: String(formData.get("type")),
    location: String(formData.get("location")).trim(),
    technician: String(formData.get("technician") || "").trim(),
    date: String(formData.get("date"))
  };
  data.schedule.push(task);
  addActivity("scheduled", task.title, `${task.location} · ${formatDate(task.date)}`);
  const saved = saveData();
  renderAll();
  openScheduleForm(false);
  notify(saved ? "Maintenance added to the schedule." : "Schedule updated, but this browser could not save it.", saved ? "" : "error");
}

function removeSchedule(id) {
  const task = data.schedule.find((item) => item.id === id);
  if (!task || !window.confirm(`Remove "${task.title}" from the maintenance schedule?`)) return;
  data.schedule = data.schedule.filter((item) => item.id !== id);
  addActivity("unscheduled", task.title, task.location);
  const saved = saveData();
  renderAll();
  notify(saved ? "Scheduled maintenance removed." : "Schedule changed, but this browser could not save it.", saved ? "" : "error");
}