(() => {
  "use strict";

  const STORAGE_KEY = "lunara.housekeeping.dashboard.v1";
  const CLEANING_STATUSES = ["Pending", "In Progress", "Cleaned", "Inspected"];
  const REQUEST_STATUSES = ["Pending", "In Progress", "Completed"];
  const CLEANING_TYPES = ["Regular Cleaning", "Check-out Cleaning", "Deep Cleaning", "Special Request"];
  const ROOM_STATUSES = [
    "Available and Clean", "Occupied", "Needs Cleaning",
    "Under Cleaning", "Ready for Inspection", "Under Maintenance"
  ];

  const today = localDate(new Date());
  const initialData = {
    rooms: [
      { number: "101", type: "Deluxe King", status: "Needs Cleaning", guest: "Olivia Bennett" },
      { number: "102", type: "Ocean Suite", status: "Under Cleaning", guest: "Daniel Reyes" },
      { number: "204", type: "Garden Villa", status: "Ready for Inspection", guest: "Mia Thompson" },
      { number: "205", type: "Deluxe Twin", status: "Available and Clean", guest: "—" },
      { number: "301", type: "Ocean Suite", status: "Occupied", guest: "Ethan Cruz" },
      { number: "302", type: "Garden Villa", status: "Under Maintenance", guest: "—" },
      { number: "318", type: "Deluxe King", status: "Needs Cleaning", guest: "Sofia Martin" },
      { number: "401", type: "Ocean Suite", status: "Available and Clean", guest: "—" }
    ],
    tasks: [
      { id: "HK-101", room: "101", roomType: "Deluxe King", guest: "Olivia Bennett", type: "Check-out Cleaning", staff: "Amara Lewis", priority: "High", status: "Pending", date: today, time: "08:00 AM" },
      { id: "HK-102", room: "102", roomType: "Ocean Suite", guest: "Daniel Reyes", type: "Regular Cleaning", staff: "Noah Santos", priority: "Normal", status: "In Progress", date: today, time: "08:30 AM" },
      { id: "HK-204", room: "204", roomType: "Garden Villa", guest: "Mia Thompson", type: "Special Request", staff: "Amara Lewis", priority: "High", status: "Cleaned", date: today, time: "09:00 AM" },
      { id: "HK-205", room: "205", roomType: "Deluxe Twin", guest: "—", type: "Regular Cleaning", staff: "Noah Santos", priority: "Low", status: "Inspected", date: today, time: "09:30 AM" },
      { id: "HK-318", room: "318", roomType: "Deluxe King", guest: "Sofia Martin", type: "Deep Cleaning", staff: "Amara Lewis", priority: "Normal", status: "Pending", date: today, time: "10:00 AM" },
      { id: "HK-401", room: "401", roomType: "Ocean Suite", guest: "—", type: "Check-out Cleaning", staff: "Noah Santos", priority: "Normal", status: "Inspected", date: today, time: "10:30 AM" }
    ],
    requests: [
      { id: "CR-2601", room: "204", description: "Please bring two extra bath towels", time: new Date().toISOString(), status: "Pending" },
      { id: "CR-2602", room: "102", description: "Refresh the welcome amenities", time: new Date(Date.now() - 34 * 60000).toISOString(), status: "In Progress" },
      { id: "CR-2603", room: "301", description: "Additional pillows requested by guest", time: new Date(Date.now() - 92 * 60000).toISOString(), status: "Completed" }
    ],
    reports: [],
    history: [
      { taskId: "HK-204", room: "204", type: "Special Request", staff: "Amara Lewis", date: today, status: "Cleaned" },
      { taskId: "HK-205", room: "205", type: "Regular Cleaning", staff: "Noah Santos", date: today, status: "Inspected" },
      { taskId: "HK-401", room: "401", type: "Check-out Cleaning", staff: "Noah Santos", date: today, status: "Inspected" },
      { taskId: "HK-188", room: "188", type: "Deep Cleaning", staff: "Amara Lewis", date: previousDate(1), status: "Inspected" },
      { taskId: "HK-176", room: "176", type: "Regular Cleaning", staff: "Noah Santos", date: previousDate(2), status: "Cleaned" }
    ]
  };

  let data;
  let toastTimer;
  let storageWarning = "";

  function localDate(date) {
    const year = date.getFullYear();
    const month = String(date.getMonth() + 1).padStart(2, "0");
    const day = String(date.getDate()).padStart(2, "0");
    return `${year}-${month}-${day}`;
  }

  function previousDate(days) {
    const date = new Date();
    date.setDate(date.getDate() - days);
    return localDate(date);
  }

  function readData() {
    try {
      const saved = localStorage.getItem(STORAGE_KEY);
      if (!saved) {
        data = structuredClone(initialData);
        saveData();
        return;
      }

      const parsed = JSON.parse(saved);
      if (!parsed || !Array.isArray(parsed.rooms) || !Array.isArray(parsed.tasks) ||
          !Array.isArray(parsed.requests) || !Array.isArray(parsed.reports) ||
          !Array.isArray(parsed.history)) {
        throw new Error("Saved housekeeping data has an unexpected format.");
      }
      data = parsed;
    } catch (error) {
      data = structuredClone(initialData);
      storageWarning = error instanceof SyntaxError
        ? "Saved housekeeping data could not be read. Sample data is shown; your browser may not retain updates."
        : `Housekeeping data could not be loaded: ${error.message}`;
      console.error("Unable to load housekeeping data:", error);
    }
  }

  function saveData() {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(data));
      storageWarning = "";
      updateStorageNotice();
      return true;
    } catch (error) {
      storageWarning = "Changes are visible on this page, but could not be saved in this browser. Check your browser storage settings and try again.";
      console.error("Unable to save housekeeping data:", error);
      updateStorageNotice();
      return false;
    }
  }

  function updateStorageNotice() {
    const notice = document.getElementById("storageNotice");
    notice.textContent = storageWarning;
    notice.hidden = !storageWarning;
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

  function displayDate(value) {
    if (!value) return "—";
    const parts = value.split("-").map(Number);
    if (parts.length !== 3 || parts.some(Number.isNaN)) return value;
    return new Intl.DateTimeFormat(undefined, { month: "short", day: "numeric", year: "numeric" })
      .format(new Date(parts[0], parts[1] - 1, parts[2]));
  }

  function displayTime(value) {
    const date = new Date(value);
    return Number.isNaN(date.getTime())
      ? "—"
      : new Intl.DateTimeFormat(undefined, { hour: "numeric", minute: "2-digit" }).format(date);
  }

  function renderStats() {
    const tasks = data.tasks;
    document.getElementById("statTotal").textContent = String(new Set(tasks.map((task) => task.room)).size);
    document.getElementById("statToClean").textContent = String(tasks.filter((task) => task.status === "Pending" || task.status === "In Progress").length);
    document.getElementById("statInProgress").textContent = String(tasks.filter((task) => task.status === "In Progress").length);
    document.getElementById("statCleaned").textContent = String(tasks.filter((task) => task.status === "Cleaned" || task.status === "Inspected").length);
    document.getElementById("statInspection").textContent = String(tasks.filter((task) => task.status === "Cleaned").length);
  }

  function renderTasks() {
    const body = document.getElementById("tasksBody");
    body.replaceChildren();
    if (!data.tasks.length) {
      emptyRow(body, 8, "No room cleaning tasks are assigned.");
      return;
    }

    data.tasks.forEach((task) => {
      const row = document.createElement("tr");
      row.dataset.taskId = task.id;
      appendCell(row, task.room);
      appendCell(row, task.roomType);
      appendCell(row, task.guest);
      appendCell(row, task.type);
      appendCell(row, task.staff);
      const priorityCell = document.createElement("td");
      priorityCell.appendChild(priorityBadge(task.priority));
      row.appendChild(priorityCell);
      const statusCell = document.createElement("td");
      statusCell.appendChild(statusBadge(task.status));
      row.appendChild(statusCell);

      const actionCell = document.createElement("td");
      const actionGroup = element("div", "task-actions");
      const select = element("select", "status-select");
      select.setAttribute("aria-label", `New cleaning status for room ${task.room}`);
      CLEANING_STATUSES.forEach((status) => {
        const option = element("option", "", status);
        option.value = status;
        select.appendChild(option);
      });
      select.value = task.status;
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
      card.appendChild(element("p", "", `Guest: ${room.guest || "—"}`));
      card.appendChild(statusBadge(ROOM_STATUSES.includes(room.status) ? room.status : "Needs Cleaning"));
      grid.appendChild(card);
    });
  }

  function renderSchedule() {
    const body = document.getElementById("scheduleBody");
    body.replaceChildren();
    const tasks = [...data.tasks].sort((a, b) => `${a.date} ${a.time}`.localeCompare(`${b.date} ${b.time}`));
    if (!tasks.length) {
      emptyRow(body, 5, "Your schedule is clear. No assigned tasks yet.");
      return;
    }
    tasks.forEach((task) => {
      const row = document.createElement("tr");
      appendCell(row, displayDate(task.date));
      appendCell(row, task.room);
      appendCell(row, task.staff);
      appendCell(row, task.time);
      const cell = document.createElement("td");
      cell.appendChild(statusBadge(task.status));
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
      statusCell.appendChild(statusBadge(request.status));
      row.appendChild(statusCell);
      const actionCell = document.createElement("td");
      const group = element("div", "task-actions");
      const select = element("select", "status-select");
      select.setAttribute("aria-label", `New request status for ${request.id}`);
      REQUEST_STATUSES.forEach((status) => {
        const option = element("option", "", status);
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
    [...data.reports].reverse().forEach((report) => {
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
    }).sort((a, b) => b.date.localeCompare(a.date));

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
      cell.appendChild(statusBadge(record.status));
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

  function updateRoomForTask(task) {
    const room = data.rooms.find((entry) => entry.number === task.room);
    if (!room) return;
    const statusByTask = {
      "Pending": "Needs Cleaning",
      "In Progress": "Under Cleaning",
      "Cleaned": "Ready for Inspection",
      "Inspected": "Available and Clean"
    };
    room.status = statusByTask[task.status];
  }

  function saveCompletion(task) {
    if (task.status !== "Cleaned" && task.status !== "Inspected") return;
    const existing = data.history.find((record) => record.taskId === task.id);
    const record = {
      taskId: task.id,
      room: task.room,
      type: task.type,
      staff: task.staff,
      date: localDate(new Date()),
      status: task.status
    };
    if (existing) Object.assign(existing, record);
    else data.history.push(record);
  }

  function handleTaskAction(button) {
    const task = data.tasks.find((entry) => entry.id === button.dataset.taskId);
    const select = button.closest("tr").querySelector("select");
    if (!task || !select || !CLEANING_STATUSES.includes(select.value)) {
      notify("That cleaning task could not be updated. Please refresh and try again.", "error");
      return;
    }
    task.status = select.value;
    task.completedAt = task.status === "Cleaned" || task.status === "Inspected" ? new Date().toISOString() : null;
    updateRoomForTask(task);
    saveCompletion(task);
    const saved = saveData();
    renderAll();
    notify(saved ? `Room ${task.room} updated to ${task.status}.` : "Task updated on this page, but the change was not saved.", saved ? "success" : "error");
  }

  function handleRequestAction(button) {
    const request = data.requests.find((entry) => entry.id === button.dataset.requestId);
    const select = button.closest("tr").querySelector("select");
    if (!request || !select || !REQUEST_STATUSES.includes(select.value)) {
      notify("That request could not be updated. Please refresh and try again.", "error");
      return;
    }
    request.status = select.value;
    const saved = saveData();
    renderRequests();
    notify(saved ? `${request.id} marked ${request.status.toLowerCase()}.` : "Request updated on this page, but the change was not saved.", saved ? "success" : "error");
  }

  function handleRequestSubmit(event) {
    event.preventDefault();
    const form = event.currentTarget;
    const formData = new FormData(form);
    const room = String(formData.get("room") || "").trim();
    const description = String(formData.get("description") || "").trim();
    if (!room || !description) {
      notify("Enter both a room number and a request description.", "error");
      return;
    }
    const request = {
      id: `CR-${String(Date.now()).slice(-6)}`,
      room,
      description,
      time: new Date().toISOString(),
      status: "Pending"
    };
    data.requests.push(request);
    const saved = saveData();
    renderRequests();
    form.reset();
    notify(saved ? `Cleaning request ${request.id} added.` : "Request added on this page, but it was not saved.", saved ? "success" : "error");
  }

  function handleReportSubmit(event) {
    event.preventDefault();
    const form = event.currentTarget;
    const formData = new FormData(form);
    const room = String(formData.get("room") || "").trim();
    const category = String(formData.get("category") || "");
    const description = String(formData.get("description") || "").trim();
    const date = String(formData.get("date") || "");
    if (!room || !category || !description || !date) {
      notify("Complete all report fields before submitting.", "error");
      return;
    }
    const report = { id: `MR-${Date.now()}`, room, category, description, date };
    data.reports.push(report);
    const saved = saveData();
    renderReports();
    form.reset();
    document.getElementById("reportDate").value = localDate(new Date());
    notify(saved ? `Room ${room} report submitted.` : "Report added on this page, but it was not saved.", saved ? "success" : "error");
  }

  function bindEvents() {
    document.getElementById("tasksBody").addEventListener("click", (event) => {
      const button = event.target.closest("[data-action='update-task']");
      if (button) handleTaskAction(button);
    });
    document.getElementById("requestsBody").addEventListener("click", (event) => {
      const button = event.target.closest("[data-action='update-request']");
      if (button) handleRequestAction(button);
    });
    document.getElementById("requestForm").addEventListener("submit", handleRequestSubmit);
    document.getElementById("reportForm").addEventListener("submit", handleReportSubmit);
    ["historySearch", "historyFilter", "historyTypeFilter"].forEach((id) => {
      document.getElementById(id).addEventListener(id === "historySearch" ? "input" : "change", renderHistory);
    });
  }

  function initialize() {
    readData();
    document.getElementById("todayLabel").textContent = new Intl.DateTimeFormat(undefined, {
      weekday: "long", month: "long", day: "numeric"
    }).format(new Date());
    document.getElementById("reportDate").value = localDate(new Date());
    bindEvents();
    renderAll();
    updateStorageNotice();
  }

  initialize();
})();