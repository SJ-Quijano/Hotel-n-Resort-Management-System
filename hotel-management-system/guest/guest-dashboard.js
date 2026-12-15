/* Guest dashboard */

// Shared hotel and payment configuration for the guest dashboard.
const HOTEL_INFO = "Front desk is open 24/7. Please bring a valid ID at check-in."; // edit freely
const PAID_PAYMENT_STATUSES = ["completed", "paid", "succeeded"];

// Short DOM, text, date, and currency helpers used across the dashboard.
const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => [...r.querySelectorAll(s)];
const esc = (v) => String(v ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const money = (n) => new Intl.NumberFormat("en-PH", {
  style: "currency",
  currency: "PHP"
}).format(Number(n || 0));
const parseDate = (d) => new Date(`${d}T00:00:00`);
const fmtDate = (d) => (d ? formatManilaDate(d, { month: "short", day: "numeric", year: "numeric" }) : "-");
const fmtTime = (value) => {
  if (!value) return "—";
  const [hours, minutes] = String(value).split(":").map(Number);
  if (!Number.isInteger(hours) || !Number.isInteger(minutes)) return "—";
  return formatManilaTime(new Date(Date.UTC(2000, 0, 1, hours - 8, minutes)));
};
const localToday = () => {
  return manilaDateString();
};
const nightsBetween = (a, b) => Math.max(1, Math.round((parseDate(b) - parseDate(a)) / 864e5));
const cls = (s) => String(s || "").toLowerCase().replace(/[^a-z_]/g, "");

// Store the signed-in guest and all dashboard data.
const state = {
  uid: null, email: "", profile: {}, guest: null,
  defaultCheckInTime: null, defaultCheckOutTime: null,
  reservations: [], invoices: [], payments: [], feedback: [], complaints: [], complaintAlerts: [], serviceRequests: [],
  notifiedComplaintAlertIds: new Set(),
  filter: "all", warnings: []
};

/* ---------- data ---------- */
// Record a data-loading error and add it to the dashboard warning list.
function note(label, error) {
  if (error) {
    console.error(label, error);
    state.warnings.push(`${label}: ${error.message}`);
  }
}

// Load the guest profile and all account information needed by the dashboard.
async function load() {
  const { data: { session } } = await sb.auth.getSession();
  state.uid = session.user.id;
  state.email = session.user.email || "";

  const [prof, guestRes, bookingSettings] = await Promise.all([
    sb.from("profiles").select("full_name,email,phone").eq("id", state.uid).maybeSingle(),
    sb.from("guests").select("*").or(`user_id.eq.${state.uid},profile_id.eq.${state.uid}`).limit(1).maybeSingle(),
    sb.rpc("public_booking_settings")
  ]);
  note("Profile", prof.error);
  note("Guest record", guestRes.error);
  note("Booking settings", bookingSettings.error);
  state.profile = prof.data || {};
  state.guest = guestRes.data || null;
  state.defaultCheckInTime = bookingSettings.data?.default_check_in_time || null;
  state.defaultCheckOutTime = bookingSettings.data?.default_check_out_time || null;

  if (!state.guest) return;
  const gid = state.guest.id;

  let r = await sb.from("reservations").select("*, rooms(room_number, room_types(name))")
    .eq("guest_id", gid).order("check_in", { ascending: false });
  if (r.error) {
    r = await sb.from("reservations").select("*").eq("guest_id", gid).order("check_in", { ascending: false });
  }
  note("Reservations", r.error);
  state.reservations = r.data || [];

  const ids = state.reservations.map((x) => x.id);
  if (ids.length) {
    const inv = await sb.from("invoices").select("*").in("reservation_id", ids);
    note("Invoices", inv.error);
    state.invoices = inv.data || [];
    const invIds = state.invoices.map((x) => x.id);
    if (invIds.length) {
      const pay = await sb.from("payments").select("*").in("invoice_id", invIds);
      note("Payments", pay.error);
      state.payments = pay.data || [];
    }
  }
  const fb = await sb.from("feedback").select("*").eq("guest_id", gid).order("created_at", { ascending: false });
  note("Feedback", fb.error);
  state.feedback = fb.data || [];

  const [complaints, alerts] = await Promise.all([
    sb.from("guest_complaints").select("*").eq("guest_profile_id", state.uid).order("created_at", { ascending: false }),
    sb.from("guest_complaint_alerts").select("id,complaint_id,message,created_at,read_at").eq("guest_profile_id", state.uid).order("created_at", { ascending: false }).limit(20)
  ]);
  note("Complaints", complaints.error);
  note("Complaint alerts", alerts.error);
  state.complaints = complaints.data || [];
  state.complaintAlerts = alerts.data || [];
  await loadServiceRequests();
}

// Load service requests for the signed-in guest.
async function loadServiceRequests(silent = false) {
  const { data, error } = await sb.from("guest_service_requests")
    .select("id,reservation_id,room_number,request_type,description,status,created_at,completed_at")
    .eq("guest_profile_id", state.uid)
    .order("created_at", { ascending: false });
  if (!silent) note("Service requests", error);
  state.serviceRequests = data || [];
}

/* ---------- derived helpers ---------- */
// Find reservations, invoices, and payment totals for dashboard records.
const resById = (id) => state.reservations.find((r) => r.id === id);
const invoiceFor = (res) => state.invoices.find((i) => i.reservation_id === res.id);
const paidOn = (inv) => state.payments
  .filter((p) => p.invoice_id === inv.id && PAID_PAYMENT_STATUSES.includes(String(p.status || "").toLowerCase())) 
  .reduce((s, p) => s + Number(p.amount || 0), 0);
function payState(inv) {
  const total = Number(inv.total || 0);
  const paid = paidOn(inv);
  if (String(inv.status || "").toLowerCase() === "paid" || (total > 0 && paid >= total)) return "paid";
  return paid > 0 ? "partial" : "unpaid";
}
const labelOf = (s) => s.replace("_", " ");
const status = (r) => String(r.status || "").toLowerCase();
const isCancelled = (r) => status(r) === "cancelled" || status(r) === "canceled";
const isPast = (r) => !isCancelled(r) && (["checked_out", "completed"].includes(status(r)) || r.check_out < localToday());
const isUpcoming = (r) => !isCancelled(r) && !isPast(r);
//const canChange = (r) => ["pending", "confirmed"].includes(status(r)) && r.check_in > localToday();
const canChange = (r) => ["pending", "reserved", "confirmed"].includes(status(r)) && r.check_in > localToday();
const requestLinesOf = (value) => String(value || "")
  .replace(/\r\n?/g, "\n")
  .split("\n")
  .map((line) => line.trim())
  .filter(Boolean);
const markerTextOf = (line) => {
  const text = String(line || "").trim();
  if (!text.startsWith("[")) return "";
  const close = text.indexOf("]");
  return close >= 0 ? text.slice(0, close + 1) : "";
};
const visibleSpecialRequests = (value) => requestLinesOf(value)
  .filter((line) => {
    const marker = markerTextOf(line).toLowerCase();
    return !marker.startsWith("[guest change request") && !marker.startsWith("[change request handled") && !marker.startsWith("[request handled");
  })
  .join("\n");
const openChangeRequests = (value) => requestLinesOf(value)
  .filter((line) => markerTextOf(line).toLowerCase().startsWith("[guest change request"))
  .map((line) => line.slice(markerTextOf(line).length).trim())
  .filter(Boolean)
  .map((text) => ({ text, status: "Pending" }));
const handledChangeRequests = (value) => requestLinesOf(value)
  .filter((line) => markerTextOf(line).toLowerCase().startsWith("[change request handled"))
  .map((line) => line.slice(markerTextOf(line).length).trim())
  .filter(Boolean)
  .map((text) => ({ text, status: "Completed" }));
const allChangeRequests = (value) => [...openChangeRequests(value), ...handledChangeRequests(value)];
const roomLabel = (r) => {
  const type = r.rooms?.room_types?.name;
  const num = r.rooms?.room_number;
  return type ? `${type}${num ? ` · Room ${num}` : ""}` : `Room ${r.room_id ?? ""}`.trim();
};

/* ---------- ui helpers ---------- */
// Show a short temporary dashboard notice.
function toast(msg) {
  const t = $("#toast");
  t.textContent = msg;
  t.hidden = false;
  clearTimeout(toast.timer);
  toast.timer = setTimeout(() => (t.hidden = true), 3500);
}
const openModal = (html) => { $("#modalBody").innerHTML = html; $("#modal").hidden = false; };
const closeModal = () => { $("#modal").hidden = true; };

// Names shown in the dashboard page title.
const titles = { overview: "Overview", bookings: "My Reservations", billing: "Billing & Receipts", reviews: "Feedback & Reviews", services: "Service Requests", profile: "My Profile" };
// Switch between dashboard views and update the active navigation item.
function show(view) {
  $$(".view").forEach((v) => v.classList.toggle("active", v.id === `view-${view}`));
  $$(".nav-btn[data-view]").forEach((b) => b.classList.toggle("active", b.dataset.view === view));
  $("#viewTitle").textContent = titles[view];
  $("#sidebar").classList.remove("open");
}

/* ---------- renderers ---------- */
// Render a warning banner at the top of the dashboard.
function renderBanner() {
  const b = $("#banner");
  const msgs = [];
  if (!state.guest) msgs.push("Your guest profile isn't set up yet. Fill in My Profile and save to create it.");
  if (state.warnings.length) msgs.push(`Some information couldn't be loaded (${esc(state.warnings[0])}). Please contact the front desk if this continues.`);
  b.hidden = !msgs.length;
  b.innerHTML = msgs.join("<br>");
}

// Render the overview cards and next stay summary.
function renderOverview() {
  $("#guestName").textContent = state.guest?.full_name || state.profile.full_name || state.email;
  const up = state.reservations.filter(isUpcoming);
  $("#statUpcoming").textContent = up.length;
  $("#statPast").textContent = state.reservations.filter(isPast).length;
  const due = state.invoices.reduce((s, i) => {
    const res = resById(i.reservation_id);
    if (!res || isCancelled(res)) return s;
    return s + Math.max(0, Number(i.total || 0) - paidOn(i));
  }, 0);
  $("#statDue").textContent = money(due);

  const next = [...up].sort((a, b) => a.check_in.localeCompare(b.check_in))[0];
  $("#nextStay").innerHTML = next
    ? `<h2>Your next stay</h2>
       <p><b>${esc(roomLabel(next))}</b><br>${fmtDate(next.check_in)} → ${fmtDate(next.check_out)} (${nightsBetween(next.check_in, next.check_out)} nights)</p>
       <p class="muted">Check-in from ${fmtTime(next.check_in_time)} · Check-out until ${fmtTime(next.check_out_time)}</p>
       <button class="btn sm" data-details="${esc(next.id)}">Check-in details</button>`
    : `<h2>No upcoming stays</h2><p>Ready for a getaway?</p><a class="btn primary sm" href="../public/book.html">Book a room</a>`;
  $("#hotelInfo").innerHTML = `<h2>Hotel information</h2><p>Check-in from <b>${fmtTime(state.defaultCheckInTime)}</b> · Check-out until <b>${fmtTime(state.defaultCheckOutTime)}</b></p><p class="muted">${esc(HOTEL_INFO)}</p>`;
}

// Render the reservation list with the selected status filter.
function renderBookings() {
  const f = state.filter;
  const list = state.reservations.filter((r) =>
    f === "all" || (f === "upcoming" && isUpcoming(r)) || (f === "past" && isPast(r)) || (f === "cancelled" && isCancelled(r)));
  $("#bookingList").innerHTML = list.length ? list.map((r) => `
    <div class="booking">
      <div>
        <h3>${esc(roomLabel(r))} <span class="badge ${cls(r.status)}">${esc(labelOf(String(r.status || "")))}</span></h3>
        <div class="muted">${fmtDate(r.check_in)} → ${fmtDate(r.check_out)} · ${esc(r.adults ?? 1)} adult(s) · ${esc(r.children ?? 0)} child(ren) · ${money(r.total_amount)}</div>
      </div>
      <div class="actions">
        <button class="btn sm" data-details="${esc(r.id)}">Check-in details</button>
        ${canChange(r) ? `<button class="btn sm" data-change="${esc(r.id)}">Request change</button>
                          <button class="btn sm danger" data-cancel="${esc(r.id)}">Cancel</button>` : ""}
      </div>
    </div>`).join("") : '<p class="muted">No reservations here yet.</p>';
}

// Render invoice and payment rows.
function renderBilling() {
  const rows = state.invoices.map((inv) => {
    const res = resById(inv.reservation_id);
    const ps = payState(inv);
    const cancelled = res && isCancelled(res);
    return `<tr>
      <td>${esc(inv.invoice_number || `#${inv.id}`)}</td>
      <td>${res ? `${esc(roomLabel(res))}<br><span class="muted">${fmtDate(res.check_in)} → ${fmtDate(res.check_out)}</span>` : "-"}</td>
      <td>${money(inv.total)}</td>
      <td>${money(paidOn(inv))}</td>
      <td><span class="badge ${ps}">${labelOf(ps)}</span></td>
      <td class="actions">
        <button class="btn sm" data-receipt="${esc(inv.id)}">${ps === "paid" ? "Receipt" : "Invoice"}</button>
      </td></tr>`;
  });
  $("#billingRows").innerHTML = rows.join("") || '<tr><td colspan="6" class="muted">No invoices yet. They appear once your reservation is confirmed.</td></tr>';
}

// Render completed-stay review options and submitted feedback.
function renderReviews() {
  const reviewed = new Set(state.feedback.map((f) => f.reservation_id));
  const eligible = state.reservations.filter((r) => isPast(r) && !reviewed.has(r.id));
  $("#reviewReservation").innerHTML = eligible.length
    ? eligible.map((r) => `<option value="${esc(r.id)}">${esc(roomLabel(r))} · ${fmtDate(r.check_in)}</option>`).join("")
    : '<option value="">No completed stays to review</option>';
  $("#reviewList").innerHTML = state.feedback.map((f) => {
    const res = resById(f.reservation_id);
    const rating = Math.min(5, Math.max(0, Number(f.rating) || 0));
    return `<div class="card"><div class="stars">${"★".repeat(rating)}${"☆".repeat(5 - rating)}</div>
      <p>${esc(f.comment || f.comments || "")}</p>
      <p class="muted">${res ? `${esc(roomLabel(res))} · ` : ""}${f.created_at ? fmtDate(f.created_at.slice(0, 10)) : ""}</p></div>`;
  }).join("");
}

// Render complaints and staff updates.
function renderComplaints() {
  const stay = $("#complaintStay");
  const stays = state.reservations;
  stay.innerHTML = `<option value="">No specific stay</option>${stays.map((reservation) =>
    `<option value="${esc(reservation.id)}">${esc(roomLabel(reservation))} · ${fmtDate(reservation.check_in)}</option>`
  ).join("")}`;

  $("#complaintAlerts").innerHTML = state.complaintAlerts.length
    ? state.complaintAlerts.map((alert) => `<p class="muted">${esc(alert.message)} · ${fmtDate(alert.created_at.slice(0, 10))}</p>`).join("")
    : "";
  $("#complaintList").innerHTML = state.complaints.length ? state.complaints.map((complaint) => {
    const reservation = resById(complaint.reservation_id);
    const statusText = { submitted: "Submitted", in_progress: "In Progress", resolved: "Resolved" }[complaint.status] || complaint.status;
    return `<article class="card">
      <h3>${esc(complaint.category.replaceAll("_", " "))} <span class="badge ${cls(complaint.status)}">${esc(statusText)}</span></h3>
      <p>${esc(complaint.description)}</p>
      <p class="muted">${reservation ? `${esc(roomLabel(reservation))} · ` : ""}${fmtDate(complaint.created_at.slice(0, 10))}</p>
      ${complaint.staff_reply ? `<p><strong>Staff reply:</strong> ${esc(complaint.staff_reply)}</p>` : ""}
      ${complaint.resolution_note ? `<p><strong>Resolution:</strong> ${esc(complaint.resolution_note)}</p>` : ""}
      ${complaint.reopen_reason ? `<p><strong>Reason for reopening:</strong> ${esc(complaint.reopen_reason)}</p>` : ""}
      ${complaint.status === "resolved" ? `<button class="btn sm" type="button" data-reopen-complaint="${esc(complaint.id)}">Reopen complaint</button>` : ""}
    </article>`;
  }).join("") : '<p class="muted">You have not submitted any complaints.</p>';
}

// Ask for a reason before reopening a complaint.
function askComplaintReopenReason() {
  return new Promise((resolve) => {
    let settled = false;
    const modal = $("#modal");
    const previousClose = $("#modalClose").onclick;
    const previousBackdrop = modal.onclick;
    const finish = (reason) => {
      if (settled) return;
      settled = true;
      $("#modalClose").onclick = previousClose;
      modal.onclick = previousBackdrop;
      closeModal();
      resolve(reason);
    };
    openModal(`<h2>Reopen complaint</h2>
      <p>Tell us why this complaint needs further attention.</p>
      <form id="reopenComplaintForm">
        <label for="reopenComplaintReason">Reason</label>
        <textarea id="reopenComplaintReason" rows="4" maxlength="500" required placeholder="Explain what still needs to be addressed"></textarea>
        <div class="actions">
          <button class="btn" id="cancelReopenComplaint" type="button">Cancel</button>
          <button class="btn primary" type="submit">Reopen complaint</button>
        </div>
      </form>`);
    $("#modalClose").onclick = () => finish(null);
    modal.onclick = (event) => { if (event.target === modal) finish(null); };
    $("#cancelReopenComplaint").onclick = () => finish(null);
    $("#reopenComplaintForm").onsubmit = (event) => {
      event.preventDefault();
      const reason = $("#reopenComplaintReason").value.trim();
      if (!reason) return $("#reopenComplaintReason").focus();
      finish(reason);
    };
    $("#reopenComplaintReason").focus();
  });
}

// Refresh complaint and alert records, then redraw the complaints section.
async function refreshComplaintUpdates() {
  const [complaints, alerts] = await Promise.all([
    sb.from("guest_complaints").select("*").eq("guest_profile_id", state.uid).order("created_at", { ascending: false }),
    sb.from("guest_complaint_alerts").select("id,complaint_id,message,created_at,read_at").eq("guest_profile_id", state.uid).order("created_at", { ascending: false }).limit(20)
  ]);
  if (!complaints.error) state.complaints = complaints.data || [];
  if (!alerts.error) {
    state.complaintAlerts = alerts.data || [];
    state.complaintAlerts.forEach((alert) => {
      if (state.notifiedComplaintAlertIds.has(alert.id)) return;
      state.notifiedComplaintAlertIds.add(alert.id);
      toast(alert.message);
    });
  }
  renderComplaints();
}

// Render active service requests and the request form.
function renderServiceRequests() {
  const activeStays = state.reservations.filter((reservation) => status(reservation) === "checked_in" && reservation.check_out >= localToday());
  const select = $("#serviceReservation");
  select.innerHTML = activeStays.length
    ? activeStays.map((reservation) => `<option value="${esc(reservation.id)}">${esc(roomLabel(reservation))}</option>`).join("")
    : '<option value="">No active checked-in stay</option>';
  $("#serviceRequestForm button[type='submit']").disabled = !activeStays.length;
  $("#serviceRequestList").innerHTML = state.serviceRequests.length ? state.serviceRequests.map((request) => {
    const typeLabel = { towels: "Extra towels", bottled_water: "Bottled water", room_cleaning: "Room cleaning", other: "Other" }[request.request_type] || request.request_type;
    const statusLabel = { sent: "Sent", accepted: "Accepted", done: "Done", confirmed: "Confirmed" }[request.status] || request.status;
    return `<article class="card">
      <h3>${esc(typeLabel)} · Room ${esc(request.room_number)} <span class="badge ${cls(request.status)}">${esc(statusLabel)}</span></h3>
      ${request.description ? `<p>${esc(request.description)}</p>` : ""}
      <p class="muted">Sent ${fmtDate(request.created_at.slice(0, 10))}</p>
      ${request.status === "done" ? `<button class="btn sm" type="button" data-confirm-service="${esc(request.id)}">Confirm completed</button>` : ""}
    </article>`;
  }).join("") : '<p class="muted">No service requests yet.</p>';
}

// Fill the guest profile fields.
function renderProfile() {
  $("#pName").value = state.guest?.full_name || state.profile.full_name || "";
  $("#pEmail").value = state.guest?.email || state.profile.email || state.email;
  $("#pPhone").value = state.guest?.phone || state.profile.phone || "";
  $("#pAddress").value = state.guest?.address || "";
}

// Refresh every dashboard section.
function renderAll() {
  renderBanner(); renderOverview(); renderBookings(); renderBilling(); renderReviews(); renderComplaints(); renderServiceRequests(); renderProfile();
}

/* ---------- actions ---------- */
// Open a stay details dialog.
function showDetails(id) {
  const r = resById(id);
  if (!r) return;
  openModal(`<h2>Stay details</h2>
    <p><b>${esc(roomLabel(r))}</b> <span class="badge ${cls(r.status)}">${esc(labelOf(String(r.status || "")))}</span></p>
    <p>Arrival: <b>${fmtDate(r.check_in)}</b>, from ${fmtTime(r.check_in_time)}<br>Departure: <b>${fmtDate(r.check_out)}</b>, until ${fmtTime(r.check_out_time)}</p>
    <p>Guests: ${esc(r.adults ?? 1)} adult(s) · ${esc(r.children ?? 0)} child(ren)<br>
       Rate: ${money(r.nightly_rate)} / night · Total: ${money(r.total_amount)}</p>
    ${visibleSpecialRequests(r.special_requests) ? `<div class="muted"><b>Special requests</b><ul>${visibleSpecialRequests(r.special_requests).split("\n").map((line) => `<li>${esc(line)}</li>`).join("")}</ul></div>` : ""}
    ${allChangeRequests(r.special_requests).length ? `<div class="muted"><b>Change requests</b><ul>${allChangeRequests(r.special_requests).map((entry) => `<li>${esc(entry.text)} <span class="request-status">${esc(entry.status)}</span></li>`).join("")}</ul></div>` : ""}
    <p class="muted">Please bring a valid ID.</p>`);
}

let pendingCancelId = null;

// Open or confirm the reservation cancellation flow.
function cancelReservation(id) {
  const r = resById(id);
  pendingCancelId = id;
  if (!$("#cancelModal")) { if (confirm("Cancel this reservation?")) confirmCancel(); else pendingCancelId = null; return; }
  $("#cancelModalText").textContent = r ? `${roomLabel(r)} · ${fmtDate(r.check_in)} → ${fmtDate(r.check_out)}` : "";
  $("#cancelModal").hidden = false;
  $("#cancelKeep").focus();
}

// Cancel the selected reservation through the database function.
async function confirmCancel() {
  const id = pendingCancelId;
  if (!id) return;
  const button = $("#cancelConfirm") || { disabled: false };
  button.disabled = true;
  const { error } = await sb.rpc("guest_cancel_reservation", { p_reservation: id });
  button.disabled = false;
  if ($("#cancelModal")) $("#cancelModal").hidden = true;
  pendingCancelId = null;
  if (error) { console.error(error); return toast(`Couldn't cancel: ${error.message}`); }
  const r = resById(id);
  if (r) r.status = "cancelled";
  renderAll();
  toast("Reservation cancelled");
}

// Open the reservation change request form.
function changeForm(id) {
  openModal(`<h2>Request a change</h2>
    <p class="muted">Tell us what you'd like to change (dates, room, guests). The front desk will confirm with you.</p>
    <form id="changeForm">
      <label>Your request <textarea id="changeNote" rows="4" maxlength="500" required></textarea></label>
      <button class="btn primary" type="submit">Send request</button>
    </form>`);
  $("#changeForm").onsubmit = async (e) => {
    e.preventDefault();
    const { error } = await sb.rpc("guest_request_reservation_change", { p_reservation: id, p_note: $("#changeNote").value.trim() });
    if (error) { console.error(error); return toast(`Couldn't send request: ${error.message}`); }
    closeModal();
    toast("Request sent to the front desk");
  };
}

// Open an invoice or paid receipt dialog.
async function printGuestReceipt(invoiceId, button) {
  if (typeof printDocument !== "function") {
    toast("Printing is unavailable: the shared receipt template did not load.");
    return;
  }
  button.disabled = true;
  try {
    const invoiceSnapshot = state.invoices.find((item) => String(item.id) === String(invoiceId));
    if (!invoiceSnapshot) {
      toast("This invoice is no longer available.");
      return;
    }
    const [invoiceRes, paymentRes, reservationRes, guestRes, profileRes, usageRes, servicesRes, settingsRes] = await Promise.all([
      sb.from("invoices").select("*").eq("id", invoiceId).maybeSingle(),
      sb.from("payments").select("*").eq("invoice_id", invoiceId).order("paid_at", { ascending: true }),
      sb.from("reservations").select("*, rooms(room_number, room_types(name))").eq("id", invoiceSnapshot.reservation_id).maybeSingle(),
      sb.from("guests").select("full_name,email,phone").eq("id", state.guest.id).maybeSingle(),
      sb.from("profiles").select("full_name,email,phone").eq("id", state.uid).maybeSingle(),
      sb.from("service_usage").select("service_id,quantity,unit_price").eq("invoice_id", invoiceId),
      sb.from("services").select("id,name"),
      sb.from("system_settings").select("key,value").in("key", ["hotel_name", "support_email"])
    ]);
    const failure = invoiceRes.error || paymentRes.error || reservationRes.error || guestRes.error || profileRes.error;
    if (failure) {
      console.error("Unable to load current receipt information:", failure);
      toast(`Unable to load the latest receipt information: ${failure.message}`);
      return;
    }
    if (usageRes.error) console.error("Unable to load guest receipt charge details:", usageRes.error);
    if (servicesRes.error) console.error("Unable to load guest receipt service names:", servicesRes.error);
    if (settingsRes.error) console.warn("Unable to load optional hotel contact details for the receipt:", settingsRes.error);
    const invoice = invoiceRes.data;
    if (!invoice) {
      toast("This invoice is no longer available.");
      return;
    }
    const reservation = reservationRes.data;
    const guest = guestRes.data || state.guest || {};
    const profile = profileRes.data || state.profile || {};
    const transactions = paymentRes.data || [];
    const payments = transactions.filter((item) =>
      PAID_PAYMENT_STATUSES.includes(String(item.status || "").toLowerCase())
    );
    const total = Number(invoice.total || 0);
    const paid = payments.reduce((sum, item) => sum + Number(item.amount || 0), 0);
    const balance = Math.max(0, total - paid);
    const invoiceStatus = String(invoice.status || "").toLowerCase();
    const paymentStatus = invoiceStatus === "void"
      ? "Void"
      : total > 0 && paid >= total
        ? "Paid"
        : paid > 0
          ? "Partially paid"
          : "Unpaid — due at the property";
    const methods = [...new Set(transactions.map((item) =>
      String(item.method || "").replace(/_/g, " ").replace(/\b\w/g, (letter) => letter.toUpperCase())
    ).filter(Boolean))];
    const serviceNames = new Map((servicesRes.data || []).map((service) => [service.id, service.name]));
    const chargeItems = (usageRes.data || []).map((usage) => ({
      label: `${serviceNames.get(usage.service_id) || "Service"} × ${usage.quantity}`,
      amount: Number(usage.unit_price) * Number(usage.quantity)
    }));
    const additionalChargeTotal = chargeItems.reduce((sum, item) => sum + item.amount, 0);
    const chargeItemizationAvailable = !usageRes.error;
    const additionalCharges = chargeItemizationAvailable
      ? money(additionalChargeTotal)
      : invoice.additional_charges == null
        ? "Itemization unavailable"
        : money(invoice.additional_charges);
    const room = reservation?.rooms;
    const settings = new Map((settingsRes.data || []).map((setting) => [setting.key, String(setting.value || "").trim()]));
    const propertyInfo = [
      settings.get("hotel_name") && settings.get("hotel_name").toLowerCase() !== "lunara hotel & resort"
        ? settings.get("hotel_name")
        : "",
      settings.get("support_email") ? `Contact: ${settings.get("support_email")}` : ""
    ].filter(Boolean).join(" · ");
    const transactionRows = transactions.map((item) => [
      item.paid_at ? fmtDate(item.paid_at.slice(0, 10)) : "—",
      item.transaction_reference || item.reference_number || item.reference || "—",
      String(item.method || "—").replace(/_/g, " ").replace(/\b\w/g, (letter) => letter.toUpperCase()),
      money(item.amount),
      String(item.status || "—").replace(/_/g, " ").replace(/\b\w/g, (letter) => letter.toUpperCase())
    ]);

    printDocument({
      layout: "receipt",
      heading: invoiceStatus === "paid" || paymentStatus === "Paid" ? "Payment receipt" : "Invoice",
      reference: `Invoice ${invoice.invoice_number || `#${invoice.id}`}${invoice.issued_at ? ` · ${fmtDate(invoice.issued_at.slice(0, 10))}` : ""}`,
      propertyInfo,
      sections: [
        {
          title: "Guest information",
          rows: [
            ["Guest name", guest.full_name || profile.full_name || state.email],
            ["Email address", guest.email || profile.email || state.email],
            ["Contact number", guest.phone || profile.phone || "—"]
          ]
        },
        {
          title: "Reservation details",
          rows: reservation
            ? [
                ["Room", room ? `${room.room_number} · ${room.room_types?.name || "Room"}` : "—"],
                ["Check-in", fmtDate(reservation.check_in)],
                ["Check-out", fmtDate(reservation.check_out)],
                ["Nights", String(nightsBetween(reservation.check_in, reservation.check_out))],
                ["Guests", `${reservation.adults ?? 0} adult(s) · ${reservation.children ?? 0} child(ren)`],
                ...(reservation.check_in_time ? [["Arrival time", fmtTime(reservation.check_in_time)]] : []),
                ...(reservation.check_out_time ? [["Departure time", fmtTime(reservation.check_out_time)]] : []),
                ["Reservation status", labelOf(String(reservation.status || "—"))]
              ]
            : [["Reservation", String(invoice.reservation_id)]]
        },
        {
          title: "Payment summary",
          rows: [
            ...(reservation && chargeItemizationAvailable
              ? [["Room subtotal", money(Math.max(0, Number(invoice.subtotal ?? invoice.total) - additionalChargeTotal))]]
              : []),
            ["Subtotal", money(invoice.subtotal ?? invoice.total)],
            ["Additional charges", additionalCharges],
            ...(invoice.discount_amount != null ? [["Discount", money(invoice.discount_amount)]] : []),
            ...(Number(invoice.tax_amount) > 0 ? [["Tax", money(invoice.tax_amount)]] : []),
            ["Total amount", money(total), true],
            ["Payment method", methods.join(", ") || "No payment recorded"],
            ["Payment status", paymentStatus],
            ["Amount paid", money(paid)],
            ["Balance due", money(balance), true]
          ]
        },
        {
          title: "Additional charge details",
          rows: chargeItemizationAvailable
            ? chargeItems.length
              ? chargeItems.map((item) => [item.label, money(item.amount)])
              : [["No additional charges", money(0)]]
            : [["Itemization", additionalCharges]]
        },
        {
          title: "Payment transactions",
          table: {
            headers: ["Date", "Reference", "Method", "Amount", "Status"],
            rows: transactionRows.length ? transactionRows : [["No payment yet", "—", "—", "—", "—"]]
          }
        }
      ],
      footer: "Thank you for staying with LUNARA."
    });
  } catch (error) {
    console.error("Unable to print guest receipt:", error);
    toast(`Unable to print the receipt: ${error.message}`);
  } finally {
    button.disabled = false;
  }
}

function showReceipt(invoiceId) {
  const inv = state.invoices.find((i) => String(i.id) === String(invoiceId));
  if (!inv) return;
  const res = resById(inv.reservation_id);
  const ps = payState(inv);
  const payments = state.payments.filter((p) => p.invoice_id === inv.id && PAID_PAYMENT_STATUSES.includes(String(p.status || "").toLowerCase()));
  openModal(`<div class="receipt">
    <div class="receipt-brand">
      <span class="receipt-mark" aria-hidden="true">L</span>
      <span>LUNARA<small>HOTEL &amp; RESORT</small></span>
    </div>
    <div class="receipt-heading">
      <p>Official guest document</p>
      <h2>${ps === "paid" ? "Payment receipt" : "Invoice"} <span>${esc(inv.invoice_number || `#${inv.id}`)}</span></h2>
    </div>
    <div class="receipt-guest">
      <p><span>Guest</span><b>${esc(state.guest?.full_name || state.email)}</b></p>
      ${res ? `<p><span>Stay</span><b>${esc(roomLabel(res))}</b><small>${fmtDate(res.check_in)} → ${fmtDate(res.check_out)} (${nightsBetween(res.check_in, res.check_out)} nights)</small></p>` : ""}
    </div>
    <dl class="receipt-summary">
      <dt>Subtotal</dt><dd>${money(inv.subtotal ?? inv.total)}</dd>
      ${Number(inv.tax_amount) ? `<dt>Tax</dt><dd>${money(inv.tax_amount)}</dd>` : ""}
      <dt class="receipt-total">Total</dt><dd class="receipt-total">${money(inv.total)}</dd>
      <dt>Paid</dt><dd>${money(paidOn(inv))}</dd>
      <dt>Status</dt><dd><span class="receipt-status ${ps}">${labelOf(ps)}</span></dd>
    </dl>
    ${payments.length ? `<div class="receipt-payments"><p>Payments</p>${payments.map((p) => `<div><span>${esc(p.method || "n/a")}${p.paid_at ? ` · ${fmtDate(p.paid_at.slice(0, 10))}` : ""}</span><b>${money(p.amount)}</b></div>`).join("")}</div>` : ""}
    <p class="receipt-footer">Thank you for staying with LUNARA.</p>
  </div>
  <button class="btn primary no-print" id="printBtn">Download / Print</button>`);
  $("#printBtn").onclick = (event) => {
    printGuestReceipt(invoiceId, event.currentTarget);
  };
}

/* ---------- wiring ---------- */
// Connect dashboard buttons and form submissions to their actions.
function wire() {
  document.addEventListener("click", (e) => {
    const t = e.target.closest("button");
    if (!t) return;
    const d = t.dataset;
    if (d.view) show(d.view);
    else if (d.details) showDetails(d.details);
    else if (d.cancel) cancelReservation(d.cancel);
    else if (d.change) changeForm(d.change);
    else if (d.receipt) showReceipt(d.receipt);
    else if (t.classList.contains("tab")) {
      state.filter = d.filter;
      $$(".tab").forEach((x) => x.classList.toggle("active", x === t));
      renderBookings();
    }
  });
  $("#menuToggle").onclick = () => $("#sidebar").classList.toggle("open");
  $("#modalClose").onclick = closeModal;
  $("#modal").onclick = (e) => { if (e.target.id === "modal") closeModal(); };

  RoleGuard.bindLogoutButton($("#logoutBtn"), "../public/home.html");

  if ($("#cancelModal")) {
    $("#cancelKeep").onclick = () => { $("#cancelModal").hidden = true; pendingCancelId = null; };
    $("#cancelModal").addEventListener("click", (e) => {
      if (e.target.id === "cancelModal") { e.target.hidden = true; pendingCancelId = null; }
    });
    $("#cancelConfirm").onclick = confirmCancel;
  }

  $("#profileForm").onsubmit = async (e) => {
    e.preventDefault();
    const row = {
      full_name: $("#pName").value.trim(),
      phone: $("#pPhone").value.trim() || null,
      address: $("#pAddress").value.trim() || null
    };
    let res;
    if (state.guest) {
      res = await sb.from("guests").update(row).eq("id", state.guest.id).select().single();
    } else {
      res = await sb.from("guests").insert({ ...row, user_id: state.uid, email: state.email }).select().single();
    }
    if (res.error) { console.error(res.error); return toast(`Couldn't save: ${res.error.message}`); }
    state.guest = res.data;
    await sb.from("profiles").update({ full_name: row.full_name, phone: row.phone }).eq("id", state.uid); // best effort
    renderAll();
    toast("Profile updated");
  };

  $("#deleteAccountBtn").onclick = () => {
    openModal(`
      <h2>Delete your account?</h2>
      <p class="muted">This action is permanent and cannot be undone.</p>
      <div class="delete-modal-actions">
        <button class="btn" type="button" data-account-delete-cancel>Cancel</button>
        <button class="btn danger" type="button" data-account-delete-confirm>Delete account</button>
      </div>
    `);
  };

  document.addEventListener("click", async (e) => {
    if (e.target.closest("[data-account-delete-cancel]")) {
      closeModal();
      return;
    }
    if (!e.target.closest("[data-account-delete-confirm]")) return;

    const confirmButton = e.target.closest("[data-account-delete-confirm]");
    confirmButton.disabled = true;
    confirmButton.textContent = "Deleting…";
    try {
      const { data, error } = await sb.functions.invoke("guest-delete-account");
      if (error || data?.error) throw new Error(data?.error || error?.message || "Unable to delete the account.");
      closeModal();
      await sb.auth.signOut();
      sessionStorage.setItem("hotel_auth_notice", "Your account was deleted successfully.");
      sessionStorage.setItem("hotel_auth_notice_type", "success");
      window.location.replace("../auth/index.html");
    } catch (error) {
      console.error(error);
      confirmButton.disabled = false;
      confirmButton.textContent = "Delete account";
      toast(error.message || "Unable to delete the account.");
    }
  });

    $("#reviewForm").onsubmit = async (e) => {
    e.preventDefault();
    const submitBtn = $("#reviewForm button[type='submit']");
    if (submitBtn.disabled) return;
    const reservationId = $("#reviewReservation").value;
    if (!reservationId || !state.guest) return;
    submitBtn.disabled = true;
    const { data, error } = await sb.from("feedback")
      .insert({ guest_id: state.guest.id, reservation_id: reservationId, rating: Number($("#reviewRating").value), comments: $("#reviewText").value.trim() || null })
      .select().single();
    submitBtn.disabled = false;
    if (error) {
      console.error(error);
      return toast(error.code === "23505" ? "You already reviewed this stay." : `Couldn't submit: ${error.message}`);
    }
    state.feedback.unshift(data);
    $("#reviewText").value = "";
    renderReviews();
    toast("Thanks for your feedback!");
  };

  $("#complaintForm").onsubmit = async (e) => {
    e.preventDefault();
    const submitButton = $("#complaintForm button[type='submit']");
    if (submitButton.disabled || !state.guest) return;
    const reservation = resById($("#complaintStay").value);
    submitButton.disabled = true;
    const { data, error } = await sb.from("guest_complaints").insert({
      guest_profile_id: state.uid,
      guest_id: String(state.guest.id),
      reservation_id: reservation ? String(reservation.id) : null,
      room_id: reservation?.room_id == null ? null : String(reservation.room_id),
      guest_name: state.guest.full_name || state.profile.full_name || state.email,
      room_number: reservation?.rooms?.room_number == null ? null : String(reservation.rooms.room_number),
      category: $("#complaintCategory").value,
      description: $("#complaintText").value.trim()
    }).select().single();
    submitButton.disabled = false;
    if (error) {
      console.error(error);
      return toast(`Couldn't submit complaint: ${error.message}`);
    }
    state.complaints.unshift(data);
    $("#complaintText").value = "";
    $("#complaintCategory").value = "";
    renderComplaints();
    toast("Your complaint was submitted.");
  };

  $("#complaintList").addEventListener("click", async (event) => {
    const button = event.target.closest("[data-reopen-complaint]");
    if (!button) return;
    const reason = await askComplaintReopenReason();
    if (reason === null) return;
    button.disabled = true;
    const { data, error } = await sb.rpc("reopen_guest_complaint", {
      p_complaint_id: button.dataset.reopenComplaint,
      p_reason: reason
    });
    if (error || !data) {
      button.disabled = false;
      return toast(error?.message || "That complaint could not be reopened.");
    }
    const complaint = state.complaints.find((item) => item.id === button.dataset.reopenComplaint);
    if (complaint) {
      complaint.status = "submitted";
      complaint.reopen_reason = reason;
    }
    renderComplaints();
    toast("Your complaint was reopened.");
  });

  $("#serviceRequestForm").onsubmit = async (event) => {
    event.preventDefault();
    const button = $("#serviceRequestForm button[type='submit']");
    if (button.disabled) return;
    button.disabled = true;
    const { error } = await sb.rpc("submit_guest_service_request", {
      p_reservation_id: $("#serviceReservation").value,
      p_request_type: $("#serviceRequestType").value,
      p_description: $("#serviceRequestText").value.trim() || null
    });
    button.disabled = false;
    if (error) return toast(`Couldn't send request: ${error.message}`);
    $("#serviceRequestText").value = "";
    await loadServiceRequests(true);
    renderServiceRequests();
    toast("Service request sent to the front desk.");
  };

  $("#serviceRequestList").addEventListener("click", async (event) => {
    const button = event.target.closest("[data-confirm-service]");
    if (!button) return;
    button.disabled = true;
    const { data, error } = await sb.rpc("confirm_guest_service_request", { p_request_id: button.dataset.confirmService });
    if (error || !data) {
      button.disabled = false;
      return toast(error?.message || "That request could not be confirmed.");
    }
    await loadServiceRequests();
    renderServiceRequests();
    toast("Request marked confirmed.");
  });
}

// Initialize guest access, dashboard data, live updates, and periodic refreshes.
(async function init() {
  const allowed = await RoleGuard.require("guest");
  if (!allowed) return;
  wire();
  try {
    await load();
  } catch (err) {
    console.error(err);
    state.warnings.push(err.message || "Unexpected error");
  }
  state.notifiedComplaintAlertIds = new Set(state.complaintAlerts.map((alert) => alert.id));
  renderAll();
  sb.channel(`guest-reservations-${state.uid}`)
    .on("postgres_changes", {
      event: "*",
      schema: "public",
      table: "reservations",
      filter: `guest_id=eq.${state.guest.id}`
    }, () => {
      void load().then(() => renderAll());
    })
    .subscribe();

  sb.channel(`guest-complaint-alerts-${state.uid}`)
    .on("postgres_changes", {
      event: "INSERT",
      schema: "public",
      table: "guest_complaint_alerts",
      filter: `guest_profile_id=eq.${state.uid}`
    }, (payload) => {
      const alert = payload.new;
      if (!alert?.id || state.notifiedComplaintAlertIds.has(alert.id)) return;
      state.notifiedComplaintAlertIds.add(alert.id);
      toast(alert.message);
      void refreshComplaintUpdates();
    })
    .subscribe((status, error) => {
      if (status === "CHANNEL_ERROR" || status === "TIMED_OUT") {
        console.error("Unable to subscribe to guest complaint updates:", error);
      }
    });
  window.setInterval(async () => {
    await refreshComplaintUpdates();
    await loadServiceRequests();
    renderServiceRequests();
  }, 30000);
})();