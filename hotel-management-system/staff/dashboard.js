// Provides staff portal dashboard behavior and data handling.
// Renders the manager overview view or data.
async function renderManagerOverview() {
  const { content, panel } = setContentTitle("At a glance", "Today's snapshot of the hotel.");
  const today = todayLocal();
  const safe = async (task) => {
    try { return await task(); } catch (error) { notify(error.message, "error"); return null; }
  };

  const totalRooms = await safe(() => countRecords("rooms"));
  const inHouse = await safe(() => countRecords("reservations", (q) => q.eq("status", "checked_in")));
  const arrivals = await safe(() => countRecords("reservations", (q) => q.eq("check_in", today).not("status", "in", "(cancelled,no_show)")));
  const departures = await safe(() => countRecords("reservations", (q) => q.eq("check_out", today).in("status", ["checked_in", "checked_out"])));
  const revenue = await safe(async () => {
    const rows = await loadAllRows("payments", "amount",
      (q) => q.eq("status", "completed").gte("paid_at", localDayStart(today)).lt("paid_at", nextLocalDayStart(today)), "paid_at");
    return rows.reduce((sum, row) => sum + Number(row.amount || 0), 0);
  });
  const unpaid = await safe(async () => {
    const invoices = await loadAllRows("invoices", "id,total", (q) => q.neq("status", "void"), "issued_at");
    const payments = await loadAllRows("payments", "invoice_id,amount", (q) => q.eq("status", "completed"), "paid_at");
    const paid = new Map();
    payments.forEach((p) => paid.set(p.invoice_id, (paid.get(p.invoice_id) || 0) + Number(p.amount || 0)));
    let balance = 0;
    let count = 0;
    invoices.forEach((inv) => {
      const owed = Math.max(Number(inv.total || 0) - (paid.get(inv.id) || 0), 0);
      if (owed > 0) { balance += owed; count += 1; }
    });
    return { balance, count };
  });
  const stays = await safe(() => loadAllRows(
    "reservations",
    "id,check_out,adults,children,guests(full_name),rooms(room_number,room_types(name))",
    (q) => q.eq("status", "checked_in"),
    "check_in"
  )) || [];
  const guestsInHouse = stays.reduce((sum, s) => sum + Number(s.adults || 0) + Number(s.children || 0), 0);
  const byType = new Map();
  stays.forEach((s) => {
    const name = s.rooms?.room_types?.name || "Room";
    byType.set(name, (byType.get(name) || 0) + 1);
  });
  const typeSummary = [...byType].map(([name, n]) => `${name} ${n}`).join(" · ");

  const stats = document.createElement("div");
  stats.className = "stat-grid";
  const occupancy = totalRooms ? `${Math.round((inHouse / totalRooms) * 100)}% occupancy` : "";
  addOverviewStat(stats, "Rooms occupied", inHouse === null ? "—" : `${inHouse} of ${totalRooms ?? "—"}`, [occupancy, typeSummary].filter(Boolean).join(" · "));
  addOverviewStat(stats, "Checked-in guests", stays.length ? guestsInHouse : 0, `${stays.length} reservation(s) checked in`);
  addOverviewStat(stats, "Arrivals today", arrivals ?? "—", "Bookings with check-in today");
  addOverviewStat(stats, "Departures today", departures ?? "—", "Guests checking out today");
  addOverviewStat(stats, "Revenue today", revenue === null ? "—" : currency(revenue), "Payments received today");
  addOverviewStat(stats, "Unpaid balance", unpaid === null ? "—" : currency(unpaid.balance), "Open invoices, all dates");
  addOverviewStat(stats, "Unpaid invoices", unpaid === null ? "—" : unpaid.count, "Invoices with a balance");
  panel.appendChild(stats);
  content.appendChild(panel);
  const occupiedPanel = addPanel(content, "Rooms occupied right now");
  makeTable(occupiedPanel, ["Room", "Type", "Guest", "Guests", "Check-out"],
    [...stays].sort((a, b) => String(a.rooms?.room_number).localeCompare(String(b.rooms?.room_number), undefined, { numeric: true })),
    (s, row) => {
      cell(row, s.rooms?.room_number);
      cell(row, s.rooms?.room_types?.name);
      cell(row, s.guests?.full_name || "Guest");
      cell(row, Number(s.adults || 0) + Number(s.children || 0));
      cell(row, formatDate(s.check_out));
    });
}



