// Housekeeping: Lost & Found and cleaning checklists.
"use strict";

function renderLostFound() {
  const body = document.getElementById("lostFoundBody");
  const search = document.getElementById("lostFoundSearch").value.trim().toLowerCase();
  const status = document.getElementById("lostFoundFilter").value;
  const records = data.lostFound.filter((record) => {
    const matchesSearch = [
      record.item_name,
      record.description,
      record.found_location,
      record.reported_by_name,
      record.claimant_name,
      record.claimant_contact
    ].some((value) => String(value || "").toLowerCase().includes(search));
    return matchesSearch && (!status || record.item_status === status);
  });

  body.replaceChildren();
  if (!records.length) {
    emptyRow(body, 9, data.lostFound.length ? "No records match your search." : "No found items have been recorded.");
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
    appendCell(row, record.claimant_name || "—");
    appendCell(row, displayDate(record.date_returned));
    const actions = document.createElement("td");
    const group = element("div", "task-actions");
    const edit = element("button", "hk-button hk-button-secondary hk-button-small", "Edit");
    edit.type = "button";
    edit.dataset.action = "edit-lost-item";
    edit.dataset.recordId = record.id;
    const remove = element("button", "hk-button hk-button-danger hk-button-small", "Delete");
    remove.type = "button";
    remove.dataset.action = "delete-lost-item";
    remove.dataset.recordId = record.id;
    remove.disabled = record.item_status !== "unclaimed";
    if (remove.disabled) remove.title = "Claimed and returned records are preserved as history.";
    group.append(edit, remove);
    actions.appendChild(group);
    row.appendChild(actions);
    body.appendChild(row);
  });
}

function resetLostFoundForm() {
  const form = document.getElementById("lostFoundForm");
  form.reset();
  form.elements.namedItem("id").value = "";
  document.getElementById("lostDateFound").value = localDate();
  document.getElementById("lostFoundFormTitle").textContent = "Record a found item";
  document.getElementById("lostFoundSubmit").textContent = "＋ Add found item";
  document.getElementById("lostFoundCancel").hidden = true;
}

function editLostFoundRecord(recordId) {
  const record = data.lostFound.find((entry) => String(entry.id) === String(recordId));
  if (!record) return;
  const form = document.getElementById("lostFoundForm");
  form.elements.namedItem("id").value = record.id;
  form.elements.namedItem("item_name").value = record.item_name;
  form.elements.namedItem("room").value = record.room_id || "";
  form.elements.namedItem("found_location").value = record.found_location;
  form.elements.namedItem("date_found").value = record.date_found || "";
  form.elements.namedItem("description").value = record.description || "";
  form.elements.namedItem("item_status").value = record.item_status;
  form.elements.namedItem("claimant_name").value = record.claimant_name || "";
  form.elements.namedItem("claimant_contact").value = record.claimant_contact || "";
  form.elements.namedItem("date_returned").value = record.date_returned || "";
  document.getElementById("lostFoundFormTitle").textContent = "Update found item";
  document.getElementById("lostFoundSubmit").textContent = "Save changes";
  document.getElementById("lostFoundCancel").hidden = false;
  form.scrollIntoView({ behavior: "smooth", block: "start" });
}

async function handleLostFoundSubmit(event) {
  event.preventDefault();
  const form = event.currentTarget;
  const values = new FormData(form);
  const recordId = String(values.get("id") || "");
  const itemStatus = String(values.get("item_status") || "unclaimed");
  const claimantName = String(values.get("claimant_name") || "").trim();
  const dateReturned = String(values.get("date_returned") || "");
  const dateFound = String(values.get("date_found") || "");
  if (itemStatus !== "unclaimed" && !claimantName) {
    notify("Enter the claimant name before marking the item claimed or returned.", "error");
    return;
  }
  if (itemStatus === "returned" && !dateReturned) {
    notify("Enter the return date before marking the item returned.", "error");
    return;
  }
  if (dateReturned && dateReturned < dateFound) {
    notify("The return date cannot be earlier than the date found.", "error");
    return;
  }

  const record = {
    item_name: String(values.get("item_name") || "").trim(),
    description: String(values.get("description") || "").trim() || null,
    found_location: String(values.get("found_location") || "").trim(),
    room_id: String(values.get("room") || "") || null,
    date_found: dateFound,
    item_status: itemStatus,
    claimant_name: claimantName || null,
    claimant_contact: String(values.get("claimant_contact") || "").trim() || null,
    date_returned: dateReturned || null
  };

  const button = document.getElementById("lostFoundSubmit");
  button.disabled = true;
  try {
    const result = recordId
      ? await sb.from("housekeeping_lost_found").update({ ...record, updated_at: new Date().toISOString() }).eq("id", recordId).select("id").maybeSingle()
      : await sb.from("housekeeping_lost_found").insert({
        ...record,
        reported_by: currentUser.id,
        reported_by_name: currentUser.user_metadata?.full_name || currentUser.email || "Housekeeping staff"
      }).select("id").single();
    if (result.error) throw result.error;
    if (recordId && !result.data) throw new Error("No lost-property record was updated. Check your access and try again.");
    await loadFeatureData();
    resetLostFoundForm();
    notify(recordId ? "Lost-property record updated." : "Found item recorded.");
  } catch (error) {
    reportError(error, "Unable to save the found item:");
  } finally {
    button.disabled = false;
  }
}

