// Provides housekeeping housekeeping records behavior and data handling.
// Housekeeping: Lost & Found and cleaning checklists.
"use strict";

// Renders the lost found view or data.
function renderLostFound() {
  const body = document.getElementById("lostFoundBody");
  const search = document.getElementById("lostFoundSearch").value.trim().toLowerCase();
  const status = document.getElementById("lostFoundFilter").value;
  const records = data.lostFound.filter((record) => {
    const matchesSearch = [
      record.item_name,
      record.description,
      record.found_location,
      record.reported_by_name
    ].some((value) => String(value || "").toLowerCase().includes(search));
    return matchesSearch && (!status || record.item_status === status);
  });

  body.replaceChildren();
  if (!records.length) {
    emptyRow(body, 6, data.lostFound.length ? "No records match your search." : "No found items have been recorded.");
    return;
  }
  records.forEach((record) => {
    const row = document.createElement("tr");
    appendCell(row, record.item_name);
    appendCell(row, record.description);
    appendCell(row, record.found_location);
    appendCell(row, displayDate(record.date_found));
    appendCell(row, record.reported_by_name);
    const statusCell = document.createElement("td");
    statusCell.appendChild(statusBadge(record.item_status.toUpperCase()));
    row.appendChild(statusCell);
    body.appendChild(row);
  });
}

// Resets lost found form to its default state.
function resetLostFoundForm() {
  const form = document.getElementById("lostFoundForm");
  form.reset();
  document.getElementById("lostDateFound").value = localDate();
}

// Handles lost found submit submission or user actions.
async function handleLostFoundSubmit(event) {
  event.preventDefault();
  const form = event.currentTarget;
  const values = new FormData(form);
  const dateFound = String(values.get("date_found") || "");
  const record = {
    item_name: String(values.get("item_name") || "").trim(),
    description: String(values.get("description") || "").trim() || null,
    found_location: String(values.get("found_location") || "").trim(),
    room_id: String(values.get("room") || "") || null,
    date_found: dateFound,
    item_status: "unclaimed"
  };

  const button = document.getElementById("lostFoundSubmit");
  button.disabled = true;
  try {
    const result = await sb.from("housekeeping_lost_found").insert({
      ...record,
      reported_by: currentUser.id,
      reported_by_name: currentUser.user_metadata?.full_name || currentUser.email || "Housekeeping staff"
    }).select("id").single();
    if (result.error) throw result.error;
    await loadFeatureData();
    resetLostFoundForm();
    notify("Found item recorded.");
  } catch (error) {
    reportError(error, "Unable to save the found item:");
  } finally {
    button.disabled = false;
  }
}

// Populates checklist tasks controls or table content.
function populateChecklistTasks() {
  const roomSelect = document.getElementById("checklistRoom");
  const select = document.getElementById("checklistTask");
  const previousTask = select.value;
  const tasks = data.tasks.filter((task) =>
    !task.isRequest &&
    task.status === "cleaning" &&
    String(task.assignedTo) === String(currentUser.id)
  );
  fillSelect(select, tasks.length ? "Choose an accepted cleaning task" : "No accepted cleaning tasks", tasks.map((task) => ({
    value: task.id,
    label: `Room ${task.room} · ${task.type} · ${cleaningLabel(task.status)}${
      data.checklists.some((checklist) => String(checklist.task_id) === String(task.id)) ? " · Checklist started" : ""
    }`
  })), previousTask);
  syncChecklistRoomAndTemplate();
  updateChecklistSubmitLabel();
}

// Handles sync checklist room and template behavior for this page.
function syncChecklistRoomAndTemplate() {
  const taskSelect = document.getElementById("checklistTask");
  const roomSelect = document.getElementById("checklistRoom");
  const templateSelect = document.getElementById("checklistTemplate");
  const task = data.tasks.find((entry) => String(entry.id) === String(taskSelect.value));

  if (task) {
    fillSelect(roomSelect, "", [{ value: task.roomId, label: `Room ${task.room} · ${task.roomType}` }], task.roomId);
  } else {
    fillSelect(roomSelect, "Choose an accepted cleaning task", [], "");
  }

  if (data.checklistTemplates.length === 1) {
    fillSelect(templateSelect, "", [{ value: data.checklistTemplates[0].id, label: data.checklistTemplates[0].template_name }], data.checklistTemplates[0].id);
  } else if (data.checklistTemplates.length === 0) {
    fillSelect(templateSelect, "No checklist template available", [], "");
  } else {
    fillSelect(templateSelect, "Choose a checklist template", data.checklistTemplates.map((template) => ({
      value: template.id,
      label: template.template_name
    })), templateSelect.value);
  }
}

// Updates checklist submit label state or display.
function updateChecklistSubmitLabel() {
  const taskId = document.getElementById("checklistTask").value;
  const existingChecklist = data.checklists.some((checklist) => String(checklist.task_id) === String(taskId));
  document.querySelector("#checklistForm button[type='submit']").textContent =
    existingChecklist ? "↻ Resume checklist" : "＋ Start checklist";
}

// Populates feature selects controls or table content.
function populateFeatureSelects() {
  const roomOptions = data.rooms.map((room) => ({ value: room.id, label: `${room.number} · ${room.type}` }));
  fillSelect(document.getElementById("checklistRoom"), "Choose an accepted cleaning task", []);
  fillSelect(document.getElementById("lostRoom"), "Not linked to a room", roomOptions);
  populateChecklistTasks();

  const templateOptions = data.checklistTemplates.map((template) => ({
    value: template.id,
    label: template.template_name
  }));
  fillSelect(document.getElementById("checklistTemplate"), "Choose a template", templateOptions);
  const dateInput = document.getElementById("lostDateFound");
  if (!dateInput.value) dateInput.value = localDate();
}

