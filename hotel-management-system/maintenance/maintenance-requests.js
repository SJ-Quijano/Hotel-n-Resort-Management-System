// Provides maintenance maintenance requests behavior and data handling.
// Maintenance: requests, work orders, request dialogs and status changes.
"use strict";

// Older housekeeping reports were saved with shorter category names.
const LEGACY_CATEGORY_ALIASES = {
  "Damage": "Furniture Damage",
  "Plumbing": "Plumbing and Water Leakage",
  "Electrical": "Electrical Problems",
  "Furniture": "Furniture Damage",
  "Air conditioning": "Air Conditioning",
  "Other": "General Facility Repairs"
};

// Handles parse request title behavior for this page.
function parseRequestTitle(value) {
  const category = CATEGORIES.find((item) => value.startsWith(`${item} · `));
  if (category) return { category, title: value.slice(category.length + 3) };
  const legacy = Object.keys(LEGACY_CATEGORY_ALIASES).find((item) => value.startsWith(`${item} · `));
  return legacy
    ? { category: LEGACY_CATEGORY_ALIASES[legacy], title: value.slice(legacy.length + 3) }
    : { category: "General Facility Repairs", title: value };
}

// Handles encode request title behavior for this page.
function encodeRequestTitle(category, title) {
  return `${category} · ${title}`;
}

// Handles parse request description behavior for this page.
function parseRequestDescription(value, roomNumber) {
  const details = /^Location: ([^\r\n]*)\r?\nDue date: ([^\r\n]*)\r?\n\r?\n([\s\S]*)$/.exec(value || "");
  return {
    location: details?.[1] || (roomNumber ? `Room ${roomNumber}` : "Common area"),
    dueDate: details?.[2] || "",
    description: details?.[3] || value || ""
  };
}

// Handles encode request description behavior for this page.
function encodeRequestDescription(location, dueDate, description) {
  return `Location: ${location}\nDue date: ${dueDate}\n\n${description}`;
}

// Handles display status behavior for this page.
function displayStatus(status, assignedTo) {
  switch (String(status || "").toLowerCase()) {
    case "in_progress": return "In Progress";
    case "resolved":
    case "completed": return "Completed";
    case "cancelled": return "Cancelled";
    case "assigned": return "Assigned";
    default: return assignedTo ? "Assigned" : "Pending";
  }
}

// Handles database status behavior for this page.
function databaseStatus(status) {
  if (status === "In Progress") return "in_progress";
  if (status === "Completed") return "resolved";
  if (status === "Cancelled") return "cancelled";
  return "open";
}

// Handles display priority behavior for this page.
function displayPriority(priority) {
  const value = String(priority || "").toLowerCase();
  if (value === "normal" || value === "medium") return "Medium";
  return PRIORITIES.find((item) => item.toLowerCase() === value) || "Medium";
}

// Handles database priority behavior for this page.
function databasePriority(priority) {
  return priority === "Medium" ? "normal" : priority.toLowerCase();
}

// Handles map request behavior for this page.
function mapRequest(record) {
  const roomNumber = record.rooms?.room_number || "";
  const details = parseRequestDescription(record.description, roomNumber);
  const parsedTitle = parseRequestTitle(record.title || "Maintenance request");
  const status = displayStatus(record.status, record.assigned_to);
  const profileName = (id) => data.staffProfiles.find((profile) => profile.id === id)?.full_name
    || data.staffProfiles.find((profile) => profile.id === id)?.email
    || (id === currentUser.id ? currentUserName : "Staff");
  return {
    id: record.id,
    title: parsedTitle.title,
    description: details.description,
    location: details.location,
    room: roomNumber,
    category: parsedTitle.category,
    priority: displayPriority(record.priority),
    dateReported: String(record.created_at || "").slice(0, 10),
    reportedBy: record.reported_by_name || profileName(record.reported_by),
    assignedTo: record.assigned_to || "",
    technician: record.assigned_to ? profileName(record.assigned_to) : "",
    dueDate: details.dueDate,
    status,
    source: record.source || "maintenance",
    completionNote: record.completion_note || "",
    cancellationReason: record.cancellation_reason || "",
    completedAt: record.resolved_at || "",
    createdAt: record.created_at || ""
  };
}

// Initializes selects for the workspace.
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

// Checks whether open request is valid or available.
function isOpenRequest(request) {
  return request.status !== "Completed" && request.status !== "Cancelled";
}

// Checks whether active maintenance shift is valid or available.
function hasActiveMaintenanceShift() {
  return data.shifts.some((shift) =>
    String(shift.staff_id) === String(currentUser.id) && !shift.ended_at
  );
}

// Gets or finds request matches.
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

