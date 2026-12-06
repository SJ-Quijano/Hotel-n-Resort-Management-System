(() => {
  "use strict";

  const CLEANING_STATUSES = ["dirty", "cleaning", "clean", "inspected"];
  const REQUEST_STATUSES = ["pending", "in_progress", "completed"];
  const data = { rooms: [], tasks: [], requests: [], reports: [], history: [] };
  let currentUser;
  let toastTimer;

  function localDate(date) {
    const year = date.getFullYear();
    const month = String(date.getMonth() + 1).padStart(2, "0");
    const day = String(date.getDate()).padStart(2, "0");
    return `${year}-${month}-${day}`;
  }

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
    const cell = element("td", "", value || "—");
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

  function statusBadge(status) {
    return element("span", `status-pill status-${normalizedStatus(status)}`, status);
  }

  function priorityBadge(priority) {
    return element("span", `priority-pill priority-${normalizedStatus(priority)}`, priority);
  }

  function cleaningLabel(status) {
    return CLEANING_STATUSES.includes(status) ? status.toUpperCase() : "DIRTY";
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

  function reportError(error, message) {
    console.error(message, error);
    notify(`${message} ${error.message || "Please try again."}`, "error");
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
        .order("created_at", { ascending: false })
    ]);
    const failed = [roomsResult, tasksResult, reportsResult].find((result) => result.error);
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
        priority: checkout ? "High" : "Normal",
        status: task.cleaning_status || "dirty",
        date: task.checkout_date || task.scheduled_for || task.created_at,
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
  }

  function renderStats() {
    const tasks = data.tasks;
    document.getElementById("statTotal").textContent = String(new Set(tasks.map((task) => task.roomId)).size);
    document.getElementById("statToClean").textContent = String(tasks.filter((task) => task.status === "dirty").length);
    document.getElementById("statInProgress").textContent = String(tasks.filter((task) => task.status === "cleaning").length);
    document.getElementById("statCleaned").textContent = String(tasks.filter((task) => ["clean", "inspected"].includes(task.status)).length);
    document.getElementById("statInspection").textContent = String(tasks.filter((task) => task.status === "clean").length);
  }

  function renderTasks() {
    const body = document.getElementById("tasksBody");
    body.replaceChildren();
    if (!data.tasks.length) {
      emptyRow(body, 9, "No room cleaning tasks are assigned.");
      return;
    }

    data.tasks.forEach((task) => {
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
      statusCell.appendChild(statusBadge(cleaningLabel(task.status)));
      row.appendChild(statusCell);

      const actionCell = document.createElement("td");
      const actionGroup = element("div", "task-actions");
      const select = element("select", "status-select");
      select.setAttribute("aria-label", `New cleaning status for room ${task.room}`);
      CLEANING_STATUSES.forEach((status) => {
        const option = element("option", "", status.toUpperCase());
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
      card.appendChild(element("p", "", `Guest: ${room.guest}`));
      card.appendChild(statusBadge(roomLabel(room)));
      grid.appendChild(card);
    });
  }

  function renderSchedule() {
    const body = document.getElementById("scheduleBody");
    body.replaceChildren();
    const tasks = [...data.tasks].sort((a, b) => String(a.date || "").localeCompare(String(b.date || "")));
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
      cell.appendChild(statusBadge(cleaningLabel(task.status)));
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
      cell.appendChild(statusBadge(cleaningLabel(record.status)));
      row.appendChild(cell);
      body.appendChild(row);
    });
  }

  function renderAll() {
    renderStats();
    renderTasks();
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
      notify(`Room ${task.room} updated to ${select.value.toUpperCase()}.`);
    } catch (error) {
      reportError(error, "Unable to update the cleaning task:");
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
      document.getElementById("reportDate").value = localDate(new Date());
      notify(`Room ${room.number} report submitted.`);
    } catch (error) {
      reportError(error, "Unable to submit the maintenance report:");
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
    document.getElementById("requestForm").addEventListener("submit", (event) => void handleRequestSubmit(event));
    document.getElementById("reportForm").addEventListener("submit", (event) => void handleReportSubmit(event));
    ["historySearch", "historyFilter", "historyTypeFilter"].forEach((id) => {
      document.getElementById(id).addEventListener(id === "historySearch" ? "input" : "change", renderHistory);
    });
  }

  async function initialize() {
    if (!(await RoleGuard.require("staff", ["housekeeping", "manager", "admin"]))) return;
    const { data: userData, error: userError } = await sb.auth.getUser();
    if (userError) throw userError;
    if (!userData.user) throw new Error("Your session has expired. Sign in again.");
    currentUser = userData.user;

    document.getElementById("todayLabel").textContent = new Intl.DateTimeFormat(undefined, {
      weekday: "long", month: "long", day: "numeric"
    }).format(new Date());
    document.getElementById("reportDate").value = localDate(new Date());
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
