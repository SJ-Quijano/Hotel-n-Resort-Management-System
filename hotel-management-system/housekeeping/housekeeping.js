// Provides housekeeping housekeeping behavior and data handling.
// Housekeeping: loads data from Supabase, wires the page events and starts the page. Loaded last.
"use strict";

// Loads data data and updates the page.
async function loadData() {
  const [roomsResult, tasksResult, reportsResult, serviceRequestsResult, arrivalsResult] = await Promise.all([
    sb.from("rooms")
      .select("id,room_number,status,cleaning_status,room_types(name)")
      .order("room_number"),
    sb.from("housekeeping_tasks")
      .select("id,room_id,task_type,status,cleaning_status,request_type,request_status,notes,scheduled_for,checkout_date,checkout_reservation_id,assigned_to,cleaned_at,created_at,priority,rooms(room_number,room_types(name))")
      .order("scheduled_for", { ascending: true, nullsFirst: false }),
    sb.from("maintenance_requests")
      .select("id,room_id,title,description,priority,status,reported_on,created_at,rooms(room_number)")
      .like("title", "% · Housekeeping report")
      .order("created_at", { ascending: false }),
    sb.from("guest_service_requests")
      .select("id,guest_name,room_number,request_type,description,status,created_at")
      .order("created_at", { ascending: false }),
    sb.from("reservations")
      .select("room_id")
      .eq("check_in", localDate())
      .in("status", ["reserved", "checked_in"])
  ]);
  const failed = [roomsResult, tasksResult].find((result) => result.error);
  if (failed) throw failed.error;

  const arrivalRoomIds = new Set((arrivalsResult.data || []).map((reservation) => String(reservation.room_id)));
  data.rooms = (roomsResult.data || []).map((room) => ({
    id: room.id,
    number: room.room_number,
    type: room.room_types?.name || "Room",
    status: room.status,
    cleaningStatus: room.cleaning_status || "dirty",
    urgentToday: arrivalRoomIds.has(String(room.id)) && !["inspected", "occupied"].includes(room.cleaning_status),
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
      taskType: task.task_type,
      guest: checkout ? "Checked out" : "—",
      type: checkout ? "Check-out Cleaning" : String(task.task_type || "Cleaning").replaceAll("_", " "),
      staff: task.assigned_to ? "Assigned" : "Unassigned",
      assignedTo: task.assigned_to || "",
      priority: task.priority || (checkout ? "high" : "normal"),
      inspectionNote: task.inspection_note || "",
      status: task.cleaning_status || "dirty",
      date: task.scheduled_for || task.created_at || task.checkout_date,
      time: task.scheduled_for || task.created_at,
      checkoutDate: task.checkout_date,
      notes: task.notes || "",
      isCheckout: checkout,
      isRequest: task.request_type
        ? task.request_type !== "room_cleaning"
        : /^Guest (?:request|complaint)(?: \([^)]*\))?:/i.test(task.notes || ""),
      completedAt: task.cleaned_at
    };
  });
  const legacyRequests = (tasksResult.data || [])
    .filter((task) => (task.request_type && task.request_type !== "room_cleaning") ||
      (!task.request_type && /^Guest (?:request|complaint)(?: \([^)]*\))?:/i.test(task.notes || "")))
    .map((task) => ({
      id: task.id,
      taskId: task.id,
      source: "task",
      room: task.rooms?.room_number || "—",
      description: String(task.notes || "").replace(/^Guest (?:request|complaint)(?: \([^)]*\))?:\s*/i, ""),
      time: task.created_at,
      requestType: task.request_type || "guest_service",
      priority: task.priority || "normal",
      status: task.request_status || (task.cleaning_status === "clean" || task.cleaning_status === "inspected"
        ? "done"
        : task.cleaning_status === "cleaning" ? "accepted" : "sent")
    }));
  if (serviceRequestsResult.error) {
    console.error("Unable to load guest service requests:", serviceRequestsResult.error);
  }
  data.requests = [
    ...(serviceRequestsResult.data || []).map((request) => ({
      id: request.id,
      taskId: request.id,
      source: "service",
      room: request.room_number || "—",
      description: `${String(request.request_type || "service").replaceAll("_", " ")}${request.description ? ` · ${request.description}` : ""} · ${request.guest_name}`,
      time: request.created_at,
      status: request.status,
      requestType: request.request_type,
      priority: request.priority || "normal"
    })),
    ...legacyRequests
  ];
  if (reportsResult.error) console.error("Unable to load maintenance reports:", reportsResult.error);
  data.reports = (reportsResult.data || []).map((report) => ({
    id: report.id,
    room: report.rooms?.room_number || "—",
    category: String(report.title || "Maintenance report").replace(/ · Housekeeping report$/, ""),
    description: report.description || "",
    date: report.reported_on || report.created_at,
    status: report.status || "open"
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

// Loads feature data data and updates the page.
async function loadFeatureData(options = {}) {
  if (!options.silent) {
    setFeatureState("lostFoundState", "Loading Lost & Found records...");
    setFeatureState("inventoryState", "Loading linen and supplies...");
    setFeatureState("checklistState", "Loading cleaning checklists...");
  }
  const [lostResult, inventoryResult, transactionResult, templateResult, checklistResult, checklistItemResult] = await Promise.all([
    sb.from("housekeeping_lost_found")
      .select("id,item_name,description,found_location,room_id,date_found,reported_by,reported_by_name,item_status")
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
  renderTasks();
  renderInspections();
}

// Binds event handlers for events.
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
  document.getElementById("reportForm").addEventListener("submit", (event) => void handleReportSubmit(event));
  document.getElementById("lostFoundForm").addEventListener("submit", (event) => void handleLostFoundSubmit(event));
  document.getElementById("lostFoundSearch").addEventListener("input", renderLostFound);
  document.getElementById("lostFoundFilter").addEventListener("change", renderLostFound);

  document.getElementById("inventoryForm").addEventListener("submit", (event) => void handleInventorySubmit(event));
  document.getElementById("inventoryCancel").addEventListener("click", resetInventoryForm);
  document.getElementById("inventoryBody").addEventListener("click", (event) => {
    const button = event.target.closest("button[data-action]");
    if (!button) return;
    if (button.dataset.action === "edit-inventory") editInventoryItem(button.dataset.itemId);
    if (button.dataset.action === "delete-inventory") void deleteInventoryItem(button.dataset.itemId);
    if (button.dataset.action === "stock-in" || button.dataset.action === "stock-out") void recordInventoryMovement(button);
  });

  document.getElementById("checklistForm").addEventListener("submit", (event) => void handleChecklistSubmit(event));
  document.getElementById("checklistRoom").disabled = true;
  document.getElementById("checklistTask").addEventListener("change", () => {
    syncChecklistRoomAndTemplate();
    updateChecklistSubmitLabel();
  });
  document.getElementById("checklistList").addEventListener("change", (event) => {
    const checkbox = event.target.closest("input[data-action='toggle-checklist-item']");
    if (checkbox) void toggleChecklistItem(checkbox);
  });

  ["historySearch", "historyFilter", "historyTypeFilter"].forEach((id) => {
    document.getElementById(id).addEventListener(id === "historySearch" ? "input" : "change", renderHistory);
  });
}

// Handles initialize behavior for this page.
async function initialize() {
  activateView(requestedView());
  if (!(await RoleGuard.require("staff", ["housekeeping", "manager", "admin"]))) return;
  const role = await RoleGuard.getRole();
  if (!role) {
    window.location.replace("../auth/index.html");
    return;
  }
  currentRole = role;
  const { data: userData, error: userError } = await sb.auth.getUser();
  if (userError) throw userError;
  if (!userData.user) throw new Error("Your session has expired. Sign in again.");
  currentUser = userData.user;
  document.getElementById("userName").textContent =
    currentUser.user_metadata?.full_name || currentUser.email || "Housekeeping";
  bindNavigation();

  document.getElementById("todayLabel").textContent = new Intl.DateTimeFormat(undefined, {
    weekday: "long", month: "long", day: "numeric", timeZone: HOTEL_TIME_ZONE
  }).format(new Date());
  document.getElementById("reportDate").value = localDate();
  bindEvents();
  await loadData();

  const housekeepingChannel = sb.channel("housekeeping-live-sync")
    .on("postgres_changes", { event: "*", schema: "public", table: "housekeeping_tasks" }, () => {
      void loadData().catch((error) => console.error("Unable to refresh housekeeping tasks:", error));
    })
    .on("postgres_changes", { event: "UPDATE", schema: "public", table: "rooms" }, () => {
      void loadData().catch((error) => console.error("Unable to refresh housekeeping rooms:", error));
    })
    .subscribe();

  window.setInterval(() => {
    void loadData().catch((error) => console.error("Unable to poll housekeeping data:", error));
  }, 30000);
}

initialize().catch((error) => {
  console.error("Unable to initialize the housekeeping dashboard:", error);
  const notice = document.getElementById("storageNotice");
  notice.textContent = `Unable to load synchronized housekeeping data: ${error.message}`;
  notice.hidden = false;
});