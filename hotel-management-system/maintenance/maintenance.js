// Provides maintenance maintenance behavior and data handling.
// Maintenance: loads data from Supabase, wires the page events and starts the page. Loaded last.
"use strict";

// Loads data data and updates the page.
async function loadData() {
  const [requestsResult, roomsResult, scheduleResult, shiftsResult] = await Promise.all([
    sb.from("maintenance_requests")
      .select("id,title,priority,status,description,created_at,reported_by,reported_by_name,assigned_to,room_id,resolved_at,completion_note,cancellation_reason,source,rooms(room_number)")
      .order("created_at", { ascending: false }),
    sb.from("rooms")
      .select("id,room_number,status,cleaning_status")
      .order("room_number"),
    sb.from("maintenance_schedule")
      .select("id,title,task_type,location,technician,scheduled_for,created_by,created_at")
      .order("scheduled_for"),
    sb.from("maintenance_staff_shifts")
      .select("id,staff_id,started_at,ended_at")
      .order("started_at", { ascending: false })
      .limit(500)
  ]);
  const failed = [requestsResult, roomsResult, scheduleResult].find((result) => result.error);
  if (failed) throw failed.error;

  data.rooms = roomsResult.data || [];
  data.shifts = shiftsResult.error ? [] : (shiftsResult.data || []);
  const staffIds = [...new Set((requestsResult.data || []).flatMap((record) => [record.reported_by, record.assigned_to]).filter(Boolean))];
  if (staffIds.length) {
    const { data: profiles, error: profilesError } = await sb.from("profiles").select("id,full_name,email").in("id", staffIds);
    if (profilesError) console.error("Unable to load maintenance staff names:", profilesError);
    data.staffProfiles = profiles || [];
  } else {
    data.staffProfiles = [];
  }
  data.schedule = (scheduleResult.data || []).map((task) => ({
    id: task.id,
    title: task.title,
    type: task.task_type,
    location: task.location,
    technician: task.technician || "",
    date: task.scheduled_for,
    createdBy: task.created_by
  }));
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
  await loadInventoryData();
}

// Handles import legacy schedule behavior for this page.
async function importLegacySchedule() {
  const key = "lunara.maintenance.records.v1";
  const saved = localStorage.getItem(key);
  if (!saved) return;
  try {
    const parsed = JSON.parse(saved);
    if (!Array.isArray(parsed?.schedule)) throw new Error("Saved schedule has an unexpected format.");
    const legacy = parsed.schedule.filter((task) => task && !LEGACY_SAMPLE_SCHEDULE_IDS.has(task.id));
    if (!legacy.length) {
      localStorage.removeItem(key);
      return;
    }
    const rows = legacy.map((task) => ({
      title: String(task.title || "").trim(),
      task_type: String(task.type || "Preventive maintenance"),
      location: String(task.location || "Property"),
      technician: String(task.technician || "").trim() || null,
      scheduled_for: String(task.date || ""),
      legacy_id: String(task.id || ""),
      created_by: currentUser.id
    })).filter((task) => task.title && task.scheduled_for);
    if (!rows.length) throw new Error("No valid scheduled work was found to import.");
    const { error } = await sb.from("maintenance_schedule").upsert(rows, {
      onConflict: "legacy_id",
      ignoreDuplicates: true
    });
    if (error) throw error;
    localStorage.removeItem(key);
    notify("Your browser’s preventive schedule was moved to the shared database.");
  } catch (error) {
    storageWarning = `The previous browser schedule could not be imported: ${error.message}`;
    updateStorageNotice();
    console.error("Unable to import the old maintenance schedule:", error);
  }
}

// Renders the all view or data.
function renderAll() {
  renderStats();
  renderDashboardDetails();
  renderLowStockParts();
  renderRequests();
  renderWorkOrders();
  renderMaintenanceStaff();
  renderEquipmentRequests();
  renderMaintenanceRoomBlocks();
  renderRepeatProblems();
  renderSchedule();
  renderSpareParts();
  renderInventoryHistory();
  renderHistory();
  renderReport();
  renderActivities();
  updateStorageNotice();
}

// Binds event handlers for events.
function bindEvents() {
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
  $("requestsBody").addEventListener("click", (event) => {
    const button = event.target.closest("button[data-action]");
    if (!button) return;
    const request = data.requests.find((item) => String(item.id) === String(button.dataset.requestId));
    if (!request) return;
    if (button.dataset.action === "view") openViewDialog(request);
    if (button.dataset.action === "cancel") void cancelRequest(request.id);
    if (button.dataset.action === "accept") void acceptRequest(request.id);
  });
  $("workOrdersBody").addEventListener("click", (event) => {
    const button = event.target.closest("button[data-complete-request]");
    if (button) void updateStatus(button.dataset.completeRequest, "Completed");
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
  $("startShiftButton").addEventListener("click", () => void startMaintenanceShift());
  $("endShiftButton").addEventListener("click", () => void endMaintenanceShift());
  $("maintenanceRoomBlocksBody").addEventListener("click", (event) => {
    const button = event.target.closest("button[data-room-block]");
    if (button) void setMaintenanceRoomBlock(button.dataset.roomBlock, button.dataset.action === "release");
  });
  $("downloadReportCsv").addEventListener("click", downloadReportCsv);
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
}

// Handles initialize behavior for this page.
function initialize() {
  return initializeWorkspace();
}

// Initializes workspace for the workspace.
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
      weekday: "long", month: "long", day: "numeric", year: "numeric", timeZone: HOTEL_TIME_ZONE
    }).format(new Date());
    initializeSelects();
    bindEvents();
    await importLegacySchedule();
    await loadData();
  } catch (error) {
    console.error("Unable to initialize the maintenance workspace:", error);
    notify(`Unable to load maintenance workspace: ${error.message}`, "error");
    storageWarning = `Maintenance data could not be loaded: ${error.message}`;
    updateStorageNotice();
  }
}

initialize();