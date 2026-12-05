(() => {
  "use strict";

  const STORAGE_KEY = "lunara.maintenance.records.v1";
  const CATEGORIES = [
    "Air Conditioning",
    "Electrical Problems",
    "Plumbing and Water Leakage",
    "Furniture Damage",
    "Appliance Problems",
    "Swimming Pool Maintenance",
    "Garden and Landscaping",
    "General Facility Repairs"
  ];
  const PRIORITIES = ["Low", "Medium", "High", "Urgent"];
  const STATUSES = ["Pending", "Assigned", "In Progress", "Completed", "Cancelled"];

  const today = localDate(new Date());
  const seed = {
    requests: [
      {
        id: "MR-2601", title: "Guest room AC not cooling", description: "The air conditioning unit runs but does not cool the room. Guest has been moved temporarily.",
        location: "East Wing, Room 204", room: "204", category: "Air Conditioning", priority: "Urgent",
        dateReported: dateOffset(-1), reportedBy: "Front Desk", technician: "Marco Santos", dueDate: today,
        status: "In Progress", completedAt: ""
      },
      {
        id: "MR-2602", title: "Leaking tap under vanity", description: "Slow water leak from the cold-water connection; cabinet base is damp.",
        location: "West Wing, Room 118", room: "118", category: "Plumbing and Water Leakage", priority: "High",
        dateReported: today, reportedBy: "Elena Cruz", technician: "Ana Reyes", dueDate: dateOffset(1),
        status: "Assigned", completedAt: ""
      },
      {
        id: "MR-2603", title: "Pool pump vibration check", description: "Inspect pump vibration and confirm the equipment room mounts are secure.",
        location: "Main pool plant room", room: "", category: "Swimming Pool Maintenance", priority: "Medium",
        dateReported: dateOffset(-1), reportedBy: "Pool Operations", technician: "Luis Mendoza", dueDate: dateOffset(2),
        status: "Assigned", completedAt: ""
      },
      {
        id: "MR-2604", title: "Loose wardrobe hinge", description: "The upper hinge is loose and the wardrobe door does not close evenly.",
        location: "Garden Villa, Room 302", room: "302", category: "Furniture Damage", priority: "Low",
        dateReported: dateOffset(-3), reportedBy: "Housekeeping", technician: "Ana Reyes", dueDate: dateOffset(-1),
        status: "Completed", completedAt: dateOffset(-1)
      },
      {
        id: "MR-2605", title: "Garden pathway lighting out", description: "Two pathway lights are not illuminating after dusk; check the circuit and fixtures.",
        location: "North garden walkway", room: "", category: "Electrical Problems", priority: "High",
        dateReported: dateOffset(-2), reportedBy: "Security", technician: "", dueDate: "",
        status: "Pending", completedAt: ""
      },
      {
        id: "MR-2606", title: "Replace minibar refrigerator", description: "The minibar refrigerator is not maintaining temperature. Replacement unit installed and tested.",
        location: "Ocean Suite, Room 401", room: "401", category: "Appliance Problems", priority: "Medium",
        dateReported: dateOffset(-6), reportedBy: "Front Desk", technician: "Marco Santos", dueDate: dateOffset(-4),
        status: "Completed", completedAt: dateOffset(-4)
      }
    ],
    schedule: [
      { id: "MS-2601", title: "Quarterly pool pump inspection", type: "Inspection", location: "Main pool plant room", technician: "Luis Mendoza", date: dateOffset(2) },
      { id: "MS-2602", title: "Preventive AC filter service", type: "Preventive maintenance", location: "East Wing", technician: "Marco Santos", date: dateOffset(4) },
      { id: "MS-2603", title: "Garden irrigation line check", type: "Inspection", location: "North garden", technician: "", date: dateOffset(7) }
    ],
    activities: [
      { id: "A-1", action: "completed", title: "Wardrobe hinge repair", detail: "Garden Villa, Room 302", time: dateOffsetTime(-1, 15) },
      { id: "A-2", action: "assigned", title: "Leaking tap under vanity", detail: "Assigned to Ana Reyes", time: dateOffsetTime(0, -55) },
      { id: "A-3", action: "reported", title: "Garden pathway lighting out", detail: "North garden walkway", time: dateOffsetTime(0, -125) }
    ]
  };

  let data;
  let storageWarning = "";
  let toastTimer;
  let viewedRequestId = "";
  const $ = (id) => document.getElementById(id);

  function localDate(date) {
    const year = date.getFullYear();
    const month = String(date.getMonth() + 1).padStart(2, "0");
    const day = String(date.getDate()).padStart(2, "0");
    return `${year}-${month}-${day}`;
  }

  function dateOffset(days) {
    const date = new Date();
    date.setDate(date.getDate() + days);
    return localDate(date);
  }

  function dateOffsetTime(days, minutes) {
    const date = new Date();
    date.setDate(date.getDate() + days);
    date.setMinutes(date.getMinutes() + minutes);
    return date.toISOString();
  }

  function clone(value) {
    return JSON.parse(JSON.stringify(value));
  }

  function readData() {
    try {
      const saved = localStorage.getItem(STORAGE_KEY);
      if (!saved) {
        data = clone(seed);
        saveData();
        return;
      }
      const parsed = JSON.parse(saved);
      if (!parsed || !Array.isArray(parsed.requests) || !Array.isArray(parsed.schedule)) {
        throw new Error("Saved maintenance data has an unexpected format.");
      }
      data = {
        requests: parsed.requests,
        schedule: parsed.schedule,
        activities: Array.isArray(parsed.activities) ? parsed.activities : []
      };
    } catch (error) {
      data = clone(seed);
      storageWarning = error instanceof SyntaxError
        ? "Saved maintenance data could not be read. Sample records are shown; new changes may replace the unreadable data."
        : `Maintenance data could not be loaded: ${error.message}`;
      console.error("Unable to load maintenance data:", error);
    }
  }

  function saveData() {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(data));
      storageWarning = "";
      updateStorageNotice();
      return true;
    } catch (error) {
      storageWarning = "Changes are visible on this page, but could not be saved in this browser. Check browser storage settings and try again.";
      console.error("Unable to save maintenance data:", error);
      updateStorageNotice();
      return false;
    }
  }

  function updateStorageNotice() {
    const notice = $("storageNotice");
    notice.textContent = storageWarning;
    notice.hidden = !storageWarning;
  }

  function notify(message, type) {
    const toast = $("toast");
    toast.textContent = message;
    toast.className = `mt-toast visible${type === "error" ? " error" : ""}`;
    window.clearTimeout(toastTimer);
    toastTimer = window.setTimeout(() => { toast.className = "mt-toast"; }, 4000);
  }

  function node(tag, className, text) {
    const element = document.createElement(tag);
    if (className) element.className = className;
    if (text !== undefined) element.textContent = text;
    return element;
  }

  function appendCell(row, value, className) {
    const cell = node("td", className || "", value || "—");
    row.appendChild(cell);
    return cell;
  }

  function emptyRow(body, columns, message) {
    const row = document.createElement("tr");
    const cell = node("td", "empty-row", message);
    cell.colSpan = columns;
    row.appendChild(cell);
    body.appendChild(row);
  }

  function normalized(value) {
    return String(value || "").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
  }

  function badge(text, kind) {
    return node("span", `mt-pill ${kind}-${normalized(text)}`, text);
  }

  function formatDate(value) {
    if (!value) return "—";
    const parts = value.split("-").map(Number);
    if (parts.length !== 3 || parts.some(Number.isNaN)) return value;
    return new Intl.DateTimeFormat(undefined, { month: "short", day: "numeric", year: "numeric" })
      .format(new Date(parts[0], parts[1] - 1, parts[2]));
  }

  function formatDateTime(value) {
    const date = new Date(value);
    return Number.isNaN(date.getTime())
      ? "Recently"
      : new Intl.DateTimeFormat(undefined, { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" }).format(date);
  }

  function populateSelect(select, options, placeholder) {
    select.replaceChildren();
    if (placeholder) {
      const option = node("option", "", placeholder);
      option.value = "";
      select.appendChild(option);
    }
    options.forEach((value) => {
      const option = node("option", "", value);
      option.value = value;
      select.appendChild(option);
    });
  }

  function initializeSelects() {
    populateSelect($("requestCategory"), CATEGORIES, "Choose a category");
    populateSelect($("requestPriority"), PRIORITIES, "");
    populateSelect($("requestStatus"), STATUSES, "");
    populateSelect($("requestStatusFilter"), STATUSES, "All statuses");
    populateSelect($("requestCategoryFilter"), CATEGORIES, "All categories");
    populateSelect($("requestPriorityFilter"), PRIORITIES, "All priorities");
    populateSelect($("reportCategory"), CATEGORIES, "All categories");
    populateSelect($("reportPriority"), PRIORITIES, "All priorities");
    populateSelect($("reportStatus"), STATUSES, "All statuses");
  }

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
    $("statPending").textContent = String(requests.filter((request) => request.status === "Pending").length);
    $("statInProgress").textContent = String(requests.filter((request) => request.status === "In Progress").length);
    $("statCompleted").textContent = String(requests.filter((request) => request.status === "Completed").length);
    $("statUrgent").textContent = String(requests.filter((request) =>
      request.priority === "Urgent" && request.status !== "Completed" && request.status !== "Cancelled").length);
  }

  function getRequestMatches() {
    const term = $("requestSearch").value.trim().toLowerCase();
    const status = $("requestStatusFilter").value;
    const category = $("requestCategoryFilter").value;
    const priority = $("requestPriorityFilter").value;
    return data.requests.filter((request) => {
      const searchable = [request.id, request.title, request.description, request.location, request.room, request.reportedBy, request.technician].join(" ").toLowerCase();
      return (!term || searchable.includes(term)) &&
        (!status || request.status === status) &&
        (!category || request.category === category) &&
        (!priority || request.priority === priority);
    }).sort((a, b) => String(b.dateReported).localeCompare(String(a.dateReported)));
  }

  function renderRequests() {
    const body = $("requestsBody");
    body.replaceChildren();
    const requests = getRequestMatches();
    if (!requests.length) {
      emptyRow(body, 8, "No maintenance requests match these filters.");
      return;
    }
    requests.forEach((request) => {
      const row = document.createElement("tr");
      row.dataset.requestId = request.id;
      const requestCell = document.createElement("td");
      requestCell.className = "request-cell";
      requestCell.appendChild(node("strong", "", request.title));
      requestCell.appendChild(node("small", "", `${request.id} · Reported by ${request.reportedBy || "—"}`));
      row.appendChild(requestCell);
      appendCell(row, request.location);
      appendCell(row, request.category);
      const priorityCell = document.createElement("td");
      priorityCell.appendChild(badge(request.priority, "priority"));
      row.appendChild(priorityCell);
      appendCell(row, formatDate(request.dateReported));
      appendCell(row, request.technician || "Unassigned");
      const statusCell = document.createElement("td");
      statusCell.appendChild(badge(request.status, "status"));
      row.appendChild(statusCell);
      const actions = document.createElement("td");
      const group = node("div", "mt-row-actions");
      [["view", "View"], ["edit", "Edit"], ["delete", "Delete"]].forEach(([action, label]) => {
        const button = node("button", `mt-icon-button${action === "delete" ? " delete" : ""}`, label);
        button.type = "button";
        button.dataset.action = action;
        button.dataset.requestId = request.id;
        group.appendChild(button);
      });
      actions.appendChild(group);
      row.appendChild(actions);
      body.appendChild(row);
    });
  }

  function renderWorkOrders() {
    const body = $("workOrdersBody");
    body.replaceChildren();
    const orders = data.requests.filter((request) =>
      request.status !== "Cancelled" &&
      (Boolean(request.technician) || request.status === "Assigned" || request.status === "In Progress"));
    $("workOrderCount").textContent = `${orders.length} ${orders.length === 1 ? "active or assigned order" : "active or assigned orders"}`;
    if (!orders.length) {
      emptyRow(body, 7, "Assign a technician to a request to create a work order.");
      return;
    }
    orders.forEach((request) => {
      const row = document.createElement("tr");
      appendCell(row, request.id);
      const taskCell = document.createElement("td");
      taskCell.className = "request-cell";
      taskCell.appendChild(node("strong", "", request.title));
      taskCell.appendChild(node("small", "", request.description));
      row.appendChild(taskCell);
      appendCell(row, request.location);
      appendCell(row, request.technician || "Unassigned");
      const priorityCell = document.createElement("td");
      priorityCell.appendChild(badge(request.priority, "priority"));
      row.appendChild(priorityCell);
      appendCell(row, formatDate(request.dueDate));
      const statusCell = document.createElement("td");
      const select = node("select", "mt-status-select");
      select.setAttribute("aria-label", `Update status for ${request.title}`);
      select.dataset.statusId = request.id;
      STATUSES.forEach((status) => {
        const option = node("option", "", status);
        option.value = status;
        option.selected = status === request.status;
        select.appendChild(option);
      });
      statusCell.appendChild(select);
      row.appendChild(statusCell);
      body.appendChild(row);
    });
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

  function renderAll() {
    renderStats();
    renderRequests();
    renderWorkOrders();
    renderSchedule();
    renderHistory();
    renderReport();
    renderActivities();
    updateStorageNotice();
  }

  function openRequestDialog(request) {
    const form = $("requestForm");
    form.reset();
    $("requestId").value = request ? request.id : "";
    $("requestDialogTitle").textContent = request ? "Edit maintenance request" : "New maintenance request";
    $("saveRequestButton").textContent = request ? "Save changes" : "Save request";
    $("requestTitle").value = request ? request.title : "";
    $("requestCategory").value = request ? request.category : "";
    $("requestLocation").value = request ? request.location : "";
    $("requestRoom").value = request ? request.room || "" : "";
    $("requestDescription").value = request ? request.description : "";
    $("requestPriority").value = request ? request.priority : "Medium";
    $("requestDate").value = request ? request.dateReported : today;
    $("requestReporter").value = request ? request.reportedBy : "";
    $("requestTechnician").value = request ? request.technician || "" : "";
    $("requestDueDate").value = request ? request.dueDate || "" : "";
    $("requestStatus").value = request ? request.status : "Pending";
    $("requestDialog").showModal();
    $("requestTitle").focus();
  }

  function openViewDialog(request) {
    viewedRequestId = request.id;
    $("viewDialogTitle").textContent = request.title;
    const details = $("requestDetails");
    details.replaceChildren();
    const entries = [
      ["Request ID", request.id],
      ["Status", request.status],
      ["Location", request.location],
      ["Room number", request.room || "Not specified"],
      ["Category", request.category],
      ["Priority", request.priority],
      ["Date reported", formatDate(request.dateReported)],
      ["Reported by", request.reportedBy],
      ["Assigned technician", request.technician || "Unassigned"],
      ["Due date", formatDate(request.dueDate)],
      ["Description", request.description]
    ];
    entries.forEach(([label, value]) => {
      const wrapper = document.createElement("div");
      if (label === "Description") wrapper.className = "detail-wide";
      wrapper.appendChild(node("dt", "", label));
      wrapper.appendChild(node("dd", "", value || "—"));
      details.appendChild(wrapper);
    });
    $("viewDialog").showModal();
  }

  function closeDialog(dialog) {
    if (dialog.open) dialog.close();
  }

  function handleRequestSubmit(event) {
    event.preventDefault();
    const formData = new FormData(event.currentTarget);
    const id = String(formData.get("id") || "");
    const technician = String(formData.get("technician") || "").trim();
    let status = String(formData.get("status"));
    if (technician && status === "Pending") status = "Assigned";
    if (status === "Assigned" && !technician) {
      notify("Enter an assigned technician before setting the request to Assigned.", "error");
      $("requestTechnician").focus();
      return;
    }
    const existing = id ? data.requests.find((item) => item.id === id) : null;
    const request = {
      id: existing ? existing.id : `MR-${Date.now().toString().slice(-8)}`,
      title: String(formData.get("title")).trim(),
      description: String(formData.get("description")).trim(),
      location: String(formData.get("location")).trim(),
      room: String(formData.get("room") || "").trim(),
      category: String(formData.get("category")),
      priority: String(formData.get("priority")),
      dateReported: String(formData.get("dateReported")),
      reportedBy: String(formData.get("reportedBy")).trim(),
      technician,
      dueDate: String(formData.get("dueDate") || ""),
      status,
      completedAt: status === "Completed" ? (existing && existing.completedAt) || today : ""
    };

    if (existing) {
      const assignedChanged = request.technician && request.technician !== existing.technician;
      const completedNow = request.status === "Completed" && existing.status !== "Completed";
      data.requests = data.requests.map((item) => item.id === id ? request : item);
      addActivity(completedNow ? "completed" : assignedChanged ? "assigned" : "edited", request.title,
        completedNow ? request.location : assignedChanged ? `Assigned to ${request.technician}` : request.location);
    } else {
      data.requests.unshift(request);
      addActivity(technician ? "assigned" : "reported", request.title, technician ? `Assigned to ${technician}` : request.location);
    }
    const saved = saveData();
    renderAll();
    closeDialog($("requestDialog"));
    notify(saved ? (existing ? "Maintenance request updated." : "Maintenance request added.") : "Request updated, but this browser could not save it.", saved ? "" : "error");
  }

  function removeRequest(id) {
    const request = data.requests.find((item) => item.id === id);
    if (!request) return;
    if (!window.confirm(`Delete "${request.title}"? This will also remove its work order and history record.`)) return;
    data.requests = data.requests.filter((item) => item.id !== id);
    addActivity("deleted", request.title, request.location);
    const saved = saveData();
    renderAll();
    notify(saved ? "Maintenance request deleted." : "Request deleted, but this browser could not save the change.", saved ? "" : "error");
  }

  function updateStatus(id, status) {
    const request = data.requests.find((item) => item.id === id);
    if (!request || !STATUSES.includes(status) || request.status === status) return;
    if (status === "Assigned" && !request.technician) {
      notify("Assign a technician using Edit before marking this request as assigned.", "error");
      renderAll();
      return;
    }
    const wasCompleted = request.status === "Completed";
    request.status = status;
    request.completedAt = status === "Completed" ? today : "";
    addActivity(status === "Completed" ? "completed" : "status", request.title, `${wasCompleted ? "Reopened as" : "Changed to"} ${status}`);
    const saved = saveData();
    renderAll();
    notify(saved ? `Status updated to ${status}.` : "Status changed, but this browser could not save it.", saved ? "" : "error");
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

  function bindEvents() {
    $("newRequestButton").addEventListener("click", () => openRequestDialog(null));
    $("requestForm").addEventListener("submit", handleRequestSubmit);
    ["closeRequestDialog", "cancelRequestDialog"].forEach((id) =>
      $(id).addEventListener("click", () => closeDialog($("requestDialog"))));
    $("requestDialog").addEventListener("click", (event) => {
      if (event.target === $("requestDialog")) closeDialog($("requestDialog"));
    });
    $("closeViewDialog").addEventListener("click", () => closeDialog($("viewDialog")));
    $("closeViewButton").addEventListener("click", () => closeDialog($("viewDialog")));
    $("viewDialog").addEventListener("click", (event) => {
      if (event.target === $("viewDialog")) closeDialog($("viewDialog"));
    });
    $("editFromViewButton").addEventListener("click", () => {
      const request = data.requests.find((item) => item.id === viewedRequestId);
      closeDialog($("viewDialog"));
      if (request) openRequestDialog(request);
    });
    $("requestsBody").addEventListener("click", (event) => {
      const button = event.target.closest("button[data-action]");
      if (!button) return;
      const request = data.requests.find((item) => item.id === button.dataset.requestId);
      if (!request) return;
      if (button.dataset.action === "view") openViewDialog(request);
      if (button.dataset.action === "edit") openRequestDialog(request);
      if (button.dataset.action === "delete") removeRequest(request.id);
    });
    $("workOrdersBody").addEventListener("change", (event) => {
      const select = event.target.closest("select[data-status-id]");
      if (select) updateStatus(select.dataset.statusId, select.value);
    });
    $("scheduleList").addEventListener("click", (event) => {
      const button = event.target.closest("button[data-schedule-delete]");
      if (button) removeSchedule(button.dataset.scheduleDelete);
    });
    ["requestSearch", "requestStatusFilter", "requestCategoryFilter", "requestPriorityFilter"].forEach((id) =>
      $(id).addEventListener(id === "requestSearch" ? "input" : "change", renderRequests));
    $("clearRequestFilters").addEventListener("click", () => {
      $("requestSearch").value = "";
      $("requestStatusFilter").value = "";
      $("requestCategoryFilter").value = "";
      $("requestPriorityFilter").value = "";
      renderRequests();
    });
    ["reportFrom", "reportTo", "reportCategory", "reportPriority", "reportStatus"].forEach((id) =>
      $(id).addEventListener("change", renderReport));
    $("clearReportFilters").addEventListener("click", () => {
      ["reportFrom", "reportTo", "reportCategory", "reportPriority", "reportStatus"].forEach((id) => { $(id).value = ""; });
      renderReport();
    });
    $("historySearch").addEventListener("input", renderHistory);
    $("newScheduleButton").addEventListener("click", () => openScheduleForm(true));
    $("cancelScheduleButton").addEventListener("click", () => openScheduleForm(false));
    $("scheduleForm").addEventListener("submit", handleScheduleSubmit);
    window.addEventListener("storage", (event) => {
      if (event.key !== STORAGE_KEY) return;
      readData();
      renderAll();
      notify("Maintenance records updated in another tab.");
    });
  }

  function initialize() {
    $("todayLabel").textContent = new Intl.DateTimeFormat(undefined, {
      weekday: "long", month: "long", day: "numeric", year: "numeric"
    }).format(new Date());
    initializeSelects();
    readData();
    bindEvents();
    renderAll();
  }

  initialize();
})();