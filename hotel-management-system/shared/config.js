// Provides shared staff utilities config behavior and data handling.
// Set these values from Supabase Project Settings > API before starting the app.
const SUPABASE_URL = "https://srkdhwvkorvjfejleflg.supabase.co";
const SUPABASE_ANON_KEY = "sb_publishable_HK_E1EGgEkxHTPQjEuDgNw_saSLaZfn";
const CURRENCY_CODE = "PHP";
const HOTEL_TIME_ZONE = "Asia/Manila";

// Handles manila date string behavior for this page.
function manilaDateString(value = new Date()) {
  const parts = new Intl.DateTimeFormat("en", {
    timeZone: HOTEL_TIME_ZONE,
    year: "numeric",
    month: "2-digit",
    day: "2-digit"
  }).formatToParts(value);
  const part = (type) => parts.find((item) => item.type === type)?.value;
  return `${part("year")}-${part("month")}-${part("day")}`;
}

// Handles calendar date offset behavior for this page.
function calendarDateOffset(value, days) {
  const [year, month, day] = value.slice(0, 10).split("-").map(Number);
  const date = new Date(Date.UTC(year, month - 1, day + days));
  return date.toISOString().slice(0, 10);
}

// Handles manila midnight iso behavior for this page.
function manilaMidnightIso(value) {
  const [year, month, day] = value.slice(0, 10).split("-").map(Number);
  return new Date(Date.UTC(year, month - 1, day, -8)).toISOString();
}

// Formats manila date for display.
function formatManilaDate(value, options = { dateStyle: "medium" }) {
  const text = String(value);
  const date = /^\d{4}-\d{2}-\d{2}$/.test(text)
    ? new Date(`${text}T12:00:00Z`)
    : new Date(value);
  return new Intl.DateTimeFormat(undefined, { ...options, timeZone: HOTEL_TIME_ZONE }).format(date);
}

// Formats manila date time for display.
function formatManilaDateTime(value, options = { dateStyle: "medium", timeStyle: "short" }) {
  return new Intl.DateTimeFormat(undefined, {
    ...options,
    timeZone: HOTEL_TIME_ZONE
  }).format(new Date(value));
}

// Formats manila time for display.
function formatManilaTime(value, options = { hour: "numeric", minute: "2-digit" }) {
  return new Intl.DateTimeFormat(undefined, {
    ...options,
    timeZone: HOTEL_TIME_ZONE
  }).format(new Date(value));
}

// Password rules used by every password form (sign-up, reset, first sign-in, admin).
const PASSWORD_RULES = {
  length: (password) => password.length >= 8 && password.length <= 128,
  upper: (password) => /[A-Z]/.test(password),
  number: (password) => /[0-9]/.test(password),
  special: (password) => /[^A-Za-z0-9]/.test(password)
};
const PASSWORD_REQUIREMENTS_TEXT = "Use 8–128 characters with an uppercase letter, a number and a special character.";

// Checks whether valid password is valid or available.
function isValidPassword(password) {
  return typeof password === "string" && Object.values(PASSWORD_RULES).every((test) => test(password));
}

if (!window.supabase) {
  throw new Error("Supabase client failed to load. Check your network connection.");
}

const sb = window.supabase.createClient(SUPABASE_URL, SUPABASE_ANON_KEY, {
  auth: { autoRefreshToken: true, persistSession: true, detectSessionInUrl: true }
});

// Handles record auth event behavior for this page.
async function recordAuthEvent(action) {
  let error;
  try {
    const result = await sb.rpc("log_auth_event", { p_action: action });
    error = result.error;
  } catch (requestError) {
    error = requestError;
  }
  if (!error) return null;

  console.error(`Unable to record authentication event "${action}":`, error);
  try {
    sessionStorage.setItem(
      "hotel_audit_warning",
      `Your sign-in succeeded, but activity logging is unavailable (${error.message}). Apply supabase/migrations/002_auth_event.sql in the Supabase SQL Editor, then refresh the page.`
    );
  } catch (storageError) {
    console.error("Unable to preserve the authentication logging warning:", storageError);
  }
  return error;
}

// Menu per role for staff/dashboard.html (staff, including the administrator).
// Guests use guest/guest-dashboard.html, which has its own fixed menu.
const ROLE_MENUS = {
  receptionist: ["Room Availability", "Guest Registration", "Walk-in Booking", "Reservations", "Check-in", "Check-out", "Payment", "Guest Requests"],
  reservation_officer: ["Booking Calendar", "Room Availability", "Guest Booking Details", "Reservation Requests", "Booking Changes", "Cancellation Records", "Reservation Reports", "New Reservation"],
  manager: ["Room Management", "Room Types", "Online Reservation", "Guest Registration", "Check-in", "Check-out", "Billing", "Payment", "Cancellation", "Cancellation Records", "Facilities & Amenities", "Customer Feedback", "Reports"],
  accountant: ["Guest Registration", "Check-out", "Billing", "Payment", "Cancellation", "Reports", "Audit Logs"]
};