// Provides shared staff utilities staff ui behavior and data handling.
// Defines the role titles configuration or shared data.
const ROLE_TITLES = {
  guest: "Guest", receptionist: "Receptionist", reservation_officer: "Reservation Officer",
  housekeeping: "Housekeeping", maintenance: "Maintenance", manager: "Manager",
  accountant: "Accountant", admin: "Administrator"
};

let activeRole;
let currentUser;
let toastTimer;

// Handles notify behavior for this page.
function notify(message, type = "success") {
  const toast = document.getElementById("toast");
  toast.textContent = message;
  toast.className = `toast visible${type === "error" ? " error" : ""}`;
  window.clearTimeout(toastTimer);
  toastTimer = window.setTimeout(() => { toast.className = "toast"; }, 4200);
}

// Updates content title state or configuration.
function setContentTitle(title, description) {
  const content = document.getElementById("content");
  content.replaceChildren();
  const panel = document.createElement("section");
  panel.className = "panel";
  const heading = document.createElement("div");
  heading.className = "section-heading";
  const copy = document.createElement("div");
  const eyebrow = document.createElement("p");
  eyebrow.className = "eyebrow";
  eyebrow.textContent = "HOTEL OPERATIONS";
  const h = document.createElement("h1");
  h.textContent = title;
  const p = document.createElement("p");
  p.textContent = description;
  copy.append(eyebrow, h, p);
  heading.appendChild(copy);
  panel.appendChild(heading);
  content.appendChild(panel);
  return { content, panel };
}

// Adds panel to the interface.
function addPanel(content, title, description) {
  const panel = document.createElement("section");
  panel.className = "panel";
  if (title) {
    const heading = document.createElement("div");
    heading.className = "section-heading";
    const copy = document.createElement("div");
    const h = document.createElement("h2");
    h.textContent = title;
    copy.appendChild(h);
    if (description) {
      const p = document.createElement("p");
      p.textContent = description;
      copy.appendChild(p);
    }
    heading.appendChild(copy);
    panel.appendChild(heading);
  }
  content.appendChild(panel);
  return panel;
}

// Creates a reusable input interface element.
function makeInput(labelText, name, type = "text", required = true) {
  const wrapper = document.createElement("div");
  const label = document.createElement("label");
  const input = document.createElement(type === "textarea" ? "textarea" : "input");
  input.id = name;
  input.name = name;
  if (type !== "textarea") input.type = type;
  input.required = required;
  label.htmlFor = name;
  label.textContent = labelText;
  wrapper.append(label, input);
  return { wrapper, input };
}

// Creates a reusable select interface element.
function makeSelect(labelText, name, options, required = true) {
  const wrapper = document.createElement("div");
  const label = document.createElement("label");
  const select = document.createElement("select");
  select.id = name;
  select.name = name;
  select.required = required;
  label.htmlFor = name;
  label.textContent = labelText;
  options.forEach(([value, text]) => {
    const option = document.createElement("option");
    option.value = value;
    option.textContent = text;
    select.appendChild(option);
  });
  wrapper.append(label, select);
  return { wrapper, input: select };
}

// Creates a reusable form interface element.
function makeForm(panel, fields, buttonText, onSubmit) {
  const form = document.createElement("form");
  form.className = "form-grid";
  fields.forEach((field) => form.appendChild(field.wrapper));
  const actions = document.createElement("div");
  actions.className = "form-actions";
  const button = document.createElement("button");
  button.className = "button button-primary";
  button.type = "submit";
  button.textContent = buttonText;
  actions.appendChild(button);
  form.appendChild(actions);
  form.addEventListener("submit", async (event) => {
    event.preventDefault();
    button.disabled = true;
    try {
      await onSubmit(form);
    } finally {
      button.disabled = false;
    }
  });
  panel.appendChild(form);
  return form;
}