// Renders the accountant overview view or data.
async function renderAccountantOverview() {
  const { content, panel } = setContentTitle("At a glance");
  const today = todayLocal();
  const monthStart = `${today.slice(0, 7)}-01`;
  const [year, month] = monthStart.split("-").map(Number);
  const nextMonthStart = new Date(Date.UTC(year, month, 1));
  const nextMonthBoundary = `${nextMonthStart.getUTCFullYear()}-${String(nextMonthStart.getUTCMonth() + 1).padStart(2, "0")}-01`;
  const safe = async (task) => {
    try { return await task(); } catch (error) { notify(error.message, "error"); return null; }
  };
  const collected = (from, to) => safe(async () => {
    const rows = await loadAllRows("payments", "amount",
      (q) => q.eq("status", "completed").gte("paid_at", from).lt("paid_at", to), "paid_at");
    return rows.reduce((sum, row) => sum + Number(row.amount || 0), 0);
  });
  const paidToday = await collected(localDayStart(today), nextLocalDayStart(today));
  const paidMonth = await collected(localDayStart(monthStart), manilaMidnightIso(nextMonthBoundary));
  const owed = await safe(async () => {
    const invoices = await loadAllRows("invoices", "id,total", (q) => q.neq("status", "void"), "issued_at");
    const payments = await loadAllRows("payments", "invoice_id,amount", (q) => q.eq("status", "completed"), "paid_at");
    const paid = new Map();
    payments.forEach((p) => paid.set(p.invoice_id, (paid.get(p.invoice_id) || 0) + Number(p.amount || 0)));
    const open = invoices.filter((inv) => Number(inv.total || 0) - (paid.get(inv.id) || 0) > 0);
    return {
      balance: open.reduce((sum, inv) => sum + Number(inv.total || 0) - (paid.get(inv.id) || 0), 0),
      count: open.length
    };
  });
  const unbilled = await safe(async () => {
    const rows = await loadAllRows("service_usage", "quantity,unit_price,invoice_id", (q) => q.is("invoice_id", null), "used_at");
    return rows.reduce((sum, row) => sum + Number(row.quantity || 0) * Number(row.unit_price || 0), 0);
  });

  const stats = document.createElement("div");
  stats.className = "stat-grid";
  addOverviewStat(stats, "Collected today", paidToday === null ? "—" : currency(paidToday), "Payments received today");
  addOverviewStat(stats, "Collected this month", paidMonth === null ? "—" : currency(paidMonth), "Payments received since the 1st");
  addOverviewStat(stats, "Unpaid balance", owed === null ? "—" : currency(owed.balance), "Open invoices, all dates");
  addOverviewStat(stats, "Unpaid invoices", owed === null ? "—" : owed.count, "Invoices with a balance");
  addOverviewStat(stats, "Extras not yet invoiced", unbilled === null ? "—" : currency(unbilled), "Services posted but not billed");
  panel.appendChild(stats);
  content.appendChild(panel);
}

// Renders the overview view or data.
async function renderOverview() {
  if (activeRole === "admin") {
    try {
      return await renderAdminConsoleOverview();
    } catch (error) {
      notify(`Unable to load admin dashboard: ${error.message}`, "error");
      setContentTitle("Admin dashboard unavailable", error.message);
      return;
    }
  }

  if (activeRole === "reservation_officer" && window.ReservationDesk) {
    return await ReservationDesk.overview();
  }

  if (activeRole === "manager") return await renderManagerOverview();
  if (activeRole === "accountant") return await renderAccountantOverview();
  
  const { content, panel } = setContentTitle("At a glance", "A live snapshot of the records available to your account.");
  const stats = document.createElement("div");
  stats.className = "stat-grid";
  const metrics = [["Rooms", "rooms"], ["Reservations", "reservations"]];
  if (["admin", "manager", "accountant"].includes(activeRole)) metrics.push(["Invoices", "invoices"]);
  for (const [label, tableName] of metrics) {
    const { count, error } = await sb.from(tableName).select("*", { count: "exact", head: true });
    if (error) {
      notify(`Unable to load ${label.toLowerCase()} summary: ${error.message}`, "error");
      continue;
    }
    const card = document.createElement("div");
    card.className = "stat-card";
    const title = document.createElement("span");
    title.textContent = label;
    const value = document.createElement("strong");
    value.textContent = String(count ?? 0);
    card.append(title, value);
    stats.appendChild(card);
  }
  panel.appendChild(stats);
  const note = document.createElement("p");
  note.className = "muted-note";
  panel.appendChild(note);
  content.appendChild(panel);
}

// Handles count records behavior for this page.
async function countRecords(table, applyFilters = (query) => query, selection = "*") {
  const query = applyFilters(sb.from(table).select(selection, { count: "exact", head: true }));
  const { count, error } = await query;
  if (error) throw new Error(`Unable to count ${table.replaceAll("_", " ")}: ${error.message}`);
  return count ?? 0;
}

// Loads all rows data and updates the page.
async function loadAllRows(table, selection, applyFilters, orderColumn) {
  const pageSize = 500;
  const rows = [];
  for (let offset = 0; ; offset += pageSize) {
    const query = applyFilters(sb.from(table).select(selection))
      .order(orderColumn, { ascending: true })
      .range(offset, offset + pageSize - 1);
    const { data, error } = await query;
    if (error) throw new Error(`Unable to load ${table.replaceAll("_", " ")}: ${error.message}`);
    rows.push(...(data || []));
    if (!data || data.length < pageSize) return rows;
  }
}

// Handles local day start behavior for this page.
function localDayStart(date) {
  return manilaMidnightIso(date);
}

// Handles next local day start behavior for this page.
function nextLocalDayStart(date) {
  return manilaMidnightIso(calendarDateOffset(date, 1));
}

