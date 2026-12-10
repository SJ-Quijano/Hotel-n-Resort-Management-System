// Maintenance: shared state, small helpers and navigation. Loaded first.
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
  ["reports", "Maintenance Reports"]
]);

// Sidebar entries and the pill tabs shown for each one.
const NAV_GROUPS = [
  { id: "dashboard", pages: ["dashboard"] },
  { id: "requests", pages: ["maintenance-requests", "work-orders", "maintenance-staff"] },
  { id: "facilities", pages: ["facilities-equipment", "preventive-maintenance", "repair-history"] },
  { id: "spare-parts", pages: ["spare-parts"] },
  { id: "reports", pages: ["reports"] }
];

const LEGACY_SAMPLE_SCHEDULE_IDS = new Set(["MS-2601", "MS-2602", "MS-2603"]);

const today = localDate(new Date());

let data = {
  requests: [],
  schedule: [],
  activities: [],
  rooms: [],
  spareParts: [],
  inventoryTransactions: [],
  inventoryError: null
};

let currentUser;

let currentUserName = "";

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
  const group = NAV_GROUPS.find((entry) => entry.pages.includes(page)) || NAV_GROUPS[0];
  document.querySelectorAll(".mt-nav [data-group]").forEach((link) => {
    const active = link.dataset.group === group.id;
    link.classList.toggle("active", active);
    if (active) link.setAttribute("aria-current", "page");
    else link.removeAttribute("aria-current");
  });
  const tabs = $("pageTabs");
  tabs.replaceChildren();
  tabs.hidden = group.pages.length < 2;
  group.pages.forEach((tabPage) => {
    const tab = node("a", tabPage === page ? "active" : "", VIEWS.get(tabPage));
    tab.href = `#${tabPage}`;
    tab.dataset.pageLink = tabPage;
    if (tabPage === page) tab.setAttribute("aria-current", "page");
    tabs.appendChild(tab);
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
  $("pageTabs").addEventListener("click", (event) => {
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