// Renders the requests view or data.
function renderRequests() {
  const body = $("requestsBody");
  body.replaceChildren();
  const requests = getRequestMatches();
  if (!requests.length) {
    emptyRow(body, 8, "No maintenance requests match these filters.");
    return;
  }
  requests.forEach((request) => {
    const hasActiveShift = hasActiveMaintenanceShift();
    const row = document.createElement("tr");
    const overdue = request.dueDate && request.status !== "Completed" && request.status !== "Cancelled" && request.dueDate < today;
    if (overdue) row.classList.add("mt-overdue-row");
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
    const actionsToShow = [];
    const canAccept = ["Pending", "Assigned"].includes(request.status) && !request.assignedTo;
    if (canAccept) actionsToShow.push(["accept", "Accept"]);
    actionsToShow.push(["view", "View"]);
    if (request.status !== "Completed" && request.status !== "Cancelled") {
      actionsToShow.push(["cancel", request.source === "maintenance" ? "Cancel" : "Return"]);
    }
    actionsToShow.forEach(([action, label]) => {
      const button = node("button", `mt-icon-button${action === "cancel" ? " delete" : ""}`, label);
      button.type = "button";
      button.dataset.action = action;
      button.dataset.requestId = request.id;
      if (action === "accept" && !hasActiveShift) {
        button.disabled = true;
        button.title = "Start a maintenance shift before accepting requests.";
      }
      group.appendChild(button);
    });
    actions.appendChild(group);
    row.appendChild(actions);
    body.appendChild(row);
  });
}

// Renders the work orders view or data.
function renderWorkOrders() {
  const body = $("workOrdersBody");
  body.replaceChildren();
  const orders = data.requests.filter((request) =>
    isOpenRequest(request) &&
    (Boolean(request.technician) || request.status === "Assigned" || request.status === "In Progress"));
  $("workOrderCount").textContent = `${orders.length} ${orders.length === 1 ? "active or assigned order" : "active or assigned orders"}`;
  if (!orders.length) {
    emptyRow(body, 8, "Assign a technician to a request to create a work order.");
    return;
  }
  orders.forEach((request) => {
    const row = document.createElement("tr");
    const overdue = request.dueDate && request.status !== "Completed" && request.status !== "Cancelled" && request.dueDate < today;
    if (overdue) row.classList.add("mt-overdue-row");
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
    statusCell.appendChild(badge(request.status, "status"));
    row.appendChild(statusCell);
    const actionCell = node("td");
    if (request.status === "In Progress") {
      const completeButton = node("button", "mt-button mt-button-primary mt-button-small", "Complete");
      completeButton.type = "button";
      completeButton.dataset.completeRequest = request.id;
      actionCell.appendChild(completeButton);
    } else {
      actionCell.textContent = "—";
    }
    row.appendChild(actionCell);
    body.appendChild(row);
  });
}

// Opens or closes the request dialog interface element.
function openRequestDialog(request) {
  if (request) {
    notify("Submitted maintenance requests cannot be edited. Accept the request and update its work status instead.", "error");
    return;
  }
  const form = $("requestForm");
  form.reset();
  $("requestId").value = request ? request.id : "";
  $("requestDialogTitle").textContent = "New maintenance request";
  $("saveRequestButton").textContent = "Save request";
  $("requestTitle").value = request ? request.title : "";
  $("requestCategory").value = request ? request.category : "";
  $("requestLocation").value = request ? request.location : "";
  $("requestRoom").value = request ? request.room || "" : "";
  $("requestDescription").value = request ? request.description : "";
  $("requestPriority").value = request ? request.priority : "Medium";
  $("requestDate").value = request ? request.dateReported : today;
  $("requestReporter").value = currentUserName;
  const technician = $("requestTechnician");
  technician.replaceChildren();
  const unassigned = node("option", "", "Unassigned");
  unassigned.value = "";
  technician.appendChild(unassigned);
  if (request?.assignedTo && request.assignedTo !== currentUser.id) {
    const currentAssignee = node("option", "", request.technician || "Assigned staff");
    currentAssignee.value = request.assignedTo;
    technician.appendChild(currentAssignee);
  }
  const assignToSelf = node("option", "", `Assign to me (${currentUserName})`);
  assignToSelf.value = currentUser.id;
  technician.appendChild(assignToSelf);
  technician.value = request ? request.assignedTo : "";
  $("requestDueDate").value = request ? request.dueDate || "" : "";
  $("requestStatus").value = request ? request.status : "Pending";
  $("requestCompletionNote").value = request ? request.completionNote : "";
  $("requestDialog").showModal();
  $("requestTitle").focus();
}