async function deleteLostFoundRecord(recordId) {
  const record = data.lostFound.find((entry) => String(entry.id) === String(recordId));
  if (!record) return;
  if (record.item_status !== "unclaimed") {
    notify("Claimed and returned lost-property records are preserved as history.", "error");
    return;
  }
  if (!window.confirm("Delete this unclaimed lost-property record? This cannot be undone.")) return;
  try {
    const { data: deleted, error } = await sb.from("housekeeping_lost_found")
      .delete()
      .eq("id", recordId)
      .select("id")
      .maybeSingle();
    if (error) throw error;
    if (!deleted) throw new Error("The record was not deleted. It may have been claimed, returned, or you may not have permission.");
    await loadFeatureData();
    const state = document.getElementById("lostFoundState");
    if (state.classList.contains("error")) {
      notify("Lost-property record deleted, but the list could not be refreshed. See the Lost & Found message.", "error");
      return;
    }
    notify("Lost-property record deleted.");
  } catch (error) {
    reportError(error, "Unable to delete the found item:");
  }
}

function populateChecklistTasks() {
  const select = document.getElementById("checklistTask");
  const selectedRoom = document.getElementById("checklistRoom").value;
  const previousTask = select.value;
  const tasks = data.tasks.filter((task) => !task.isRequest && ["dirty", "cleaning"].includes(task.status) &&
    (!selectedRoom || String(task.roomId) === String(selectedRoom)));
  fillSelect(select, tasks.length ? "Choose a cleaning task" : "No tasks for this room", tasks.map((task) => ({
    value: task.id,
    label: `Room ${task.room} · ${task.type} · ${cleaningLabel(task.status)}${
      data.checklists.some((checklist) => String(checklist.task_id) === String(task.id)) ? " · Checklist started" : ""
    }`
  })), previousTask);
  updateChecklistSubmitLabel();
}

function updateChecklistSubmitLabel() {
  const taskId = document.getElementById("checklistTask").value;
  const existingChecklist = data.checklists.some((checklist) => String(checklist.task_id) === String(taskId));
  document.querySelector("#checklistForm button[type='submit']").textContent =
    existingChecklist ? "↻ Resume checklist" : "＋ Start checklist";
}

function populateFeatureSelects() {
  const roomOptions = data.rooms.map((room) => ({ value: room.id, label: `${room.number} · ${room.type}` }));
  fillSelect(document.getElementById("checklistRoom"), "Choose a room", roomOptions);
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

async function handleChecklistSubmit(event) {
  event.preventDefault();
  const values = new FormData(event.currentTarget);
  const roomId = String(values.get("room") || "");
  const taskId = String(values.get("task") || "");
  const templateId = String(values.get("template") || "");
  const existingChecklist = data.checklists.find((checklist) => String(checklist.task_id) === taskId);
  if (!roomId || !taskId || (!templateId && !existingChecklist)) {
    notify("Choose a room and cleaning task, and choose a template for a new checklist.", "error");
    return;
  }
  const button = event.currentTarget.querySelector("button[type='submit']");
  button.disabled = true;
  try {
    const { error } = await sb.rpc("create_housekeeping_checklist", {
      p_room_id: roomId,
      p_task_id: taskId,
      p_template_id: templateId || existingChecklist?.template_id || null,
      p_remarks: String(values.get("remarks") || "").trim() || null
    });
    if (error) throw error;
    event.currentTarget.reset();
    await loadFeatureData();
    populateFeatureSelects();
    notify("Room cleaning checklist started.");
  } catch (error) {
    reportError(error, "Unable to start the cleaning checklist:");
  } finally {
    button.disabled = false;
  }
}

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
    await loadData();
    notify(nextStatus === "completed"
      ? "Checklist completed. The room is now awaiting inspection."
      : "Checklist progress saved.");
  } catch (error) {
    reportError(error, "Unable to save checklist progress:");
    checkbox.disabled = false;
  }
}