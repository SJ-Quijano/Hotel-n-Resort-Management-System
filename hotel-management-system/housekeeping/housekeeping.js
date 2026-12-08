(() => {
  "use strict";

  const CLEANING_STATUSES = ["dirty", "cleaning", "clean", "inspected"];
  const REQUEST_STATUSES = ["pending", "in_progress", "completed"];
  //NAVIGATIONS
  const VIEWS = new Map([  
    ["dashboard", "Dashboard"],
    ["room-status", "Room Status"],
    ["cleaning-tasks", "Cleaning Tasks"],
    ["staff-assignments", "Staff Assignments"],
    ["cleaning-checklist", "Cleaning Checklist"],
    ["room-inspection", "Room Inspection"],
    ["linen-supplies", "Linen & Supplies"],
    ["lost-found", "Lost & Found"],
    ["reports", "Housekeeping Reports"],
    ["settings", "Settings"]
  ]);
  const data = {
    rooms: [],
    tasks: [],
    requests: [],
    history: [],
    lostFound: [],
    reports: [],
    inventory: [],
    inventoryHistory: [],
    checklistTemplates: [],
    checklists: [],
    checklistItems: []
  };
  let currentUser;
  let toastTimer;

  function notify(message, type) {
    const toast = document.getElementById("toast");
    toast.textContent = message;
    toast.className = `hk-toast visible${type === "error" ? " error" : ""}`;
    window.clearTimeout(toastTimer);
    toastTimer = window.setTimeout(() => { toast.className = "hk-toast"; }, 4000);
  }

  function element(tag, className, text) {
    const node = document.createElement(tag);
    if (className) node.className = className;
    if (text !== undefined) node.textContent = text;
    return node;
  }

  function appendCell(row, value) {
    const cell = element("td", "", value === null || value === undefined || value === "" ? "—" : value);
    row.appendChild(cell);
    return cell;
  }

  function emptyRow(body, columns, message) {
    const row = document.createElement("tr");
    const cell = element("td", "empty-row", message);
    cell.colSpan = columns;
    row.appendChild(cell);
    body.appendChild(row);
  }

  function normalizedStatus(value) {
    return String(value).toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
  }

  function isValidInventoryUnit(value) {
    const unit = String(value || "").trim();
    return Boolean(unit) && !/^\d/.test(unit);
  }

  function formatInventoryQuantity(quantity, unit) {
    return isValidInventoryUnit(unit) ? `${quantity} ${String(unit).trim()}` : String(quantity);
  }

  function statusBadge(status, styleKey) {
    return element("span", `status-pill status-${normalizedStatus(styleKey || status)}`, status);
  }

  // Colours follow the meaning: "inspected" (shown as Clean) is the ready colour,
  // "clean" (shown as Awaiting inspection) uses the inspection colour.
  function cleaningBadge(status) {
    const key = { clean: "inspected", inspected: "clean" }[status] || (CLEANING_STATUSES.includes(status) ? status : "dirty");
    return statusBadge(cleaningLabel(status), key);
  }

  function priorityBadge(priority) {
    return element("span", `priority-pill priority-${normalizedStatus(priority)}`, priority);
  }

  // What people see. Stored values stay: dirty, cleaning, clean, inspected.
  // Flow: Dirty -> Cleaning -> Awaiting inspection -> Clean (only Clean can be booked).
  const CLEANING_LABELS = { dirty: "DIRTY", cleaning: "CLEANING", clean: "AWAITING INSPECTION", inspected: "CLEAN" };
  function cleaningLabel(status) {
    return CLEANING_LABELS[status] || "DIRTY";
  }

  function displayDate(value) {
    if (!value) return "—";
    const day = String(value).slice(0, 10);
    const parts = day.split("-").map(Number);
    if (parts.length !== 3 || parts.some(Number.isNaN)) return String(value);
    return new Intl.DateTimeFormat(undefined, { month: "short", day: "numeric", year: "numeric" })
      .format(new Date(parts[0], parts[1] - 1, parts[2]));
  }

  function displayTime(value) {
    if (!value) return "—";
    const date = new Date(value);
    return Number.isNaN(date.getTime())
      ? "—"
      : new Intl.DateTimeFormat(undefined, { hour: "numeric", minute: "2-digit" }).format(date);
  }

  function localDate(date = new Date()) {
    return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
  }

  function requestedView() {
    const view = window.location.hash.slice(1);
    return VIEWS.has(view) ? view : "dashboard";
  }

  function activateView(view, addHistory = false) {
    const page = VIEWS.has(view) ? view : "dashboard";
    if (addHistory && window.location.hash !== `#${page}`) {
      window.history.pushState(null, "", `#${page}`);
    }
    document.querySelectorAll("[data-page]").forEach((section) => {
      section.hidden = section.dataset.page !== page;
    });
    document.querySelectorAll("[data-page-link]").forEach((link) => {
      const active = link.dataset.pageLink === page;
      link.classList.toggle("active", active);
      if (active) link.setAttribute("aria-current", "page");
      else link.removeAttribute("aria-current");
    });
    document.getElementById("activeViewLabel").textContent = `HOUSEKEEPING · ${VIEWS.get(page).toUpperCase()}`;
    document.title = `LUNARA | ${VIEWS.get(page)}`;
    if (addHistory) window.scrollTo(0, 0);
  }

  function reportError(error, message) {
    console.error(message, error);
    notify(`${message} ${error.message || "Please try again."}`, "error");
  }

  function setFeatureState(id, message, isError = false) {
    const state = document.getElementById(id);
    state.hidden = !message;
    state.textContent = message || "";
    state.classList.toggle("error", isError);
  }

  function bindNavigation() {
    document.querySelector(".hk-nav").addEventListener("click", (event) => {
      const link = event.target.closest("a[data-page-link]");
      if (!link) return;
      event.preventDefault();
      activateView(link.dataset.pageLink, true);
    });
    window.addEventListener("popstate", () => activateView(requestedView()));
    window.addEventListener("hashchange", () => activateView(requestedView()));
    const logoutButton = document.getElementById("logoutButton");
    logoutButton.addEventListener("click", async () => {
      logoutButton.disabled = true;
      try {
        const signedOut = await RoleGuard.signOutWithConfirmation("../auth/index.html");
        if (!signedOut) logoutButton.disabled = false;
      } catch (error) {
        reportError(error, "Unable to log out:");
        logoutButton.disabled = false;
      }
    });
  }

  async function loadData() {
    const [roomsResult, tasksResult, reportsResult] = await Promise.all([
      sb.from("rooms")
        .select("id,room_number,status,cleaning_status,room_types(name)")
        .order("room_number"),
      sb.from("housekeeping_tasks")
        .select("id,room_id,task_type,status,cleaning_status,notes,scheduled_for,checkout_date,checkout_reservation_id,assigned_to,cleaned_at,created_at,rooms(room_number,room_types(name))")
        .order("scheduled_for", { ascending: true, nullsFirst: false }),
      sb.from("maintenance_requests")
        .select("id,room_id,title,description,priority,status,reported_on,created_at,rooms(room_number)")
        .like("title", "% · Housekeeping report")
        .order("created_at", { ascending: false })
    ]);
    const failed = [roomsResult, tasksResult].find((result) => result.error);
    if (failed) throw failed.error;

    data.rooms = (roomsResult.data || []).map((room) => ({
      id: room.id,
      number: room.room_number,
      type: room.room_types?.name || "Room",
      status: room.status,
      cleaningStatus: room.cleaning_status || "dirty",
      guest: "—"
    }));
    data.tasks = (tasksResult.data || []).map((task) => {
      const room = task.rooms || {};
      const checkout = Boolean(task.checkout_reservation_id);
      return {
        id: task.id,
        roomId: task.room_id,
        room: room.room_number || "—",
        roomType: room.room_types?.name || "Room",
        guest: checkout ? "Checked out" : "—",
        type: checkout ? "Check-out Cleaning" : String(task.task_type || "Cleaning").replaceAll("_", " "),
        staff: task.assigned_to ? "Assigned" : "Unassigned",
        assignedTo: task.assigned_to || "",
        priority: checkout ? "High" : "Normal",
        status: task.cleaning_status || "dirty",
        date: task.scheduled_for || task.created_at || task.checkout_date,
        time: task.scheduled_for || task.created_at,
        checkoutDate: task.checkout_date,
        notes: task.notes || "",
        isCheckout: checkout,
        isRequest: /^Guest (?:request|complaint)(?: \([^)]*\))?:/i.test(task.notes || ""),
        completedAt: task.cleaned_at
      };
    });
    data.requests = (tasksResult.data || [])
      .filter((task) => /^Guest (?:request|complaint)(?: \([^)]*\))?:/i.test(task.notes || ""))
      .map((task) => ({
        id: task.id,
        taskId: task.id,
        room: task.rooms?.room_number || "—",
        description: String(task.notes || "").replace(/^Guest (?:request|complaint)(?: \([^)]*\))?:\s*/i, ""),
        time: task.created_at,
        status: task.cleaning_status === "clean" || task.cleaning_status === "inspected"
          ? "completed"
          : task.cleaning_status === "cleaning" ? "in_progress" : "pending"
      }));
    if (reportsResult.error) console.error("Unable to load maintenance reports:", reportsResult.error);
    data.reports = (reportsResult.data || []).map((report) => ({
      id: report.id,
      room: report.rooms?.room_number || "—",
      category: String(report.title || "Maintenance report").replace(/ · Housekeeping report$/, ""),
      description: report.description || "",
      date: report.reported_on || report.created_at
    }));
    data.history = data.tasks
      .filter((task) => !task.isRequest && ["clean", "inspected"].includes(task.status))
      .map((task) => ({
        taskId: task.id,
        room: task.room,
        type: task.type,
        staff: task.staff,
        date: task.completedAt || task.date,
        status: task.status
      }));

    renderAll();
    document.getElementById("storageNotice").hidden = true;
    await loadFeatureData();
  }

  async function loadFeatureData() {
    setFeatureState("lostFoundState", "Loading Lost & Found records...");
    setFeatureState("inventoryState", "Loading linen and supplies...");
    setFeatureState("checklistState", "Loading cleaning checklists...");
    const [lostResult, inventoryResult, transactionResult, templateResult, checklistResult, checklistItemResult] = await Promise.all([
      sb.from("housekeeping_lost_found")
        .select("id,item_name,description,found_location,room_id,date_found,reported_by,reported_by_name,item_status,claimant_name,claimant_contact,date_returned")
        .order("date_found", { ascending: false }),
      sb.from("housekeeping_inventory_items")
        .select("id,item_name,category,unit,current_stock,minimum_stock,created_at")
        .order("item_name"),
      sb.from("housekeeping_inventory_transactions")
        .select("id,item_id,movement_type,quantity,notes,performed_by,created_at")
        .order("created_at", { ascending: false })
        .limit(100),
      sb.from("housekeeping_checklist_templates")
        .select("id,template_key,template_name,active,housekeeping_checklist_template_items(id,item_text,sort_order)")
        .eq("active", true)
        .order("template_name"),
      sb.from("housekeeping_checklists")
        .select("id,room_id,task_id,template_id,assigned_to,status,started_at,completed_at,remarks,created_at")
        .order("created_at", { ascending: false }),
      sb.from("housekeeping_checklist_items")
        .select("id,checklist_id,item_text,is_completed,completed_by,completed_at,sort_order")
        .order("sort_order")
    ]);

    if (lostResult.error) {
      data.lostFound = [];
      console.error("Unable to load Lost & Found records:", lostResult.error);
      setFeatureState("lostFoundState", `Unable to load Lost & Found records. Apply the Housekeeping records migration in Supabase. Details: ${lostResult.error.message}`, true);
    } else {
      data.lostFound = lostResult.data || [];
      setFeatureState("lostFoundState", "");
    }

    const inventoryError = inventoryResult.error || transactionResult.error;
    if (inventoryError) {
      data.inventory = [];
      data.inventoryHistory = [];
      console.error("Unable to load housekeeping inventory:", inventoryError);
      setFeatureState("inventoryState", `Unable to load linen and supplies. Apply the Housekeeping records migration in Supabase. Details: ${inventoryError.message}`, true);
    } else {
      data.inventory = inventoryResult.data || [];
      data.inventoryHistory = transactionResult.data || [];
      const invalidUnits = data.inventory.filter((item) => !isValidInventoryUnit(item.unit)).length;
      setFeatureState("inventoryState", invalidUnits
        ? `${invalidUnits} supply item(s) need a unit word such as "pieces" (a number was saved instead). Click Edit on each one and type the unit; stock quantities are unchanged.`
        : "");
    }

    const checklistError = templateResult.error || checklistResult.error || checklistItemResult.error;
    if (checklistError) {
      data.checklistTemplates = [];
      data.checklists = [];
      data.checklistItems = [];
      console.error("Unable to load cleaning checklists:", checklistError);
      setFeatureState("checklistState", `Unable to load cleaning checklists. Apply the Housekeeping records migration in Supabase. Details: ${checklistError.message}`, true);
    } else {
      data.checklistTemplates = (templateResult.data || []).map((template) => ({
        ...template,
        items: (template.housekeeping_checklist_template_items || [])
          .slice()
          .sort((a, b) => a.sort_order - b.sort_order)
      }));
      data.checklists = checklistResult.data || [];
      data.checklistItems = checklistItemResult.data || [];
      setFeatureState("checklistState", "");
    }

    populateFeatureSelects();
    renderLostFound();
    renderInventory();
    renderInventoryHistory();
    renderChecklists();
    renderLowStock();
  }

  function fillSelect(select, placeholder, options, selectedValue) {
    select.replaceChildren();
    const empty = element("option", "", placeholder);
    empty.value = "";
    select.appendChild(empty);
    options.forEach((optionData) => {
      const option = element("option", "", optionData.label);
      option.value = String(optionData.value);
      select.appendChild(option);
    });
    if (selectedValue && options.some((optionData) => String(optionData.value) === String(selectedValue))) {
      select.value = String(selectedValue);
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

  const BASE_CATEGORIES = ["Bedsheets", "Pillowcases", "Towels", "Blankets", "Toiletries", "Cleaning Supplies"];

  function ensureCategoryOption(name) {
    const select = document.getElementById("inventoryCategory");
    if (!name || [...select.options].some((option) => option.value === name)) return;
    const option = element("option", "", name);
    option.value = name;
    select.insertBefore(option, select.querySelector("option[value='__other__']"));
  }

  function refreshCategoryOptions() {
    BASE_CATEGORIES.forEach(ensureCategoryOption);
    data.inventory.forEach((item) => ensureCategoryOption(item.category));
  }

  function renderInventory() {
    refreshCategoryOptions();
    const body = document.getElementById("inventoryBody");
    body.replaceChildren();
    if (!data.inventory.length) {
      emptyRow(body, 8, "No housekeeping inventory items have been recorded.");
      return;
    }
    data.inventory.forEach((item) => {
      const row = document.createElement("tr");
      row.dataset.itemId = item.id;
      appendCell(row, item.item_name);
      appendCell(row, item.category);
      appendCell(row, item.current_stock);
      const unitCell = appendCell(row, isValidInventoryUnit(item.unit) ? String(item.unit).trim() : "");
      if (!isValidInventoryUnit(item.unit)) {
        unitCell.title = `Stored unit label: ${item.unit}. Edit this item to correct it.`;
        unitCell.classList.add("invalid-unit-label");
      }
      appendCell(row, item.minimum_stock);
      const state = Number(item.current_stock) <= Number(item.minimum_stock) ? "LOW STOCK" : "IN STOCK";
      const statusCell = document.createElement("td");
      statusCell.appendChild(statusBadge(state));
      row.appendChild(statusCell);
      const movementCell = document.createElement("td");
      const movement = element("div", "hk-stock-movement");
      const quantity = element("input", "hk-stock-quantity");
      quantity.type = "number";
      quantity.min = "1";
      quantity.step = "1";
      quantity.value = "1";
      quantity.setAttribute("aria-label", `Stock movement quantity for ${item.item_name}`);
      const notes = element("input", "hk-stock-notes");
      notes.maxLength = 200;
      notes.placeholder = "Optional note";
      notes.setAttribute("aria-label", `Stock movement note for ${item.item_name}`);
      const stockIn = element("button", "hk-button hk-button-primary hk-button-small", "Stock in");
      stockIn.type = "button";
      stockIn.dataset.action = "stock-in";
      stockIn.dataset.itemId = item.id;
      const stockOut = element("button", "hk-button hk-button-secondary hk-button-small", "Stock out");
      stockOut.type = "button";
      stockOut.dataset.action = "stock-out";
      stockOut.dataset.itemId = item.id;
      movement.append(quantity, notes, stockIn, stockOut);
      movementCell.appendChild(movement);
      row.appendChild(movementCell);
      const actions = document.createElement("td");
      const group = element("div", "task-actions");
      const edit = element("button", "hk-button hk-button-secondary hk-button-small", "Edit");
      edit.type = "button";
      edit.dataset.action = "edit-inventory";
      edit.dataset.itemId = item.id;
      const remove = element("button", "hk-button hk-button-danger hk-button-small", "Delete");
      remove.type = "button";
      remove.dataset.action = "delete-inventory";
      remove.dataset.itemId = item.id;
      group.append(edit, remove);
      actions.appendChild(group);
      row.appendChild(actions);
      body.appendChild(row);
    });
  }

  function renderInventoryHistory() {
    const body = document.getElementById("inventoryHistoryBody");
    body.replaceChildren();
    if (!data.inventoryHistory.length) {
      emptyRow(body, 6, "No stock movements have been recorded.");
      return;
    }
    data.inventoryHistory.forEach((record) => {
      const item = data.inventory.find((entry) => String(entry.id) === String(record.item_id));
      const row = document.createElement("tr");
      appendCell(row, `${displayDate(record.created_at)} · ${displayTime(record.created_at)}`);
      appendCell(row, item?.item_name || "Deleted item");
      appendCell(row, record.movement_type === "in" ? "Stock in" : "Stock out");
      appendCell(row, formatInventoryQuantity(record.quantity, item?.unit));
      appendCell(row, record.performed_by === currentUser.id ? currentUser.email || "You" : "Housekeeping staff");
      appendCell(row, record.notes);
      body.appendChild(row);
    });
  }

  function renderLowStock() {
    const list = document.getElementById("lowStockList");
    list.replaceChildren();
    const inventoryState = document.getElementById("inventoryState");
    if (inventoryState.classList.contains("error")) {
      list.appendChild(element("li", "hk-empty-note", "Inventory is unavailable. See Linen & Supplies for connection details."));
      return;
    }
    const lowStock = data.inventory.filter((item) => Number(item.current_stock) <= Number(item.minimum_stock));
    if (!lowStock.length) {
      list.appendChild(element("li", "hk-empty-note", "No housekeeping supplies are currently at or below minimum stock."));
      return;
    }
    lowStock.forEach((item) => {
      const entry = document.createElement("li");
      const copy = element("div", "hk-activity-copy");
      copy.append(
        element("strong", "", item.item_name),
        element("small", "", `${formatInventoryQuantity(item.current_stock, item.unit)} on hand · minimum ${formatInventoryQuantity(item.minimum_stock, item.unit)}`)
      );
      entry.appendChild(copy);
      list.appendChild(entry);
    });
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

  function appendActivity(list, title, detail, time) {
    const item = document.createElement("li");
    const copy = element("div", "hk-activity-copy");
    copy.appendChild(element("strong", "", title));
    copy.appendChild(element("small", "", detail));
    item.append(copy, element("time", "hk-activity-time", displayTime(time)));
    list.appendChild(item);
  }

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

  function renderInspections() {
    const body = document.getElementById("inspectionBody");
    body.replaceChildren();
    const tasks = data.tasks.filter((task) => !task.isRequest && task.status === "clean");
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
      const button = element("button", "hk-button hk-button-primary hk-button-small", "Approve · mark Clean");
      button.type = "button";
      button.dataset.action = "inspect-task";
      button.dataset.taskId = task.id;
      action.appendChild(button);
      row.appendChild(action);
      body.appendChild(row);
    });
  }

  function renderTasks() {
    const body = document.getElementById("tasksBody");
    body.replaceChildren();
    const tasks = data.tasks.filter((task) => !task.isRequest);
    if (!tasks.length) {
      emptyRow(body, 9, "No room cleaning tasks are assigned.");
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
      const actionGroup = element("div", "task-actions");
      const select = element("select", "status-select");
      select.setAttribute("aria-label", `New cleaning status for room ${task.room}`);
      CLEANING_STATUSES.forEach((status) => {
        const option = element("option", "", cleaningLabel(status));
        option.value = status;
        select.appendChild(option);
      });
      select.value = CLEANING_STATUSES.includes(task.status) ? task.status : "dirty";
      const button = element("button", "hk-button hk-button-primary hk-button-small", "Update");
      button.type = "button";
      button.dataset.action = "update-task";
      button.dataset.taskId = task.id;
      actionGroup.append(select, button);
      actionCell.appendChild(actionGroup);
      row.appendChild(actionCell);
      body.appendChild(row);
    });
  }

  function roomLabel(room) {
    if (["maintenance", "out_of_service", "inactive"].includes(room.status)) return "Under Maintenance";
    if (room.status === "occupied") return "Occupied";
    return cleaningLabel(room.cleaningStatus);
  }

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
      grid.appendChild(card);
    });
  }

  function renderSchedule() {
    const body = document.getElementById("scheduleBody");
    body.replaceChildren();
    const tasks = data.tasks.filter((task) => !task.isRequest)
      .sort((a, b) => String(a.date || "").localeCompare(String(b.date || "")));
    if (!tasks.length) {
      emptyRow(body, 5, "Your schedule is clear. No assigned tasks yet.");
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
      const group = element("div", "task-actions");
      const select = element("select", "status-select");
      select.setAttribute("aria-label", `New request status for ${request.id}`);
      REQUEST_STATUSES.forEach((status) => {
        const option = element("option", "", status.replaceAll("_", " "));
        option.value = status;
        select.appendChild(option);
      });
      select.value = request.status;
      const button = element("button", "hk-button hk-button-primary hk-button-small", "Update");
      button.type = "button";
      button.dataset.action = "update-request";
      button.dataset.requestId = request.id;
      group.append(select, button);
      actionCell.appendChild(group);
      row.appendChild(actionCell);
      body.appendChild(row);
    });
  }

  function renderReports() {
    const body = document.getElementById("reportsBody");
    body.replaceChildren();
    if (!data.reports.length) {
      emptyRow(body, 4, "No maintenance or damage reports submitted yet.");
      return;
    }
    data.reports.forEach((report) => {
      const row = document.createElement("tr");
      appendCell(row, report.room);
      appendCell(row, report.category);
      appendCell(row, report.description);
      appendCell(row, displayDate(report.date));
      body.appendChild(row);
    });
  }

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

  async function updateTask(button) {
    const task = data.tasks.find((entry) => String(entry.id) === button.dataset.taskId);
    const select = button.closest("tr").querySelector("select");
    if (!task || !select || !CLEANING_STATUSES.includes(select.value)) {
      notify("That cleaning task could not be updated. Refresh and try again.", "error");
      return;
    }
    button.disabled = true;
    try {
      const { data: updated, error } = await sb.from("housekeeping_tasks")
        .update({ cleaning_status: select.value, assigned_to: currentUser.id })
        .eq("id", task.id)
        .select("id")
        .maybeSingle();
      if (error) throw error;
      if (!updated) throw new Error("No task was updated. Check your housekeeping access and try again.");
      await loadData();
      notify(`Room ${task.room} updated to ${cleaningLabel(select.value)}.`);
    } catch (error) {
      reportError(error, "Unable to update the cleaning task:");
      button.disabled = false;
    }
  }

  async function inspectTask(button) {
    const task = data.tasks.find((entry) => String(entry.id) === button.dataset.taskId);
    if (!task || task.isRequest || task.status !== "clean") {
      notify("That room is not awaiting inspection. Refresh and try again.", "error");
      return;
    }
    button.disabled = true;
    try {
      const { data: updated, error } = await sb.from("housekeeping_tasks")
        .update({ cleaning_status: "inspected", assigned_to: currentUser.id })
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

  async function updateRequest(button) {
    const request = data.requests.find((entry) => String(entry.id) === button.dataset.requestId);
    const select = button.closest("tr").querySelector("select");
    const cleaningStatus = {
      pending: "dirty",
      in_progress: "cleaning",
      completed: "clean"
    }[select?.value];
    if (!request || !cleaningStatus) {
      notify("That request could not be updated. Refresh and try again.", "error");
      return;
    }
    button.disabled = true;
    try {
      const { data: updated, error } = await sb.from("housekeeping_tasks")
        .update({ cleaning_status: cleaningStatus, assigned_to: currentUser.id })
        .eq("id", request.taskId)
        .select("id")
        .maybeSingle();
      if (error) throw error;
      if (!updated) throw new Error("No request was updated. Check your housekeeping access and try again.");
      await loadData();
      notify(`Request ${request.id} updated.`);
    } catch (error) {
      reportError(error, "Unable to update the cleaning request:");
      button.disabled = false;
    }
  }

  async function handleRequestSubmit(event) {
    event.preventDefault();
    const form = event.currentTarget;
    const formData = new FormData(form);
    const roomNumber = String(formData.get("room") || "").trim();
    const description = String(formData.get("description") || "").trim();
    const room = data.rooms.find((entry) => entry.number === roomNumber);
    if (!room || !description) {
      notify("Choose a room and enter a request description.", "error");
      return;
    }

    try {
      const { error } = await sb.from("housekeeping_tasks").insert({
        room_id: room.id,
        task_type: "cleaning",
        notes: `Guest request: ${description}`,
        cleaning_status: "dirty"
      });
      if (error) throw error;
      await loadData();
      form.reset();
      notify(`Cleaning request for room ${room.number} added.`);
    } catch (error) {
      reportError(error, "Unable to save the cleaning request:");
    }
  }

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
        reported_on: date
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

  function editInventoryItem(itemId) {
    const item = data.inventory.find((entry) => String(entry.id) === String(itemId));
    if (!item) return;
    const form = document.getElementById("inventoryForm");
    form.dataset.editingId = item.id;
    form.elements.namedItem("item_name").value = item.item_name;
    ensureCategoryOption(item.category);
    form.elements.namedItem("category").value = item.category;
    form.elements.namedItem("unit").value = isValidInventoryUnit(item.unit) ? item.unit : "";
    form.elements.namedItem("opening_stock").value = 0;
    form.elements.namedItem("opening_stock").disabled = true;
    form.elements.namedItem("minimum_stock").value = item.minimum_stock;
    document.getElementById("inventoryFormTitle").textContent = "Edit inventory item";
    document.getElementById("inventorySubmit").textContent = "Save changes";
    document.getElementById("inventoryCancel").hidden = false;
    form.scrollIntoView({ behavior: "smooth", block: "start" });
  }

  function resetInventoryForm() {
    const form = document.getElementById("inventoryForm");
    form.reset();
    delete form.dataset.editingId;
    form.elements.namedItem("opening_stock").disabled = false;
    document.getElementById("inventoryFormTitle").textContent = "Add an inventory item";
    document.getElementById("inventorySubmit").textContent = "＋ Add item";
    document.getElementById("inventoryCancel").hidden = true;
  }

  async function handleInventorySubmit(event) {
    event.preventDefault();
    const form = event.currentTarget;
    const values = new FormData(form);
    const itemName = String(values.get("item_name") || "").trim();
    const category = String(values.get("category") || "").trim();
    const unit = String(values.get("unit") || "").trim();
    const minimumStock = Number(values.get("minimum_stock"));
    const editingId = form.dataset.editingId;
    const openingStock = Number(values.get("opening_stock"));
    if (!itemName || !category || !isValidInventoryUnit(unit) || !Number.isInteger(minimumStock) || minimumStock < 0 ||
        (!editingId && (!Number.isInteger(openingStock) || openingStock < 0))) {
      notify("Enter an item, category, a unit label that does not start with a quantity, and valid non-negative stock quantities.", "error");
      return;
    }

    const button = document.getElementById("inventorySubmit");
    button.disabled = true;
    try {
      if (editingId) {
        const { data: updated, error } = await sb.from("housekeeping_inventory_items")
          .update({ item_name: itemName, category, unit, minimum_stock: minimumStock, updated_at: new Date().toISOString() })
          .eq("id", editingId)
          .select("id")
          .maybeSingle();
        if (error) throw error;
        if (!updated) throw new Error("No inventory item was updated. Check your access and try again.");
      } else {
        const { error } = await sb.rpc("create_housekeeping_inventory_item", {
          p_item_name: itemName,
          p_category: category,
          p_unit: unit,
          p_minimum_stock: minimumStock,
          p_opening_stock: openingStock
        });
        if (error) throw error;
      }
      await loadFeatureData();
      resetInventoryForm();
      notify(editingId ? "Inventory item updated." : "Inventory item added.");
    } catch (error) {
      reportError(error, "Unable to save the inventory item:");
    } finally {
      button.disabled = false;
    }
  }

  async function deleteInventoryItem(itemId) {
    const item = data.inventory.find((entry) => String(entry.id) === String(itemId));
    if (!item || !window.confirm(`Delete ${item.item_name}? Items with stock history cannot be deleted.`)) return;
    try {
      const { data: deleted, error } = await sb.from("housekeeping_inventory_items")
        .delete()
        .eq("id", itemId)
        .select("id")
        .maybeSingle();
      if (error) throw error;
      if (!deleted) throw new Error("The item was not deleted. Check your access and try again.");
      await loadFeatureData();
      const state = document.getElementById("inventoryState");
      if (state.classList.contains("error")) {
        notify("Supply item deleted, but the list could not be refreshed. See the Linen & Supplies message.", "error");
        return;
      }
      notify("Inventory item deleted.");
    } catch (error) {
      if (error && (error.code === "23503" || /foreign key/i.test(error.message || ""))) {
        notify("This item has stock history, so it can't be deleted. Its history is kept for your records.", "error");
        return;
      }
      reportError(error, "Unable to delete the inventory item:");
    }
  }

  async function recordInventoryMovement(button) {
    const row = button.closest("tr");
    const quantity = Number(row.querySelector(".hk-stock-quantity").value);
    const notes = row.querySelector(".hk-stock-notes").value.trim();
    if (!Number.isInteger(quantity) || quantity <= 0) {
      notify("Enter a stock movement quantity greater than zero.", "error");
      return;
    }
    button.disabled = true;
    try {
      const { error } = await sb.rpc("record_housekeeping_inventory_movement", {
        p_item_id: button.dataset.itemId,
        p_movement_type: button.dataset.action === "stock-in" ? "in" : "out",
        p_quantity: quantity,
        p_notes: notes || null
      });
      if (error) throw error;
      await loadFeatureData();
      notify("Inventory stock movement recorded.");
    } catch (error) {
      reportError(error, "Unable to record the stock movement:");
      button.disabled = false;
    }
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

  function bindEvents() {
    document.getElementById("tasksBody").addEventListener("click", (event) => {
      const button = event.target.closest("[data-action='update-task']");
      if (button) void updateTask(button);
    });
    document.getElementById("requestsBody").addEventListener("click", (event) => {
      const button = event.target.closest("[data-action='update-request']");
      if (button) void updateRequest(button);
    });
    document.getElementById("inspectionBody").addEventListener("click", (event) => {
      const button = event.target.closest("[data-action='inspect-task']");
      if (button) void inspectTask(button);
    });
    document.getElementById("requestForm").addEventListener("submit", (event) => void handleRequestSubmit(event));
    document.getElementById("reportForm").addEventListener("submit", (event) => void handleReportSubmit(event));
    document.getElementById("lostFoundForm").addEventListener("submit", (event) => void handleLostFoundSubmit(event));
    document.getElementById("lostFoundCancel").addEventListener("click", resetLostFoundForm);
    document.getElementById("lostFoundSearch").addEventListener("input", renderLostFound);
    document.getElementById("lostFoundFilter").addEventListener("change", renderLostFound);
    document.getElementById("lostFoundBody").addEventListener("click", (event) => {
      const button = event.target.closest("button[data-action]");
      if (!button) return;
      if (button.dataset.action === "edit-lost-item") editLostFoundRecord(button.dataset.recordId);
      if (button.dataset.action === "delete-lost-item") void deleteLostFoundRecord(button.dataset.recordId);
    });

    document.getElementById("inventoryForm").addEventListener("submit", (event) => void handleInventorySubmit(event));
    document.getElementById("inventoryCancel").addEventListener("click", resetInventoryForm);
    const categorySelect = document.getElementById("inventoryCategory");
    let lastCategory = "";
    categorySelect.addEventListener("focus", () => { lastCategory = categorySelect.value; });
    categorySelect.addEventListener("change", () => {
      if (categorySelect.value !== "__other__") return;
      const name = (window.prompt("New category name:") || "").trim().slice(0, 80);
      if (!name) {
        categorySelect.value = lastCategory;
        return;
      }
      ensureCategoryOption(name);
      categorySelect.value = name;
    });
    document.getElementById("inventoryBody").addEventListener("click", (event) => {
      const button = event.target.closest("button[data-action]");
      if (!button) return;
      if (button.dataset.action === "edit-inventory") editInventoryItem(button.dataset.itemId);
      if (button.dataset.action === "delete-inventory") void deleteInventoryItem(button.dataset.itemId);
      if (button.dataset.action === "stock-in" || button.dataset.action === "stock-out") void recordInventoryMovement(button);
    });

    document.getElementById("checklistForm").addEventListener("submit", (event) => void handleChecklistSubmit(event));
    document.getElementById("checklistRoom").addEventListener("change", populateChecklistTasks);
    document.getElementById("checklistTask").addEventListener("change", updateChecklistSubmitLabel);
    document.getElementById("checklistList").addEventListener("change", (event) => {
      const checkbox = event.target.closest("input[data-action='toggle-checklist-item']");
      if (checkbox) void toggleChecklistItem(checkbox);
    });

    ["historySearch", "historyFilter", "historyTypeFilter"].forEach((id) => {
      document.getElementById(id).addEventListener(id === "historySearch" ? "input" : "change", renderHistory);
    });
  }

  async function initialize() {
    activateView(requestedView());
    if (!(await RoleGuard.require("staff", ["housekeeping", "manager", "admin"]))) return;
    const role = await RoleGuard.getRole();
    if (!role) {
      window.location.replace("../auth/index.html");
      return;
    }
    const { data: userData, error: userError } = await sb.auth.getUser();
    if (userError) throw userError;
    if (!userData.user) throw new Error("Your session has expired. Sign in again.");
    currentUser = userData.user;
    bindNavigation();

    document.getElementById("todayLabel").textContent = new Intl.DateTimeFormat(undefined, {
      weekday: "long", month: "long", day: "numeric"
    }).format(new Date());
    document.getElementById("reportDate").value = localDate();
    bindEvents();
    await loadData();
  }

  initialize().catch((error) => {
    console.error("Unable to initialize the housekeeping dashboard:", error);
    const notice = document.getElementById("storageNotice");
    notice.textContent = `Unable to load synchronized housekeeping data: ${error.message}`;
    notice.hidden = false;
  });
})();