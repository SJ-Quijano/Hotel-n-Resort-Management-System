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

async function countRecords(table, applyFilters = (query) => query, selection = "*") {
  const query = applyFilters(sb.from(table).select(selection, { count: "exact", head: true }));
  const { count, error } = await query;
  if (error) throw new Error(`Unable to count ${table.replaceAll("_", " ")}: ${error.message}`);
  return count ?? 0;
}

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

function localDayStart(date) {
  return new Date(`${date}T00:00:00`).toISOString();
}

function nextLocalDayStart(date) {
  const next = new Date(`${date}T00:00:00`);
  next.setDate(next.getDate() + 1);
  return next.toISOString();
}

async function renderModule(name) {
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
    if (name === "Room Assignment") return await renderRoomAssignment(content);
    if (name === "Room Management") return await renderRooms(content);
    if (name === "Reservations") return await renderReservations(content, "all");
    if (name === "Check-in") return await renderReservations(content, "checkin");
    if (name === "Check-out") return await renderReservations(content, "checkout");
    if (name === "Cancellation") return await renderReservations(content, "cancel");
    if (name === "Online Reservation") return await renderAvailability(content, activeRole !== "guest");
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

async function signOut() {
  const auditError = await recordAuthEvent("logout");
  const { error: signOutError } = await sb.auth.signOut();
  if (signOutError) {
    notify(`Unable to sign out: ${signOutError.message}`, "error");
    return;
  }
  if (auditError) window.alert(`You were signed out, but the activity event could not be recorded: ${auditError.message}`);
  window.location.href = "../public/home.html";
}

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