// Renders the module view or data.
async function renderModule(name) {
  updateSubnav(name);
  document.getElementById("sectionEyebrow").textContent = "PROPERTY MANAGEMENT";
  try {
    const menu = ROLE_MENUS[activeRole] || [];
    if (name !== "Dashboard" && name !== "Logout" && !menu.includes(name)) {
      const { content } = setContentTitle("Access unavailable", "Your assigned role does not have access to this module.");
      addPanel(content, "Permission required", "If you need this module, ask an administrator to review your role.");
      return;
    }
    if (name === "Dashboard") return await renderOverview();
    if (name === "Maintenance Requests") {
      window.location.href = "../maintenance/maintenance.html";
      return;
    }

    if (activeRole === "reservation_officer" && window.ReservationDesk && ReservationDesk.handles(name)) {
      const { content } = setContentTitle(name, "");
      return await ReservationDesk.render(name, content);
    }

    const { content } = setContentTitle(name, "");
    if (name === "Guest Registration") return await renderGuestRegistration(content);
    if (name === "Room Management") return await renderRooms(content);
    if (name === "Room Types") return await renderRooms(content, "Room Types");
    if (name === "Reservations") return await renderReservations(content, "all");
    if (name === "Check-in") return await renderReservations(content, "checkin");
    if (name === "Check-out") return await renderReservations(content, "checkout");
    if (name === "Cancellation") return await renderReservations(content, "cancel");
    if (name === "Cancellation Records" && window.ReservationDeskRecords) return await ReservationDeskRecords.renderCancellations(content);
        if (name === "Online Reservation") return activeRole === "manager" ? await renderOnlineReservations(content) : await renderAvailability(content, activeRole !== "guest"); 
    if (name === "Facilities & Amenities") return await renderFacilities(content);
    if (name === "Billing") return await renderBilling(content);
    if (name === "Payment") return await renderBilling(content, true);
    if (name === "Customer Feedback") return await renderFeedback(content);
    if (name === "Reports") return await renderReports(content);
    if (name === "Audit Logs") return await renderAuditLogs(content);
  } catch (error) {
    notify(`Unable to load ${name.toLowerCase()}: ${error.message}`, "error");
  }
}

// Handles sign out behavior for this page.
async function signOut() {
  // Ask first, using the same box as the other roles
  if (typeof RoleGuard !== "undefined" && RoleGuard.signOutWithConfirmation) {
    try {
      await RoleGuard.signOutWithConfirmation("../public/home.html");
    } catch (error) {
      notify(`Unable to sign out: ${error.message}`, "error");
    }
    return;
  }
  notify("Logout confirmation is unavailable.", "error");
}

// Initializes dashboard for the workspace.
async function initDashboard() {
  const { data, error } = await sb.auth.getSession();
  if (error) {
    notify(`Unable to check your sign-in: ${error.message}`, "error");
    return;
  }
  if (!data.session) {
    window.location.href = "../auth/index.html";
    return;
  }
  currentUser = data.session.user;
  let { data: profile, error: profileError } = await sb
    .from("profiles")
    .select("full_name,email,active,roles(name)")
    .eq("id", currentUser.id)
    .single();
  let legacyProfileSchema = false;
  if (isMissingProfileActiveColumn(profileError)) {
    legacyProfileSchema = true;
    const result = await sb
      .from("profiles")
      .select("full_name,email,roles(name)")
      .eq("id", currentUser.id)
      .single();
    profile = result.data;
    profileError = result.error;
  }
  if (profileError || !profile || profile.active === false || !profile.roles) {
    notify(`Unable to load your active user profile${profileError ? `: ${profileError.message}` : "."}`, "error");
    await sb.auth.signOut();
    window.location.href = "../auth/index.html";
    return;
  }
  activeRole = profile.roles.name;
  const initialModule = new URLSearchParams(window.location.search).get("module");
  if (["housekeeping", "maintenance"].includes(activeRole) && initialModule !== "Reports") {
    window.location.replace(activeRole === "housekeeping"
      ? "../housekeeping/housekeeping.html"
      : "../maintenance/maintenance.html");
    return;
  }
  await applyRoleModuleOverrides(activeRole);
  document.getElementById("userName").textContent = profile.full_name || profile.email;
  document.getElementById("roleBadge").textContent = ROLE_TITLES[activeRole] || humanize(activeRole);
  addNavigation(activeRole);
  if (initialModule) await renderModule(initialModule);
  else await renderOverview();
  if (legacyProfileSchema) {
    notify("Signed in, but this database uses an older schema. Ask an administrator to review the database upgrade before using hotel operations.", "error");
  }
  try {
    const auditWarning = sessionStorage.getItem("hotel_audit_warning");
    if (auditWarning) {
      sessionStorage.removeItem("hotel_audit_warning");
      notify(auditWarning, "error");
    }
  } catch (error) {
    console.error("Unable to read the authentication logging warning:", error);
  }
  document.getElementById("logoutBtn")?.addEventListener("click", signOut);
}

if (document.readyState === "complete") initDashboard();
else window.addEventListener("load", initDashboard);