// Renders the checklists view or data.
function renderChecklists() {
  const list = document.getElementById("checklistList");
  list.replaceChildren();
  if (!data.checklists.length) {
    list.appendChild(element("p", "hk-empty-note", "No room checklists have been started."));
    return;
  }
  data.checklists.forEach((checklist) => {
    const room = data.rooms.find((entry) => String(entry.id) === String(checklist.room_id));
    const task = data.tasks.find((entry) => String(entry.id) === String(checklist.task_id));
    const card = element("article", "hk-checklist-card");
    const header = element("div", "hk-checklist-header");
    const heading = element("div", "");
    heading.append(
      element("strong", "", `Room ${room?.number || "—"} · ${task?.type || "Cleaning task"}`),
      element("small", "", `Assigned to ${checklist.assigned_to === currentUser.id ? currentUser.email || "you" : "Housekeeping staff"} · Created ${displayDate(checklist.created_at)} at ${displayTime(checklist.created_at)}`)
    );
    header.append(heading, statusBadge(checklist.status.toUpperCase()));
    card.appendChild(header);
    const items = data.checklistItems.filter((item) => String(item.checklist_id) === String(checklist.id));
    const completed = items.filter((item) => item.is_completed).length;
    card.classList.add(checklist.status === "completed" ? "hk-checklist-card-history" : "hk-checklist-card-active");
    card.appendChild(element("p", "hk-checklist-progress", `${completed} of ${items.length} items completed`));
    const itemList = element("div", "hk-checklist-items");
    items.forEach((item) => {
      const label = element("label", "hk-checklist-item");
      const checkbox = document.createElement("input");
      checkbox.type = "checkbox";
      checkbox.checked = Boolean(item.is_completed);
      checkbox.disabled = checklist.status === "completed";
      checkbox.dataset.action = "toggle-checklist-item";
      checkbox.dataset.itemId = item.id;
      checkbox.dataset.checklistId = checklist.id;
      label.append(checkbox, element("span", "", item.item_text));
      itemList.appendChild(label);
    });
    card.appendChild(itemList);
    if (checklist.remarks) card.appendChild(element("p", "hk-checklist-remarks", `Remarks: ${checklist.remarks}`));
    if (checklist.completed_at) card.appendChild(element("small", "hk-checklist-completed", `Completed ${displayDate(checklist.completed_at)} · ${displayTime(checklist.completed_at)}`));
    list.appendChild(card);
  });
}

// Handles checklist submit submission or user actions.
async function handleChecklistSubmit(event) {
  event.preventDefault();
  const form = event.currentTarget;
  if (!form) return;
  const values = new FormData(form);
  const taskId = String(document.getElementById("checklistTask").value || "");
  const selectedTask = data.tasks.find((task) => String(task.id) === taskId);
  const roomId = selectedTask ? String(selectedTask.roomId) : "";
  const templateId = data.checklistTemplates.length === 1
    ? String(data.checklistTemplates[0].id)
    : String(document.getElementById("checklistTemplate").value || "");
  const existingChecklist = data.checklists.find((checklist) => String(checklist.task_id) === taskId);
  if (!roomId || !taskId || (!templateId && !existingChecklist)) {
    notify("Choose a room and cleaning task, and choose a template for a new checklist.", "error");
    return;
  }
  const button = form.querySelector("button[type='submit']");
  button.disabled = true;
  try {
    const { error } = await sb.rpc("create_housekeeping_checklist", {
      p_room_id: roomId,
      p_task_id: taskId,
      p_template_id: templateId || existingChecklist?.template_id || null,
      p_remarks: String(values.get("remarks") || "").trim() || null
    });
    if (error) throw error;
    form.reset();
    await loadFeatureData();
    populateFeatureSelects();
    notify("Room cleaning checklist started.");
  } catch (error) {
    reportError(error, "Unable to start the cleaning checklist:");
  } finally {
    button.disabled = false;
  }
}

// Handles toggle checklist item behavior for this page.
async function toggleChecklistItem(checkbox) {
  const item = data.checklistItems.find((entry) => String(entry.id) === String(checkbox.dataset.itemId));
  const checklist = data.checklists.find((entry) => String(entry.id) === String(checkbox.dataset.checklistId));
  if (!item || !checklist || checklist.status === "completed") return;
  checkbox.disabled = true;
  try {
    const { data: nextStatus, error } = await sb.rpc("set_housekeeping_checklist_item_completed", {
      p_item_id: item.id,
      p_is_completed: checkbox.checked
    });
    if (error) throw error;
    item.is_completed = checkbox.checked;
    const card = checkbox.closest(".hk-checklist-card");
    if (nextStatus === "completed") {
      checklist.status = "completed";
      checklist.completed_at = new Date().toISOString();
      await loadFeatureData({ silent: true });
      renderChecklists();
      notify("Checklist completed. The room is now awaiting inspection.");
    } else {
      checkbox.disabled = false;
      if (card) {
        const completed = data.checklistItems
          .filter((entry) => String(entry.checklist_id) === String(checklist.id) && entry.is_completed)
          .length;
        const total = data.checklistItems
          .filter((entry) => String(entry.checklist_id) === String(checklist.id))
          .length;
        const progress = card.querySelector(".hk-checklist-progress");
        if (progress) progress.textContent = `${completed} of ${total} items completed`;
      }
    }
  } catch (error) {
    reportError(error, "Unable to save checklist progress:");
    checkbox.disabled = false;
  }
}