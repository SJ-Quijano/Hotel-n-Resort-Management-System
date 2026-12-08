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
  const STATUSES = ["Pending", "Assigned", "In Progress", "Completed"];
  const EQUIPMENT_CATEGORIES = new Set([
    "Air Conditioning",
    "Electrical Problems",
    "Appliance Problems",
    "General Facility Repairs"
  ]);
  const VIEWS = new Map([
    ["dashboard", "Dashboard"],
    ["maintenance-requests", "Maintenance Requests"],
    ["work-orders", "Work Orders"],
    ["maintenance-staff", "Maintenance Staff"],
    ["facilities-equipment", "Facilities & Equipment"],
    ["preventive-maintenance", "Preventive Maintenance"],
    ["spare-parts", "Spare Parts & Inventory"],
    ["repair-history", "Repair History"],
    ["reports", "Maintenance Reports"],
    ["settings", "Settings"]
  ]);
  const LEGACY_SAMPLE_SCHEDULE_IDS = new Set(["MS-2601", "MS-2602", "MS-2603"]);
  const today = localDate(new Date());

  let data = {
    requests: [],
    schedule: [],
    activities: [],
    rooms: [],
    spareParts: [],
    inventoryTransactions: [],
    inventoryError: null,
    maintenanceStaffOnDuty: null
  };
  let currentUser;
  let currentUserName = "";
  let currentRole = "";
  let storageWarning = "";
  let toastTimer;
  let viewedRequestId = "";
  const $ = (id) => document.getElementById(id);

  function requestedView() {
    const view = window.location.hash.slice(1);
    return VIEWS.has(view) ? view : "dashboard";
  }

  function activateView(view, addHistory) {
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
    $("activeViewLabel").textContent = `MAINTENANCE · ${VIEWS.get(page).toUpperCase()}`;
    document.title = `LUNARA | ${VIEWS.get(page)}`;
    if (addHistory) window.scrollTo(0, 0);
  }

  function localDate(date) {
    const year = date.getFullYear();
    const month = String(date.getMonth() + 1).padStart(2, "0");
    const day = String(date.getDate()).padStart(2, "0");
    return `${year}-${month}-${day}`;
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

  function bindNavigation() {
    document.querySelector(".mt-nav").addEventListener("click", (event) => {
      const link = event.target.closest("a[data-page-link]");
      if (!link) return;
      event.preventDefault();
      activateView(link.dataset.pageLink, true);
    });
    window.addEventListener("popstate", () => activateView(requestedView()));
    window.addEventListener("hashchange", () => activateView(requestedView()));
    const logoutButton = $("logoutButton");
    logoutButton.addEventListener("click", async () => {
      logoutButton.disabled = true;
      try {
        const signedOut = await RoleGuard.signOutWithConfirmation("../auth/index.html");
        if (!signedOut) logoutButton.disabled = false;
      } catch (error) {
        console.error("Unable to sign out:", error);
        notify(`Unable to log out: ${error.message}`, "error");
        logoutButton.disabled = false;
      }
    });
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
    const parts = String(value).slice(0, 10).split("-").map(Number);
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

  function parseRequestTitle(value) {
    const category = CATEGORIES.find((item) => value.startsWith(`${item} · `));
    return category
      ? { category, title: value.slice(category.length + 3) }
      : { category: "General Facility Repairs", title: value };
  }

  function encodeRequestTitle(category, title) {
    return `${category} · ${title}`;
  }

  function parseRequestDescription(value, roomNumber) {
    const details = /^Location: ([^\r\n]*)\r?\nDue date: ([^\r\n]*)\r?\n\r?\n([\s\S]*)$/.exec(value || "");
    return {
      location: details?.[1] || (roomNumber ? `Room ${roomNumber}` : "Common area"),
      dueDate: details?.[2] || "",
      description: details?.[3] || value || ""
    };
  }

  function encodeRequestDescription(location, dueDate, description) {
    return `Location: ${location}\nDue date: ${dueDate}\n\n${description}`;
  }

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

  function databaseStatus(status) {
    if (status === "In Progress") return "in_progress";
    if (status === "Completed") return "resolved";
    if (status === "Cancelled") return "cancelled";
    return "open";
  }

  function displayPriority(priority) {
    const value = String(priority || "").toLowerCase();
    if (value === "normal" || value === "medium") return "Medium";
    return PRIORITIES.find((item) => item.toLowerCase() === value) || "Medium";
  }

  function databasePriority(priority) {
    return priority === "Medium" ? "normal" : priority.toLowerCase();
  }

  function mapRequest(record) {
    const roomNumber = record.rooms?.room_number || "";
    const details = parseRequestDescription(record.description, roomNumber);
    const parsedTitle = parseRequestTitle(record.title || "Maintenance request");
    const status = displayStatus(record.status, record.assigned_to);
    return {
      id: record.id,
      title: parsedTitle.title,
      description: details.description,
      location: details.location,
      room: roomNumber,
      category: parsedTitle.category,
      priority: displayPriority(record.priority),
      dateReported: String(record.created_at || "").slice(0, 10),
      reportedBy: record.reported_by === currentUser.id ? currentUserName : "Staff",
      assignedTo: record.assigned_to || "",
      technician: record.assigned_to
        ? record.assigned_to === currentUser.id ? currentUserName : "Assigned staff"
        : "",
      dueDate: details.dueDate,
      status,
      completedAt: record.resolved_at || "",
      createdAt: record.created_at || ""
    };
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

  async function loadData() {
    const [requestsResult, roomsResult] = await Promise.all([
      sb.from("maintenance_requests")
        .select("id,title,priority,status,description,created_at,reported_by,assigned_to,room_id,resolved_at,rooms(room_number)")
        .order("created_at", { ascending: false }),
      sb.from("rooms")
        .select("id,room_number")
        .order("room_number")
    ]);
    const failed = [requestsResult, roomsResult].find((result) => result.error);
    if (failed) throw failed.error;

    data.rooms = roomsResult.data || [];
    $("roomOptions").replaceChildren(...data.rooms.map((room) => {
      const option = document.createElement("option");
      option.value = room.room_number;
      return option;
    }));
    data.requests = (requestsResult.data || []).map(mapRequest);
    data.activities = data.requests.slice(0, 12).map((request) => ({
      id: request.id,
      action: request.status === "Completed" ? "completed" : request.assignedTo ? "assigned" : "reported",
      title: request.title,
      detail: request.location,
      time: request.completedAt || request.createdAt
    }));
    renderAll();
    await Promise.all([loadInventoryData(), loadMaintenanceDuty()]);
  }

  function renderMaintenanceDuty() {
    const staff = data.maintenanceStaffOnDuty;
    $("staffOnDutyCount").textContent = staff === null ? "—" : String(staff.length);
    const startButton = $("startShiftButton");
    const endButton = $("endShiftButton");
    const status = $("maintenanceShiftStatus");
    if (staff === null) {
      status.textContent = "Maintenance shift records are unavailable. Apply the Maintenance staff shifts migration.";
      startButton.hidden = currentRole !== "maintenance";
      endButton.hidden = currentRole !== "maintenance";
      startButton.disabled = true;
      endButton.disabled = true;
      return;
    }

    const ownShift = staff.find((shift) => String(shift.staff_id) === String(currentUser.id));
    const canManageOwnShift = currentRole === "maintenance";
    startButton.hidden = !canManageOwnShift;
    endButton.hidden = !canManageOwnShift;
    startButton.disabled = !canManageOwnShift || Boolean(ownShift);
    endButton.disabled = !canManageOwnShift || !ownShift;
    status.textContent = ownShift
      ? `You are On Duty since ${formatDateTime(ownShift.shift_started_at)}.`
      : canManageOwnShift
        ? "You are Off Duty. Start a shift to be counted as On Duty."
        : "Counts include active Maintenance staff with an open shift record.";
  }

  async function loadMaintenanceDuty() {
    const { data: staff, error } = await sb.rpc("get_maintenance_staff_on_duty");
    if (error) {
      data.maintenanceStaffOnDuty = null;
      console.error("Unable to load Maintenance shift records:", error);
      renderMaintenanceDuty();
      return false;
    }
    data.maintenanceStaffOnDuty = staff || [];
    renderMaintenanceDuty();
    return true;
  }

  async function changeMaintenanceShift(startShift) {
    const button = $(startShift ? "startShiftButton" : "endShiftButton");
    button.disabled = true;
    try {
      const { data: result, error } = await sb.rpc(
        startShift ? "start_maintenance_staff_shift" : "end_maintenance_staff_shift"
      );
      if (error) throw error;
      if (!startShift && !result) {
        await loadMaintenanceDuty();
        notify("You do not have an active shift to end.", "error");
        return;
      }

      const refreshed = await loadMaintenanceDuty();
      if (!refreshed) {
        notify("Shift saved, but the on-duty list could not be refreshed.", "error");
        return;
      }
      notify(startShift ? "Maintenance shift started." : "Maintenance shift ended.");
    } catch (error) {
      console.error("Unable to update the Maintenance shift:", error);
      notify(`Unable to ${startShift ? "start" : "end"} your shift: ${error.message}`, "error");
    } finally {
      renderMaintenanceDuty();
    }
  }

  function setInventoryState(message, isError = false) {
    const state = $("inventoryState");
    state.hidden = !message;
    state.textContent = message || "";
    state.classList.toggle("error", isError);
  }

  async function loadInventoryData() {
    setInventoryState("Loading spare-parts inventory...");
    const [partsResult, transactionsResult] = await Promise.all([
      sb.from("maintenance_spare_parts")
        .select("id,part_name,category,description,quantity_available,unit_of_measure,minimum_stock_level,supplier,unit_cost,storage_location,date_added,last_updated")
        .order("part_name"),
      sb.from("maintenance_inventory_transactions")
        .select("id,spare_part_id,movement_type,quantity,maintenance_request_id,notes,performed_by,created_at")
        .order("created_at", { ascending: false })
        .limit(250)
    ]);

    const failed = partsResult.error || transactionsResult.error;
    if (failed) {
      data.inventoryError = failed;
      data.spareParts = [];
      data.inventoryTransactions = [];
      console.error("Unable to load Maintenance spare-parts inventory:", failed);
      setInventoryState(`Unable to load spare-parts inventory. Apply the Maintenance inventory migration in Supabase. Details: ${failed.message}`, true);
    } else {
      data.inventoryError = null;
      data.spareParts = partsResult.data || [];
      data.inventoryTransactions = transactionsResult.data || [];
      setInventoryState("");
    }

    populateInventoryControls();
    renderSpareParts();
    renderInventoryHistory();
    renderLowStockParts();
    return !failed;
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

  function isOpenRequest(request) {
    return request.status !== "Completed" && request.status !== "Cancelled";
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
    $("staffOnDutyCount").textContent = data.maintenanceStaffOnDuty === null
      ? "—"
      : String(data.maintenanceStaffOnDuty.length);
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

  function populateInventoryControls() {
    const categoryFilter = $("partCategoryFilter");
    const selectedCategory = categoryFilter.value;
    const categories = [...new Set(data.spareParts.map((part) => part.category).filter(Boolean))].sort();
    populateSelect(categoryFilter, categories, "All categories");
    categoryFilter.value = categories.includes(selectedCategory) ? selectedCategory : "";

    const movementPart = $("movementPart");
    const selectedPart = movementPart.value;
    movementPart.replaceChildren();
    const partPlaceholder = node("option", "", data.spareParts.length ? "Choose a spare part" : "No spare parts available");
    partPlaceholder.value = "";
    movementPart.appendChild(partPlaceholder);
    data.spareParts.forEach((part) => {
      const option = node("option", "", `${part.part_name} · ${part.quantity_available} ${part.unit_of_measure}`);
      option.value = part.id;
      movementPart.appendChild(option);
    });
    movementPart.value = data.spareParts.some((part) => String(part.id) === selectedPart) ? selectedPart : "";

    const movementRequest = $("movementRequest");
    const selectedRequest = movementRequest.value;
    movementRequest.replaceChildren();
    const requestPlaceholder = node("option", "", "Choose an open request");
    requestPlaceholder.value = "";
    movementRequest.appendChild(requestPlaceholder);
    data.requests.filter(isOpenRequest).forEach((request) => {
      const option = node("option", "", `${request.id} · ${request.title} · ${request.location}`);
      option.value = request.id;
      movementRequest.appendChild(option);
    });
    movementRequest.value = data.requests.some((request) => String(request.id) === selectedRequest && isOpenRequest(request))
      ? selectedRequest
      : "";
    updateMovementRequestVisibility();
  }

  function updateMovementRequestVisibility() {
    const needsRequest = $("movementType").value === "out";
    $("movementRequestField").hidden = !needsRequest;
    $("movementRequest").required = needsRequest;
  }

  function renderLowStockParts() {
    const list = $("lowStockPartsList");
    const state = $("inventoryDashboardState");
    list.replaceChildren();
    state.hidden = !data.inventoryError;
    state.textContent = data.inventoryError
      ? "Spare-parts data is unavailable. Open Spare Parts & Inventory for database details."
      : "";
    if (data.inventoryError) return;

    const lowStock = data.spareParts.filter((part) =>
      Number(part.quantity_available) <= Number(part.minimum_stock_level));
    if (!lowStock.length) {
      list.appendChild(node("li", "mt-empty-note", "No spare parts are currently at or below minimum stock."));
      return;
    }
    lowStock.slice(0, 6).forEach((part) => appendDashboardItem(
      list,
      part.part_name,
      `${part.quantity_available} ${part.unit_of_measure} available · minimum ${part.minimum_stock_level}`,
      "LOW STOCK"
    ));
  }

  function getSparePartMatches() {
    const term = $("partSearch").value.trim().toLowerCase();
    const category = $("partCategoryFilter").value;
    const stockFilter = $("partStockFilter").value;
    return data.spareParts.filter((part) => {
      const searchable = [
        part.id, part.part_name, part.category, part.description,
        part.supplier, part.storage_location, part.unit_of_measure
      ].join(" ").toLowerCase();
      const low = Number(part.quantity_available) <= Number(part.minimum_stock_level);
      return (!term || searchable.includes(term)) &&
        (!category || part.category === category) &&
        (!stockFilter || (stockFilter === "low" ? low : !low));
    }).sort((a, b) => String(a.part_name).localeCompare(String(b.part_name)));
  }

  function formatCost(value) {
    return new Intl.NumberFormat(undefined, {
      style: "currency",
      currency: typeof CURRENCY_CODE !== "undefined" ? CURRENCY_CODE : "PHP"
    }).format(Number(value || 0));
  }

  function renderSpareParts() {
    const body = $("sparePartsBody");
    body.replaceChildren();
    const parts = getSparePartMatches();
    if (!parts.length) {
      emptyRow(body, 12, data.spareParts.length
        ? "No spare parts match these filters."
        : "No spare parts have been recorded.");
      return;
    }
    parts.forEach((part) => {
      const row = document.createElement("tr");
      appendCell(row, part.id);
      const nameCell = document.createElement("td");
      nameCell.className = "request-cell";
      nameCell.appendChild(node("strong", "", part.part_name));
      nameCell.appendChild(node("small", "", part.description || "No description"));
      row.appendChild(nameCell);
      appendCell(row, part.category);
      appendCell(row, `${part.quantity_available}`);
      appendCell(row, `${part.minimum_stock_level}`);
      const statusCell = document.createElement("td");
      statusCell.appendChild(badge(
        Number(part.quantity_available) <= Number(part.minimum_stock_level) ? "Low stock" : "In stock",
        "status"
      ));
      row.appendChild(statusCell);
      appendCell(row, part.supplier);
      appendCell(row, formatCost(part.unit_cost));
      appendCell(row, part.storage_location);
      appendCell(row, formatDate(part.date_added));
      appendCell(row, formatDate(part.last_updated));
      const actionCell = document.createElement("td");
      const actions = node("div", "mt-row-actions");
      [["edit-part", "Edit"], ["delete-part", "Delete"]].forEach(([action, label]) => {
        const button = node("button", `mt-icon-button${action === "delete-part" ? " delete" : ""}`, label);
        button.type = "button";
        button.dataset.action = action;
        button.dataset.partId = part.id;
        actions.appendChild(button);
      });
      actionCell.appendChild(actions);
      row.appendChild(actionCell);
      body.appendChild(row);
    });
  }

  function renderInventoryHistory() {
    const body = $("inventoryHistoryBody");
    body.replaceChildren();
    if (!data.inventoryTransactions.length) {
      emptyRow(body, 7, "No spare-parts inventory transactions have been recorded.");
      return;
    }
    data.inventoryTransactions.forEach((transaction) => {
      const part = data.spareParts.find((item) => String(item.id) === String(transaction.spare_part_id));
      const request = data.requests.find((item) => String(item.id) === String(transaction.maintenance_request_id));
      const row = document.createElement("tr");
      appendCell(row, formatDateTime(transaction.created_at));
      appendCell(row, part?.part_name || "Deleted part");
      appendCell(row, transaction.movement_type === "in" ? "Stock in" : "Stock out for repair");
      appendCell(row, `${transaction.quantity}${part?.unit_of_measure ? ` ${part.unit_of_measure}` : ""}`);
      appendCell(row, request ? `${request.id} · ${request.title}` : transaction.maintenance_request_id || "—");
      appendCell(row, transaction.performed_by === currentUser.id ? currentUserName : "Maintenance staff");
      appendCell(row, transaction.notes);
      body.appendChild(row);
    });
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
      isOpenRequest(request) &&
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
    renderDashboardDetails();
    renderLowStockParts();
    renderRequests();
    renderWorkOrders();
    renderMaintenanceStaff();
    renderEquipmentRequests();
    renderSchedule();
    renderSpareParts();
    renderInventoryHistory();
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
        resolved_at: status === "Completed"
          ? (existing && existing.completedAt) || new Date().toISOString()
          : null
      };

      const result = existing
        ? await sb.from("maintenance_requests").update(requestPayload).eq("id", existing.id).select("id").maybeSingle()
        : await sb.from("maintenance_requests").insert({ ...requestPayload, reported_by: currentUser.id }).select("id").single();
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

  async function removeRequest(id) {
    const request = data.requests.find((item) => String(item.id) === String(id));
    if (!request) return;
    if (!window.confirm(`Delete "${request.title}"? This will also remove its work order and history record.`)) return;
    try {
      const { data: deleted, error } = await sb.from("maintenance_requests")
        .delete()
        .eq("id", request.id)
        .select("id")
        .maybeSingle();
      if (error) throw error;
      if (!deleted) {
        notify("The maintenance request was not deleted. Check your access and try again.", "error");
        return;
      }
      await loadData();
      notify("Maintenance request deleted.");
    } catch (error) {
      console.error("Unable to delete the maintenance request:", error);
      notify(`Unable to delete the maintenance request: ${error.message}`, "error");
    }
  }

  async function updateStatus(id, status) {
    const request = data.requests.find((item) => String(item.id) === String(id));
    if (!request || !STATUSES.includes(status) || request.status === status) return;
    if (status === "Assigned" && !request.assignedTo) {
      notify("Assign a technician using Edit before marking this request as assigned.", "error");
      renderAll();
      return;
    }
    try {
      const { data: updated, error } = await sb.from("maintenance_requests").update({
        status: databaseStatus(status),
        assigned_to: status === "Pending" ? null : request.assignedTo || null,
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

  function resetSparePartForm() {
    const form = $("sparePartForm");
    form.reset();
    form.elements.namedItem("id").value = "";
    form.elements.namedItem("partOpeningQuantity").disabled = false;
    $("sparePartFormTitle").textContent = "Add a spare part";
    $("savePartButton").textContent = "＋ Add part";
    $("cancelPartEdit").hidden = true;
  }

  function editSparePart(partId) {
    const part = data.spareParts.find((item) => String(item.id) === String(partId));
    if (!part) return;
    const form = $("sparePartForm");
    form.elements.namedItem("id").value = part.id;
    form.elements.namedItem("part_name").value = part.part_name;
    const category = form.elements.namedItem("category");
    if (![...category.options].some((option) => option.value === part.category)) {
      const option = node("option", "", part.category);
      option.value = part.category;
      category.appendChild(option);
    }
    category.value = part.category;
    form.elements.namedItem("description").value = part.description || "";
    form.elements.namedItem("unit_of_measure").value = part.unit_of_measure;
    form.elements.namedItem("opening_quantity").value = 0;
    form.elements.namedItem("opening_quantity").disabled = true;
    form.elements.namedItem("minimum_stock_level").value = part.minimum_stock_level;
    form.elements.namedItem("supplier").value = part.supplier || "";
    form.elements.namedItem("unit_cost").value = part.unit_cost;
    form.elements.namedItem("storage_location").value = part.storage_location || "";
    $("sparePartFormTitle").textContent = "Edit spare part";
    $("savePartButton").textContent = "Save changes";
    $("cancelPartEdit").hidden = false;
    form.scrollIntoView({ behavior: "smooth", block: "start" });
  }

  async function handleSparePartSubmit(event) {
    event.preventDefault();
    const form = event.currentTarget;
    const values = new FormData(form);
    const id = String(values.get("id") || "");
    const partName = String(values.get("part_name") || "").trim();
    const category = String(values.get("category") || "").trim();
    const unit = String(values.get("unit_of_measure") || "").trim();
    const minimum = Number(values.get("minimum_stock_level"));
    const cost = Number(values.get("unit_cost"));
    const openingQuantity = Number(values.get("opening_quantity"));
    if (!partName || !category || !unit || !Number.isInteger(minimum) || minimum < 0 ||
        !Number.isFinite(cost) || cost < 0 ||
        (!id && (!Number.isInteger(openingQuantity) || openingQuantity < 0))) {
      notify("Enter valid part details, a non-negative stock level, and a valid cost.", "error");
      return;
    }

    const button = $("savePartButton");
    button.disabled = true;
    try {
      if (id) {
        const { data: updated, error } = await sb.from("maintenance_spare_parts")
          .update({
            part_name: partName,
            category,
            description: String(values.get("description") || "").trim() || null,
            unit_of_measure: unit,
            minimum_stock_level: minimum,
            supplier: String(values.get("supplier") || "").trim() || null,
            unit_cost: cost,
            storage_location: String(values.get("storage_location") || "").trim() || null,
            last_updated: new Date().toISOString()
          })
          .eq("id", id)
          .select("id")
          .maybeSingle();
        if (error) throw error;
        if (!updated) throw new Error("No spare part was updated. Check your access and try again.");
      } else {
        const { error } = await sb.rpc("create_maintenance_spare_part", {
          p_part_name: partName,
          p_category: category,
          p_description: String(values.get("description") || "").trim() || null,
          p_unit_of_measure: unit,
          p_minimum_stock_level: minimum,
          p_supplier: String(values.get("supplier") || "").trim() || null,
          p_unit_cost: cost,
          p_storage_location: String(values.get("storage_location") || "").trim() || null,
          p_opening_quantity: openingQuantity
        });
        if (error) throw error;
      }
      const refreshed = await loadInventoryData();
      resetSparePartForm();
      notify(refreshed
        ? (id ? "Spare part updated." : "Spare part added.")
        : "Spare part saved, but inventory could not be refreshed. See the inventory error above.",
      refreshed ? "" : "error");
    } catch (error) {
      console.error("Unable to save the spare part:", error);
      notify(`Unable to save the spare part: ${error.message}`, "error");
    } finally {
      button.disabled = false;
    }
  }

  async function deleteSparePart(partId) {
    const part = data.spareParts.find((item) => String(item.id) === String(partId));
    if (!part || !window.confirm(`Delete "${part.part_name}"? Parts with transaction history cannot be deleted.`)) return;
    try {
      const { data: deleted, error } = await sb.from("maintenance_spare_parts")
        .delete()
        .eq("id", partId)
        .select("id")
        .maybeSingle();
      if (error) throw error;
      if (!deleted) throw new Error("The spare part was not deleted. Check your access and try again.");
      const refreshed = await loadInventoryData();
      notify(refreshed ? "Spare part deleted." : "Spare part deleted, but inventory could not be refreshed.", refreshed ? "" : "error");
    } catch (error) {
      console.error("Unable to delete the spare part:", error);
      notify(`Unable to delete the spare part: ${error.message}`, "error");
    }
  }

  async function handleStockMovementSubmit(event) {
    event.preventDefault();
    const form = event.currentTarget;
    const values = new FormData(form);
    const partId = String(values.get("part_id") || "");
    const movementType = String(values.get("movement_type") || "");
    const quantity = Number(values.get("quantity"));
    const requestId = String(values.get("maintenance_request_id") || "");
    if (!partId || !["in", "out"].includes(movementType) || !Number.isInteger(quantity) || quantity <= 0) {
      notify("Choose a part and movement type, then enter a whole quantity greater than zero.", "error");
      return;
    }
    if (movementType === "out" && !requestId) {
      notify("Select an open maintenance request before using spare parts.", "error");
      $("movementRequest").focus();
      return;
    }

    const button = $("recordMovementButton");
    button.disabled = true;
    try {
      const { error } = await sb.rpc("record_maintenance_inventory_transaction", {
        p_spare_part_id: partId,
        p_movement_type: movementType,
        p_quantity: quantity,
        p_maintenance_request_id: requestId || null,
        p_notes: String(values.get("notes") || "").trim() || null
      });
      if (error) throw error;
      const refreshed = await loadInventoryData();
      form.reset();
      updateMovementRequestVisibility();
      const part = data.spareParts.find((item) => String(item.id) === partId);
      if (!refreshed) {
        notify("Stock movement saved, but inventory could not be refreshed. See the inventory error above.", "error");
      } else if (part && Number(part.quantity_available) <= Number(part.minimum_stock_level)) {
        notify(`Low-stock alert: ${part.part_name} has ${part.quantity_available} ${part.unit_of_measure} remaining.`, "error");
      } else {
        notify("Inventory transaction recorded.");
      }
    } catch (error) {
      console.error("Unable to record the Maintenance inventory transaction:", error);
      notify(`Unable to record the stock movement: ${error.message}`, "error");
    } finally {
      button.disabled = false;
    }
  }

  function bindEvents() {
    $("startShiftButton").addEventListener("click", () => void changeMaintenanceShift(true));
    $("endShiftButton").addEventListener("click", () => void changeMaintenanceShift(false));
    $("newRequestButton").addEventListener("click", () => openRequestDialog(null));
    $("newRequestFromListButton").addEventListener("click", () => openRequestDialog(null));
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
      const request = data.requests.find((item) => String(item.id) === String(viewedRequestId));
      closeDialog($("viewDialog"));
      if (request) openRequestDialog(request);
    });
    $("requestsBody").addEventListener("click", (event) => {
      const button = event.target.closest("button[data-action]");
      if (!button) return;
      const request = data.requests.find((item) => String(item.id) === String(button.dataset.requestId));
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
    $("sparePartForm").addEventListener("submit", handleSparePartSubmit);
    $("cancelPartEdit").addEventListener("click", resetSparePartForm);
    $("sparePartsBody").addEventListener("click", (event) => {
      const button = event.target.closest("button[data-action]");
      if (!button) return;
      if (button.dataset.action === "edit-part") editSparePart(button.dataset.partId);
      if (button.dataset.action === "delete-part") void deleteSparePart(button.dataset.partId);
    });
    $("stockMovementForm").addEventListener("submit", handleStockMovementSubmit);
    $("movementType").addEventListener("change", updateMovementRequestVisibility);
    ["partSearch", "partCategoryFilter", "partStockFilter"].forEach((id) =>
      $(id).addEventListener(id === "partSearch" ? "input" : "change", renderSpareParts));
    window.addEventListener("storage", (event) => {
      if (event.key !== STORAGE_KEY) return;
      readData();
      renderAll();
      notify("Maintenance records updated in another tab.");
    });
  }

  function initialize() {
    return initializeWorkspace();
  }

  async function initializeWorkspace() {
    activateView(requestedView(), false);
    try {
      if (!(await RoleGuard.require("staff", ["maintenance", "manager", "admin"]))) return;
      const [{ data: sessionData, error: sessionError }, role] = await Promise.all([
        sb.auth.getSession(),
        RoleGuard.getRole()
      ]);
      if (sessionError) throw sessionError;
      currentUser = sessionData.session?.user;
      if (!currentUser || !["maintenance", "manager", "admin"].includes(role)) {
        window.location.replace("../auth/index.html");
        return;
      }
      currentRole = role;

      const { data: profile, error: profileError } = await sb
        .from("profiles")
        .select("full_name,email")
        .eq("id", currentUser.id)
        .maybeSingle();
      if (profileError) throw profileError;
      currentUserName = profile?.full_name || profile?.email || currentUser.email || "Maintenance Team";
      document.querySelector(".mt-greeting strong").textContent = currentUserName;
      bindNavigation();

      $("todayLabel").textContent = new Intl.DateTimeFormat(undefined, {
        weekday: "long", month: "long", day: "numeric", year: "numeric"
      }).format(new Date());
      initializeSelects();
      readData();
      bindEvents();
      renderAll();
      await loadData();
    } catch (error) {
      console.error("Unable to initialize the maintenance workspace:", error);
      notify(`Unable to load maintenance workspace: ${error.message}`, "error");
      storageWarning = `Maintenance data could not be loaded: ${error.message}`;
      updateStorageNotice();
    }
  }

  initialize();
})();