// Opens or closes the view dialog interface element.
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
    , ["Completion note", request.completionNote], ["Cancellation / return reason", request.cancellationReason]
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

// Opens or closes the dialog interface element.
function closeDialog(dialog) {
  if (dialog.open) dialog.close();
}

// Handles request submit submission or user actions.
async function handleRequestSubmit(event) {
  event.preventDefault();
  try {
    const formData = new FormData(event.currentTarget);
    const id = String(formData.get("id") || "");
    const assignedTo = String(formData.get("technician") || "");
    const status = String(formData.get("status") || "Pending");
    if (status === "Assigned" && !assignedTo) {
      notify("Assign the request to a staff member before setting it to Assigned.", "error");
      $("requestTechnician").focus();
      return;
    }
    const existing = id ? data.requests.find((item) => String(item.id) === id) : null;
    if (existing) {
      notify("Submitted maintenance requests cannot be edited.", "error");
      return;
    }
    const completionNote = String(formData.get("completionNote") || "").trim();
    if (status === "Completed" && !completionNote) {
      notify("Enter a completion note before completing this request.", "error");
      $("requestCompletionNote").focus();
      return;
    }
    const roomNumber = String(formData.get("room") || "").trim();
    const room = data.rooms.find((item) => String(item.room_number) === roomNumber);
    if (roomNumber && !room) {
      notify("Choose a room from the list or clear the room number.", "error");
      $("requestRoom").focus();
      return;
    }

    const location = String(formData.get("location") || "").trim();
    const description = String(formData.get("description") || "").trim();
    const category = String(formData.get("category") || "");
    const dueDate = String(formData.get("dueDate") || "");
    const requestPayload = {
      title: encodeRequestTitle(category, String(formData.get("title") || "").trim()),
      description: encodeRequestDescription(location, dueDate, description),
      room_id: room ? room.id : null,
      priority: databasePriority(String(formData.get("priority") || "Medium")),
      status: databaseStatus(status),
      assigned_to: assignedTo || null,
      completion_note: status === "Completed" ? completionNote : existing?.completionNote || null,
      resolved_at: status === "Completed"
        ? (existing && existing.completedAt) || new Date().toISOString()
        : null
    };

    const result = existing
      ? await sb.from("maintenance_requests").update(requestPayload).eq("id", existing.id).select("id").maybeSingle()
      : await sb.from("maintenance_requests").insert({
        ...requestPayload,
        reported_by: currentUser.id,
        reported_by_name: currentUserName,
        source: "maintenance"
      }).select("id").single();
    if (result.error) {
      notify(`Unable to save the maintenance request: ${result.error.message}`, "error");
      return;
    }
    if (!result.data) {
      notify("No maintenance request was saved. Check your access and try again.", "error");
      return;
    }
    await loadData();
    closeDialog($("requestDialog"));
    notify(existing ? "Maintenance request updated." : "Maintenance request added.");
  } catch (error) {
    console.error("Unable to save the maintenance request:", error);
    notify(`Unable to save the maintenance request: ${error.message}`, "error");
  }
}

// Prompts the user for maintenance text.
function askMaintenanceText(titleText, messageText, fieldLabel, submitLabel) {
  return new Promise((resolve) => {
    const previousFocus = document.activeElement;
    const overlay = node("div", "role-dialog-overlay");
    const card = node("section", "role-dialog-card");
    const dialogId = `maintenance-reason-${Date.now()}`;
    card.setAttribute("role", "dialog");
    card.setAttribute("aria-modal", "true");
    card.setAttribute("aria-labelledby", `${dialogId}-title`);
    card.setAttribute("aria-describedby", `${dialogId}-description`);
    const title = node("h3", "", titleText);
    title.id = `${dialogId}-title`;
    const message = node("p", "", messageText);
    message.id = `${dialogId}-description`;
    const form = document.createElement("form");
    form.className = "mt-reason-dialog-form";
    form.noValidate = true;
    const label = node("label", "", fieldLabel);
    label.htmlFor = `${dialogId}-input`;
    const input = document.createElement("textarea");
    input.id = `${dialogId}-input`;
    input.className = "mt-reason-dialog-textarea";
    input.rows = 4;
    input.maxLength = 500;
    input.required = true;
    const error = node("p", "mt-reason-dialog-error", `${fieldLabel} is required.`);
    error.hidden = true;
    error.setAttribute("role", "alert");
    const actions = node("div", "role-dialog-actions");
    const cancel = node("button", "role-dialog-button role-dialog-button-secondary", "Cancel");
    cancel.type = "button";
    const submit = node("button", "role-dialog-button role-dialog-button-primary", submitLabel);
    submit.type = "submit";
    actions.append(cancel, submit);
    form.append(label, input, error, actions);
    card.append(title, message, form);
    overlay.appendChild(card);

    let settled = false;
    const finish = (value) => {
      if (settled) return;
      settled = true;
      overlay.remove();
      if (previousFocus?.isConnected) previousFocus.focus({ preventScroll: true });
      resolve(value);
    };
    cancel.addEventListener("click", () => finish(null));
    form.addEventListener("submit", (event) => {
      event.preventDefault();
      const value = input.value.trim();
      if (!value) {
        error.hidden = false;
        input.setAttribute("aria-invalid", "true");
        input.focus();
        return;
      }
      finish(value);
    });
    input.addEventListener("input", () => {
      error.hidden = true;
      input.removeAttribute("aria-invalid");
    });
    overlay.addEventListener("click", (event) => {
      if (event.target === overlay) finish(null);
    });
    overlay.addEventListener("keydown", (event) => {
      if (event.key === "Escape") {
        event.preventDefault();
        finish(null);
      }
    });
    document.body.appendChild(overlay);
    input.focus();
  });
}