// Creates a reusable table interface element.
function makeTable(panel, headers, rows, rowBuilder) {
  const wrap = document.createElement("div");
  wrap.className = "table-wrap";
  const table = document.createElement("table");
  const thead = document.createElement("thead");
  const tr = document.createElement("tr");
  headers.forEach((header) => {
    const th = document.createElement("th");
    th.textContent = header;
    tr.appendChild(th);
  });
  thead.appendChild(tr);
  const tbody = document.createElement("tbody");
  if (!rows.length) {
    const emptyRow = document.createElement("tr");
    const cell = document.createElement("td");
    cell.colSpan = headers.length;
    cell.className = "empty-state";
    cell.textContent = "No records yet.";
    emptyRow.appendChild(cell);
    tbody.appendChild(emptyRow);
  } else {
    rows.forEach((row) => {
      const tableRow = document.createElement("tr");
      rowBuilder(row, tableRow);
      tbody.appendChild(tableRow);
    });
  }
  table.append(thead, tbody);
  wrap.appendChild(table);
  panel.appendChild(wrap);
  return tbody;
}

// Creates a table cell for guest contact.
function cellGuestContact(row, name, phone, email) {
  const td = document.createElement("td");
  td.className = "reservation-guest-cell";
  const strong = document.createElement("strong");
  strong.textContent = name || "Guest";
  td.appendChild(strong);
  const detail = document.createElement("span");
  detail.className = "reservation-contact-detail";
  detail.textContent = [phone || "", email || ""].filter(Boolean).join(" · ") || "—";
  td.appendChild(detail);
  row.appendChild(td);
  return td;
}

// Creates a table cell for room details.
function cellRoomDetails(row, roomNumber, roomType) {
  const td = document.createElement("td");
  td.className = "reservation-room-cell";
  const number = document.createElement("strong");
  number.textContent = roomNumber || "—";
  const type = document.createElement("span");
  type.textContent = roomType || "Room";
  td.append(number, type);
  row.appendChild(td);
  return td;
}

// Creates a table cell for guest count.
function cellGuestCount(row, adults, children) {
  const td = document.createElement("td");
  td.className = "reservation-guests-cell";
  const adultCount = Number(adults || 0);
  const childCount = Number(children || 0);
  td.textContent = `${adultCount} adult${adultCount === 1 ? "" : "s"}${childCount > 0 ? `, ${childCount} child${childCount === 1 ? "" : "ren"}` : ""}`;
  row.appendChild(td);
  return td;
}

// Creates a table cell for status badge.
function cellStatusBadge(row, status) {
  const td = document.createElement("td");
  td.className = "reservation-status-cell";
  const badge = document.createElement("span");
  badge.className = `reservation-status-badge reservation-status-${String(status || "unknown").toLowerCase().replace(/[^a-z0-9]+/g, "-")}`;
  badge.textContent = humanize(status);
  td.appendChild(badge);
  row.appendChild(td);
  return td;
}

// Adds action menu to the interface.
function addActionMenu(container, actions) {
  const wrapper = document.createElement("div");
  wrapper.className = "reservation-action-menu";
  const button = document.createElement("button");
  button.type = "button";
  button.className = "reservation-more-button";
  button.textContent = "⋯";
  button.setAttribute("aria-label", "More actions");
  button.setAttribute("aria-haspopup", "menu");
  const menu = document.createElement("div");
  menu.className = "reservation-action-popover";
  menu.setAttribute("role", "menu");
  menu.hidden = true;

  actions.forEach((action) => {
    const item = document.createElement("button");
    item.type = "button";
    item.className = "reservation-action-item";
    item.textContent = action.label;
    item.setAttribute("role", "menuitem");
    item.addEventListener("click", () => {
      menu.hidden = true;
      button.setAttribute("aria-expanded", "false");
      action.onClick(item);
    });
    menu.appendChild(item);
  });

  const close = () => {
    menu.hidden = true;
    menu.remove();
    button.setAttribute("aria-expanded", "false");
  };
  button.addEventListener("click", (event) => {
    event.stopPropagation();
    if (!menu.hidden) { close(); return; }
    document.body.appendChild(menu);
    menu.hidden = false;
    const rect = button.getBoundingClientRect();
    const menuWidth = 180;
    const left = Math.max(8, Math.min(window.innerWidth - menuWidth - 8, rect.right - menuWidth));
    menu.style.left = `${left}px`;
    const below = rect.bottom + 6;
    menu.style.top = `${below + menu.offsetHeight <= window.innerHeight - 8 ? below : Math.max(8, rect.top - menu.offsetHeight - 6)}px`;
    button.setAttribute("aria-expanded", "true");

    window.setTimeout(() => {
      document.addEventListener("pointerdown", (outsideEvent) => {
        if (!wrapper.contains(outsideEvent.target) && !menu.contains(outsideEvent.target)) close();
      }, { once: true });
      document.addEventListener("keydown", (keyEvent) => {
        if (keyEvent.key === "Escape") close();
      }, { once: true });
    }, 0);
  });

  wrapper.append(button);
  container.appendChild(wrapper);
  return wrapper;
}

