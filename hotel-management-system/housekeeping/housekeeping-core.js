// Provides housekeeping housekeeping core behavior and data handling.
// Housekeeping: shared state, small helpers and navigation.
"use strict";

const CLEANING_STATUSES = ["dirty", "cleaning", "clean", "inspected"];

const REQUEST_STATUSES = ["sent", "accepted", "done", "confirmed"];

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
  ["reports", "Housekeeping Reports"]
]);

// Sidebar entries and the pill tabs shown for each one.
const NAV_GROUPS = [
  { id: "dashboard", pages: ["dashboard"] },
  { id: "rooms", pages: ["room-status", "room-inspection"] },
  { id: "cleaning", pages: ["cleaning-tasks", "staff-assignments", "cleaning-checklist"] },
  { id: "supplies", pages: ["linen-supplies", "lost-found"] },
  { id: "reports", pages: ["reports"] }
];

// Defines the data configuration or shared data.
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
let currentRole = "";

let toastTimer;

// Handles notify behavior for this page.
function notify(message, type) {
  const toast = document.getElementById("toast");
  toast.textContent = message;
  toast.className = `hk-toast visible${type === "error" ? " error" : ""}`;
  window.clearTimeout(toastTimer);
  toastTimer = window.setTimeout(() => { toast.className = "hk-toast"; }, 4000);
}

// Handles element behavior for this page.
function element(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

// Handles append cell behavior for this page.
function appendCell(row, value) {
  const cell = element("td", "", value === null || value === undefined || value === "" ? "—" : value);
  row.appendChild(cell);
  return cell;
}

// Handles empty row behavior for this page.
function emptyRow(body, columns, message) {
  const row = document.createElement("tr");
  const cell = element("td", "empty-row", message);
  cell.colSpan = columns;
  row.appendChild(cell);
  body.appendChild(row);
}

// Handles normalized status behavior for this page.
function normalizedStatus(value) {
  return String(value).toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
}

// Handles status badge behavior for this page.
function statusBadge(status, styleKey) {
  return element("span", `status-pill status-${normalizedStatus(styleKey || status)}`, status);
}

// Colours follow the meaning: "inspected" (shown as Clean) is the ready colour,
// "clean" (shown as Awaiting inspection) uses the inspection colour.
function cleaningBadge(status) {
  const key = { clean: "inspected", inspected: "clean" }[status] || (CLEANING_STATUSES.includes(status) ? status : "dirty");
  return statusBadge(cleaningLabel(status), key);
}

// Handles priority badge behavior for this page.
function priorityBadge(priority) {
  return element("span", `priority-pill priority-${normalizedStatus(priority)}`, priority);
}

// What people see. Stored values stay: dirty, cleaning, clean, inspected.
// Flow: Dirty -> Cleaning -> Awaiting inspection -> Clean (only Clean can be booked).
const CLEANING_LABELS = { dirty: "DIRTY", cleaning: "CLEANING", clean: "AWAITING INSPECTION", inspected: "CLEAN" };

// Handles cleaning label behavior for this page.
function cleaningLabel(status) {
  return CLEANING_LABELS[status] || "DIRTY";
}

// Handles display date behavior for this page.
function displayDate(value) {
  if (!value) return "—";
  const day = String(value).slice(0, 10);
  const parts = day.split("-").map(Number);
  if (parts.length !== 3 || parts.some(Number.isNaN)) return String(value);
  return formatManilaDate(day, { month: "short", day: "numeric", year: "numeric" });
}

// Handles display time behavior for this page.
function displayTime(value) {
  if (!value) return "—";
  const date = new Date(value);
  return Number.isNaN(date.getTime())
    ? "—"
    : formatManilaTime(date);
}

// Handles local date behavior for this page.
function localDate(date = new Date()) {
  return manilaDateString(date);
}

// Handles requested view behavior for this page.
function requestedView() {
  const view = window.location.hash.slice(1);
  return VIEWS.has(view) ? view : "dashboard";
}

// Handles activate view behavior for this page.
function activateView(view, addHistory = false) {
  const page = VIEWS.has(view) ? view : "dashboard";
  if (addHistory && window.location.hash !== `#${page}`) {
    window.history.pushState(null, "", `#${page}`);
  }
  document.querySelectorAll("[data-page]").forEach((section) => {
    section.hidden = section.dataset.page !== page;
  });
  const group = NAV_GROUPS.find((entry) => entry.pages.includes(page)) || NAV_GROUPS[0];
  document.querySelectorAll(".hk-nav [data-group]").forEach((link) => {
    const active = link.dataset.group === group.id;
    link.classList.toggle("active", active);
    if (active) link.setAttribute("aria-current", "page");
    else link.removeAttribute("aria-current");
  });
  const tabs = document.getElementById("pageTabs");
  tabs.replaceChildren();
  tabs.hidden = group.pages.length < 2;
  group.pages.forEach((tabPage) => {
    const tab = element("a", tabPage === page ? "active" : "", VIEWS.get(tabPage));
    tab.href = `#${tabPage}`;
    tab.dataset.pageLink = tabPage;
    if (tabPage === page) tab.setAttribute("aria-current", "page");
    tabs.appendChild(tab);
  });
  document.getElementById("activeViewLabel").textContent = `HOUSEKEEPING · ${VIEWS.get(page).toUpperCase()}`;
  document.title = `LUNARA | ${VIEWS.get(page)}`;
  if (addHistory) window.scrollTo(0, 0);
}

// Handles report error behavior for this page.
function reportError(error, message) {
  console.error(message, error);
  notify(`${message} ${error.message || "Please try again."}`, "error");
}

// Updates feature state state or configuration.
function setFeatureState(id, message, isError = false) {
  const state = document.getElementById(id);
  state.hidden = !message;
  state.textContent = message || "";
  state.classList.toggle("error", isError);
}

// Binds event handlers for navigation.
function bindNavigation() {
  document.querySelector(".hk-nav").addEventListener("click", (event) => {
    const link = event.target.closest("a[data-page-link]");
    if (!link) return;
    event.preventDefault();
    activateView(link.dataset.pageLink, true);
  });
  document.getElementById("pageTabs").addEventListener("click", (event) => {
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

// Populates select controls or table content.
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