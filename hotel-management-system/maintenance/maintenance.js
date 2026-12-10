// Maintenance: loads data from Supabase, wires the page events and starts the page. Loaded last.
"use strict";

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
  await loadInventoryData();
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