// Creates a table cell for stay schedule.
function cellStaySchedule(row, checkInDate, checkInTime, checkOutDate, checkOutTime) {
  const td = document.createElement("td");
  td.className = "reservation-stay-cell";

  const formatTime = (value) => {
    if (!value) return "";
    const time = String(value).slice(0, 5);
    const [hour, minute] = time.split(":").map(Number);
    if (!Number.isFinite(hour) || !Number.isFinite(minute)) return "";
    const suffix = hour >= 12 ? "PM" : "AM";
    const displayHour = hour % 12 || 12;
    return `${displayHour}:${String(minute).padStart(2, "0")} ${suffix}`;
  };

  const inLine = document.createElement("strong");
  inLine.className = "reservation-stay-line";
  inLine.innerHTML = `<span>In</span><b>${formatDate(checkInDate)} · ${formatTime(checkInTime) || "—"}</b>`;

  const outLine = document.createElement("span");
  outLine.className = "reservation-stay-line";
  outLine.innerHTML = `<span>Out</span><b>${formatDate(checkOutDate)} · ${formatTime(checkOutTime) || "—"}</b>`;

  td.append(inLine, outLine);
  row.appendChild(td);
  return td;
}

// Creates a table cell for with lines.
function cellWithLines(row, lines) {
  const td = document.createElement("td");
  td.className = "reservation-stay-cell";
  lines.forEach((line, index) => {
    const span = document.createElement(index === 0 ? "strong" : "span");
    span.textContent = line;
    td.appendChild(span);
  });
  row.appendChild(td);
  return td;
}

// Handles cell behavior for this page.
function cell(row, value) {
  const td = document.createElement("td");
  td.textContent = value === null || value === undefined || value === "" ? "—" : String(value);
  row.appendChild(td);
  return td;
}

// Handles currency behavior for this page.
function currency(value) {
  return new Intl.NumberFormat(undefined, { style: "currency", currency: CURRENCY_CODE }).format(Number(value || 0));
}

// Handles humanize behavior for this page.
function humanize(value) {
  return String(value || "").replaceAll("_", " ").replace(/\b\w/g, (letter) => letter.toUpperCase());
}

// Formats date for display.
function formatDate(value) {
  if (!value) return "—";
  // Accept "2026-11-20" and also longer values such as "2026-11-20T00:00:00+00:00".
  const day = String(value).slice(0, 10);
  const date = new Date(`${day}T12:00:00Z`);
  if (Number.isNaN(date.getTime())) return String(value); // never crash a whole page over one bad date
  return formatManilaDate(date);
}

// Handles today local behavior for this page.
function todayLocal() {
  return manilaDateString();
}

// Handles date offset behavior for this page.
function dateOffset(days) {
  return calendarDateOffset(manilaDateString(), days);
}

// Loads table data and updates the page.
async function loadTable(name, selection, orderColumn = "created_at") {
  const { data, error } = await sb.from(name).select(selection).order(orderColumn, { ascending: false });
  if (error) throw new Error(error.message);
  return data || [];
}

// Loads rows by role data and updates the page.
async function loadRowsByRole(name, selection, orderColumn = "created_at") {
  try {
    return await loadTable(name, selection, orderColumn);
  } catch (error) {
    notify(`Unable to load ${name.replaceAll("_", " ")}: ${error.message}`, "error");
    return [];
  }
}