// Removes or cancels request.
async function cancelRequest(id) {
  const request = data.requests.find((item) => String(item.id) === String(id));
  if (!request) return;
  const isCancellation = request.source === "maintenance";
  const reason = await askMaintenanceText(
    isCancellation ? "Cancel maintenance request?" : "Return request?",
    `Provide a reason for ${isCancellation ? "cancelling" : "returning"} "${request.title}".`,
    "Reason",
    isCancellation ? "Cancel request" : "Return request"
  );
  if (reason === null) return;
  try {
    const { data: updated, error } = await sb.from("maintenance_requests")
      .update({ status: "cancelled", cancellation_reason: reason, updated_at: new Date().toISOString() })
      .eq("id", request.id)
      .select("id")
      .maybeSingle();
    if (error) throw error;
    if (!updated) {
      notify("The request was not changed. Check your access and try again.", "error");
      return;
    }
    await loadData();
    notify(request.source === "maintenance" ? "Request cancelled and retained in history." : "Request returned with the reason recorded.");
  } catch (error) {
    console.error("Unable to cancel the maintenance request:", error);
    notify(`Unable to update the maintenance request: ${error.message}`, "error");
  }
}

// Handles accept request behavior for this page.
async function acceptRequest(id) {
  const request = data.requests.find((item) => String(item.id) === String(id));
  if (!request || request.assignedTo || !["Pending", "Assigned"].includes(request.status)) return;
  if (!hasActiveMaintenanceShift()) {
    notify("Start a maintenance shift before accepting a request.", "error");
    return;
  }
  let update = sb.from("maintenance_requests")
    .update({ assigned_to: currentUser.id, status: "in_progress", updated_at: new Date().toISOString() })
    .eq("id", request.id)
    .in("status", ["open", "assigned"])
    .is("assigned_to", null);
  const { data: updated, error } = await update
    .select("id")
    .maybeSingle();
  if (error || !updated) return notify(error?.message || "The request could not be accepted.", "error");
  await loadData();
  notify(`Accepted ${request.title}.`);
}

// Updates status state or display.
async function updateStatus(id, status) {
  const request = data.requests.find((item) => String(item.id) === String(id));
  if (!request || !STATUSES.includes(status) || request.status === status) return;
  if (status === "Pending") {
    notify("An assigned work order cannot be returned to Pending.", "error");
    renderAll();
    return;
  }
  if (status === "Assigned" && !request.assignedTo) {
    notify("Accept the request before updating its work status.", "error");
    renderAll();
    return;
  }
  let completionNote = request.completionNote;
  if (status === "Completed" && !completionNote) {
    completionNote = await askMaintenanceText(
      "Complete maintenance request?",
      "Describe what was fixed before completing this request.",
      "Completion note",
      "Complete request"
    );
    if (completionNote === null) {
      renderAll();
      return;
    }
  }
  try {
    const { data: updated, error } = await sb.from("maintenance_requests").update({
      status: databaseStatus(status),
      assigned_to: request.assignedTo || null,
      completion_note: status === "Completed" ? completionNote : request.completionNote || null,
      resolved_at: status === "Completed" ? request.completedAt || new Date().toISOString() : null
    }).eq("id", request.id).select("id").maybeSingle();
    if (error) throw error;
    if (!updated) {
      notify("The repair status was not updated. Check your access and try again.", "error");
      renderAll();
      return;
    }
    await loadData();
    notify(`Status updated to ${status}.`);
  } catch (error) {
    console.error("Unable to update the repair status:", error);
    notify(`Unable to update the repair status: ${error.message}`, "error");
    renderAll();
  }
}