// Handles filter rooms ready for arrival behavior for this page.
async function filterRoomsReadyForArrival(rooms, checkIn) {
  const candidates = Array.isArray(rooms) ? rooms : [];
  if (!candidates.length) return candidates;
  const { data, error } = await sb.rpc("get_room_cleaning_states", {
    p_room_ids: candidates.map((room) => String(room.id))
  });
  if (error) throw new Error(error.message);
  const states = new Map((data || []).map((room) => [String(room.room_id), room]));
  return candidates.filter((room) => {
    const state = states.get(String(room.id));
    if (!state || ["maintenance", "out_of_service", "inactive"].includes(state.status)) return false;
    return checkIn > todayLocal() || isRoomReadyForCheckIn(state);
  });
}

// Checks whether room ready for check in is valid or available.
function isRoomReadyForCheckIn(room) {
  return Boolean(room) &&
    ["clean", "inspected"].includes(room.cleaning_status) &&
    !["cleaning", "occupied", "maintenance", "out_of_service", "inactive"].includes(room.status);
}

// Checks whether missing profile active column is valid or available.
function isMissingProfileActiveColumn(error) {
  return error?.code === "42703"
    && /column.*(?:profiles|profile)\.active.*does not exist/i.test(error.message || "");
}

// Handles default role menus behavior for this page.
function defaultRoleMenus() {
  if (!window.__defaultRoleMenus) window.__defaultRoleMenus = JSON.parse(JSON.stringify(ROLE_MENUS));
  return window.__defaultRoleMenus;
}

// Handles apply role module overrides behavior for this page.
async function applyRoleModuleOverrides(role) {
  const defaults = defaultRoleMenus();
  ROLE_MENUS[role] = [...(defaults[role] || [])];
  try {
    const { data, error } = await sb.from("role_modules").select("module,enabled").eq("role_name", role);
    if (error || !data?.length) return;
    const off = new Set(data.filter((item) => !item.enabled).map((item) => item.module));
    const kept = ROLE_MENUS[role].filter((item) => item.startsWith("## ") || !off.has(item));
    ROLE_MENUS[role] = kept.filter((item, index) => !item.startsWith("## ") || (kept[index + 1] && !kept[index + 1].startsWith("## ")));
  } catch (error) {
    console.error("Unable to load role module settings:", error);
  }
}

/* ---------- Manager menu: a few main sections, each opening a row of tabs for its pages ---------- */
const MANAGER_GROUPS = [
  { label: "Room Management", icon: "▤", modules: ["Room Management", "Room Types"] },
  { label: "Reservations", icon: "◷", modules: ["Online Reservation", "Guest Registration", "Check-in", "Check-out", "Cancellation", "Cancellation Records"] },
  { label: "Payment Management", icon: "◈", modules: ["Billing", "Payment"] },
  { label: "Guest Services", icon: "✦", modules: ["Facilities & Amenities", "Customer Feedback"] },
  { label: "Reports & Analytics", icon: "▲", modules: ["Reports"] }
];

// Only the pages the role is allowed to open (ROLE_MENUS) are shown.
function navGroupsFor(role) {
  if (role !== "manager") return null;
  const allowed = new Set(ROLE_MENUS[role] || []);
  return MANAGER_GROUPS
    .map((group) => ({ ...group, modules: group.modules.filter((module) => allowed.has(module)) }))
    .filter((group) => group.modules.length);
}

// Opens or closes the module interface element.
function openModule(name) {
  if (name === "User Management") {
    window.location.href = "../admin/admin-users.html";
    return;
  }
  if (name === "Housekeeping") {
    window.location.href = "../housekeeping/housekeeping.html";
    return;
  }
  if (name === "Maintenance Requests") {
    window.location.href = "../maintenance/maintenance.html";
    return;
  }
  renderModule(name);
}

// Handles highlight nav behavior for this page.
function highlightNav(name) {
  const groups = navGroupsFor(activeRole);
  if (!groups) return;
  const group = groups.find((item) => item.modules.includes(name));
  document.querySelectorAll("#nav .nav-item").forEach((item) => {
    item.classList.toggle("active", item.dataset.group === (group ? group.label : "Dashboard"));
  });
}

// The row of tabs above the page. Called by renderModule every time a page opens.
function updateSubnav(name) {
  const groups = navGroupsFor(activeRole);
  let bar = document.getElementById("subnav");
  const group = groups && groups.find((item) => item.modules.includes(name));
  if (!group || group.modules.length < 2) {
    if (bar) bar.remove();
    highlightNav(name);
    return;
  }
  if (!bar) {
    bar = document.createElement("div");
    bar.id = "subnav";
    bar.className = "subnav";
    document.getElementById("content").before(bar);
  }
  bar.replaceChildren();
  group.modules.forEach((module) => {
    const tab = document.createElement("button");
    tab.type = "button";
    tab.className = `subnav-item${module === name ? " active" : ""}`;
    tab.textContent = module;
    tab.addEventListener("click", () => openModule(module));
    bar.appendChild(tab);
  });
  highlightNav(name);
}

// Adds navigation to the interface.
function addNavigation(role) {
  const nav = document.getElementById("nav");
  nav.replaceChildren();
  const groups = navGroupsFor(role);
  const entries = groups
    ? [
        { label: "Dashboard", icon: "⌂", go: "Dashboard" },
        ...groups.map((group) => ({ label: group.label, icon: group.icon, go: group.modules[0] })),
        { label: "Logout", go: "Logout" }
      ]
    : [
        ...(["housekeeping", "maintenance"].includes(role) ? [] : ["Dashboard"]),
        ...(ROLE_MENUS[role] || []),
        "Logout"
      ].map((name) => ({ label: name === "Dashboard" ? "Homepage" : name === "Guest Requests" ? "Hotel Operations" : name, go: name }));
  entries.forEach((entry, index) => {
    if (entry.label.startsWith("## ")) {
      const heading = document.createElement("div");
      heading.className = "nav-heading";
      heading.textContent = entry.label.slice(3);
      nav.appendChild(heading);
      return;
    }
    const button = document.createElement("button");
    button.type = "button";
    button.className = `nav-item${index === 0 ? " active" : ""}${entry.go === "Logout" ? " role-logout-button" : ""}`;
    button.dataset.group = entry.label;
    if (entry.icon) {
      const icon = document.createElement("span");
      icon.className = "nav-icon";
      icon.setAttribute("aria-hidden", "true");
      icon.textContent = entry.icon;
      button.append(icon, entry.label);
    } else {
      button.textContent = entry.label;
    }
    if (role === "receptionist" && entry.go === "Guest Requests") {
      button.classList.add("nav-item-with-count");
      const count = document.createElement("span");
      count.id = "complaintNavBadge";
      count.className = "nav-count";
      count.hidden = true;
      count.setAttribute("aria-label", "New complaints");
      button.appendChild(count);
    }
    button.addEventListener("click", () => {
      if (entry.go === "Logout") {
        signOut();
        return;
      }
      document.querySelectorAll(".nav-item").forEach((item) => item.classList.remove("active"));
      button.classList.add("active");
      openModule(entry.go);
    });
    nav.appendChild(button);
  });
}

// Adds overview stat to the interface.
function addOverviewStat(grid, label, value, detail = "") {
  const card = document.createElement("div");
  card.className = "stat-card";
  const title = document.createElement("span");
  title.textContent = label;
  const metric = document.createElement("strong");
  metric.textContent = String(value);
  card.append(title, metric);
  if (detail) {
    const note = document.createElement("small");
    note.textContent = detail;
    card.appendChild(note);
  }
  grid.appendChild(card);
}

// Adds overview bar chart to the interface.
function addOverviewBarChart(panel, items, formatValue = (value) => String(value)) {
  const chart = document.createElement("div");
  chart.className = "overview-chart";
  if (!items.length) {
    const empty = document.createElement("p");
    empty.className = "empty-state";
    empty.textContent = "No data to display.";
    chart.appendChild(empty);
  }
  const maximum = Math.max(1, ...items.map((item) => item.value));
  items.forEach((item) => {
    const row = document.createElement("div");
    row.className = "overview-chart-row";
    const label = document.createElement("span");
    label.textContent = item.label;
    const track = document.createElement("div");
    track.className = "overview-chart-track";
    const bar = document.createElement("div");
    bar.className = "overview-chart-bar";
    bar.style.setProperty("--chart-bar-width", `${Math.max(item.value > 0 ? 2 : 0, (item.value / maximum) * 100)}%`);
    track.appendChild(bar);
    const value = document.createElement("strong");
    value.textContent = formatValue(item.value);
    row.append(label, track, value);
    chart.appendChild(row);
  });
  panel.appendChild(chart);
}