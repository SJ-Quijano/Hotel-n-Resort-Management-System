// Employee roles offered by the account management page.
const EMPLOYEE_ROLES = [
  ["receptionist", "Receptionist"],
  ["reservation_officer", "Reservation Officer"],
  ["housekeeping", "Housekeeping"],
  ["maintenance", "Maintenance"],
  ["manager", "Manager"],
  ["accountant", "Accountant"],
  ["admin", "Administrator"]
];

let administratorId;
let allUsers = [];

// Styled replacement for prompt()/confirm(). Resolves null on cancel, otherwise the typed text ("" if no input).
function askDialog({ title, message = "", confirmText = "OK", input = null, danger = false }) {
  return new Promise((resolve) => {
    const overlay = document.createElement("div");
    overlay.className = "admin-dialog-overlay";
    const card = document.createElement("div");
    card.className = "admin-dialog-card";
    const heading = document.createElement("h3");
    heading.textContent = title;
    card.appendChild(heading);
    if (message) {
      const text = document.createElement("p");
      text.textContent = message;
      text.className = "admin-dialog-message";
      card.appendChild(text);
    }
    let field = null;
    if (input) {
      const label = document.createElement("label");
      label.textContent = input.label || "";
      label.className = "admin-dialog-label";
      field = document.createElement("input");
      field.type = "text";
      field.value = input.value || "";
      field.placeholder = input.placeholder || "";
      field.autocomplete = "off";
      field.className = "admin-dialog-field";
      card.append(label, field);
    }
    const row = document.createElement("div");
    row.className = "admin-dialog-actions";
    const finish = (value) => { overlay.remove(); resolve(value); };
    const cancel = document.createElement("button");
    cancel.type = "button";
    cancel.textContent = "Cancel";
    cancel.className = "admin-dialog-button admin-dialog-button-secondary";
    cancel.addEventListener("click", () => finish(null));
    const ok = document.createElement("button");
    ok.type = "button";
    ok.textContent = confirmText;
    ok.className = `admin-dialog-button ${danger ? "admin-dialog-button-danger" : "admin-dialog-button-primary"}`;
    ok.addEventListener("click", () => finish(field ? field.value : ""));
    row.append(cancel, ok);
    card.appendChild(row);
    overlay.appendChild(card);
    overlay.addEventListener("click", (event) => { if (event.target === overlay) finish(null); });
    overlay.addEventListener("keydown", (event) => {
      if (event.key === "Escape") finish(null);
      if (event.key === "Enter") ok.click();
    });
    document.body.appendChild(overlay);
    (field || ok).focus();
  });
}

// Show status text in an admin message box.
function showAdminMessage(text, type, boxId = "msg") {
  const box = document.getElementById(boxId);
  box.textContent = text;
  box.className = `msg ${type}`;
}

// Add a table cell with a readable fallback.
function appendCell(row, value) {
  const td = document.createElement("td");
  td.textContent = value || "—";
  row.appendChild(td);
  return td;
}

// Choose the employee's account or personal email for display.
function employeeEmail(user) {
  const personalEmail = String(user.personal_email || "").trim();
  if (personalEmail) return personalEmail;
  const accountEmail = String(user.email || "").trim();
  return accountEmail.toLowerCase().endsWith("@staff.lunarahotels.com")
    ? ""
    : accountEmail;
}

// Build the admin page navigation and menu controls.
function initAdminNavigation() {
  const nav = document.getElementById("nav");
  [
    "Overview", "User Management", "Room Categories", "System Settings",
    "Activity Logs", "Login & Security", "Database & Backup", "Reports"
  ].forEach((name) => {
    const item = document.createElement("button");
    item.type = "button";
    item.textContent = name;
    item.dataset.name = name;
    if (name === "User Management") {
      item.classList.add("active");
    } else {
      item.addEventListener("click", () => {
        window.location.href = "admin.html" +
          (name === "Overview" ? "" : `#${encodeURIComponent(name)}`);
      });
    }
    nav.appendChild(item);
  });
  document.getElementById("menuBtn").addEventListener("click", () => {
    document.getElementById("sideBar").classList.toggle("open");
  });
}

// Display a one-column message in a table.
function messageRow(body, text, columns = 5) {
  const row = document.createElement("tr");
  const cell = document.createElement("td");
  cell.colSpan = columns;
  cell.textContent = text;
  row.appendChild(cell);
  body.appendChild(row);
}

// Describe whether a reset link is valid and when it expires.
function resetLinkValidity(expiresAt) {
  const remainingMs = Number(expiresAt) - Date.now();
  if (!Number.isFinite(remainingMs) || remainingMs <= 0) return "Expired";
  return `Expires in ${Math.ceil(remainingMs / 60000)} min`;
}

// Refresh expiry labels for all password reset links.
function refreshResetLinkValidity() {
  document.querySelectorAll("[data-reset-link-expiry]").forEach((cell) => {
    cell.textContent = resetLinkValidity(cell.dataset.resetLinkExpiry);
  });
}

// Extract an edge-function error message for the admin page.
async function functionFailure(functionError, result, fallback) {
  let message = result?.error || functionError?.message || fallback;
  if (functionError?.context && typeof functionError.context.json === "function") {
    try {
      const response = await functionError.context.json();
      message = response.error || message;
    } catch {
      message = functionError.message || message;
    }
  }
  return message;
}

// Draw summary cards for employee account counts.
function drawSummary() {
  const box = document.getElementById("summary");
  box.replaceChildren();
  const active = allUsers.filter((u) => u.active).length;
  const pending = allUsers.filter((u) => u.invitation_status === "pending").length;
  const admins = allUsers.filter((u) => u.active && u.roles?.name === "admin").length;
  [
    ["Employees", allUsers.length],
    ["Active", active],
    ["Pending", pending],
    ["Deactivated", allUsers.length - active - pending],
    ["Administrators", admins]
  ].forEach(([label, value]) => {
    const card = document.createElement("div");
    card.className = "stat-card";
    const title = document.createElement("span");
    title.textContent = label;
    const metric = document.createElement("strong");
    metric.textContent = String(value);
    card.append(title, metric);
    box.appendChild(card);
  });
}

/* --------------------------------------------------------------- directory */
// Render the filtered employee directory and account actions.
function drawUsers() {
  const body = document.getElementById("userRows");
  body.replaceChildren();
  const term = document.getElementById("userSearch").value.trim().toLowerCase();
  const roleFilter = document.getElementById("roleFilter").value;
  const statusFilter = document.getElementById("statusFilter").value;

  const users = allUsers.filter((u) =>
    (roleFilter === "all" || u.roles?.name === roleFilter)
    && (statusFilter === "all" || (statusFilter === "active"
      ? u.active
      : statusFilter === "pending" ? u.invitation_status === "pending" : !u.active && u.invitation_status !== "pending"))
    && (!term || [u.full_name, employeeEmail(u)].some((v) => String(v || "").toLowerCase().includes(term)))
  );
  if (!users.length) {
    messageRow(body, allUsers.length ? "No employees match your filters." : "No employee accounts have been created.");
    return;
  }

  users.forEach((user) => {
    const row = document.createElement("tr");
    appendCell(row, user.full_name);
    appendCell(row, employeeEmail(user));

    const roleCell = document.createElement("td");
    const select = document.createElement("select");
    EMPLOYEE_ROLES.forEach(([value, label]) => select.appendChild(new Option(label, value, false, value === user.roles?.name)));
    if (user.id === administratorId || !user.active) select.disabled = true;
    select.addEventListener("change", async () => {
      select.disabled = true;
      const { error } = await sb.rpc("admin_set_employee_role", { p_user_id: user.id, p_role: select.value });
      if (error) {
        showAdminMessage(`Unable to update the employee role: ${error.message}`, "error");
      } else {
        showAdminMessage("Employee role updated.", "success");
      }
      await loadUsers();
    });
    roleCell.appendChild(select);
    row.appendChild(roleCell);

    const status = user.invitation_status === "pending" ? "Pending"
      : user.active ? "Active" : "Deactivated";
    appendCell(row, `${status}${user.must_change_password ? " · must set new password" : ""}`);

    const actionCell = document.createElement("td");
    const statusButton = document.createElement("button");
    statusButton.className = "button button-outline button-small";
    statusButton.type = "button";
    statusButton.textContent = user.invitation_status === "pending" ? "Pending" : user.active ? "Deactivate" : "Reactivate";
    statusButton.disabled = user.id === administratorId || user.invitation_status === "pending";
    statusButton.addEventListener("click", async () => {
      if (user.active && (await askDialog({
        title: "Deactivate account?",
        message: `${user.full_name || "This employee"} will lose access on their next request.`,
        confirmText: "Deactivate",
        danger: true
      })) === null) return;
      statusButton.disabled = true;
      const nextState = !user.active;
      const { error } = await sb.rpc("admin_set_employee_active", { p_user_id: user.id, p_active: nextState });
      if (error) {
        showAdminMessage(`Unable to update account status: ${error.message}`, "error");
        statusButton.disabled = false;
        return;
      }
      showAdminMessage(nextState ? "Employee account reactivated." : "Employee account deactivated.", "success");
      await loadUsers();
    });

    const resendButton = document.createElement("button");
    resendButton.className = "button button-outline button-small";
    resendButton.type = "button";
    resendButton.textContent = "Resend invite";
    resendButton.hidden = user.invitation_status !== "pending";
    resendButton.addEventListener("click", async () => {
      resendButton.disabled = true;
      const { data: result, error: functionError } = await sb.functions.invoke("employee-invitations", {
        body: { action: "resend", user_id: user.id }
      });
      if (functionError || result?.error) {
        showAdminMessage(await functionFailure(functionError, result, "The invitation could not be resent."), "error");
        await loadUsers();
        resendButton.disabled = false;
        return;
      }
      showAdminMessage(`A new setup link was sent to ${user.personal_email}. It expires in 10 minutes.`, "success");
      await loadUsers();
    });

    const editButton = document.createElement("button");
    editButton.className = "button button-outline button-small";
    editButton.type = "button";
    editButton.textContent = "Edit";
    editButton.addEventListener("click", async () => {
      const entered = await askDialog({
        title: "Edit employee",
        input: { label: "Employee full name", value: user.full_name || "" },
        confirmText: "Save"
      });
      if (entered === null) return;
      const newName = entered.trim();
      if (!newName || newName === (user.full_name || "")) return;
      editButton.disabled = true;
      const { error } = await sb.rpc("admin_set_employee_name", { p_user_id: user.id, p_full_name: newName });
      if (error) {
        showAdminMessage(`Unable to update the employee: ${error.message}`, "error");
        editButton.disabled = false;
        return;
      }
      showAdminMessage("Employee details updated.", "success");
      await loadUsers();
    });

    actionCell.append(editButton, statusButton, resendButton);
    row.appendChild(actionCell);
    body.appendChild(row);
  });
}

// Load employee accounts and refresh the directory summary.
async function loadUsers() {
  const body = document.getElementById("userRows");
  const { data, error } = await sb
    .from("profiles")
    .select("id,full_name,email,personal_email,active,invitation_status,must_change_password,roles!inner(name)")
    .neq("roles.name", "guest")
    .order("created_at", { ascending: true });
  if (error) {
    body.replaceChildren();
    messageRow(body, `Unable to load employee accounts: ${error.message}`);
    return;
  }
  allUsers = data || [];
  drawSummary();
  drawUsers();
}

/* ------------------------------------------------------------ reset requests */
// Load and render pending password reset requests.
async function loadRequests() {
  const body = document.getElementById("requestRows");
  body.replaceChildren();
  const { data, error } = await sb
    .from("password_reset_requests")
    .select("id,requested_at,reset_sent_at,profile_id,profile:profiles!profile_id(full_name,email,personal_email)")
    .eq("status", "pending")
    .order("requested_at", { ascending: true });
  if (error) {
    messageRow(body, `Unable to load reset requests: ${error.message}. Apply migration 026_employee_password_reset_links.sql if the reset_sent_at column is missing.`, 6);
    return;
  }
  if (!data.length) {
    messageRow(body, "No one is waiting for a password reset.", 6);
    return;
  }
  data.forEach((request) => {
    const person = request.profile || {};
    const name = person.full_name || "this employee";
    const row = document.createElement("tr");
    appendCell(row, person.full_name);
    appendCell(row, employeeEmail(person));
    appendCell(row, formatManilaDateTime(request.requested_at));
    appendCell(row, "Pending");

    const validityCell = document.createElement("td");
    if (request.reset_sent_at) {
      validityCell.dataset.resetLinkExpiry = String(
        Date.parse(request.reset_sent_at) + 10 * 60 * 1000
      );
      validityCell.textContent = resetLinkValidity(validityCell.dataset.resetLinkExpiry);
    } else {
      validityCell.textContent = "Not sent";
    }
    row.appendChild(validityCell);

    const actions = document.createElement("td");
    const resetButton = document.createElement("button");
    resetButton.type = "button";
    resetButton.className = "button button-primary button-small";
    resetButton.textContent = request.reset_sent_at ? "Resend link" : "Reset";
    resetButton.addEventListener("click", async () => {
      const email = employeeEmail(person);
      const alreadySent = Boolean(request.reset_sent_at);
      const confirmed = await askDialog({
        title: alreadySent ? "Send a new reset link?" : "Send password reset link?",
        message: `A secure link will be sent to ${email || "the employee's saved Gmail"}. It expires in 10 minutes. This request will stay open until ${name} successfully changes their password.`,
        confirmText: alreadySent ? "Resend link" : "Send reset link"
      });
      if (confirmed === null) return;

      resetButton.disabled = true;
      const { data: result, error: functionError } = await sb.functions.invoke("employee-invitations", {
        body: { action: "send-password-reset", request_id: request.id }
      });
      if (functionError || result?.error) {
        showAdminMessage(await functionFailure(functionError, result, "The reset link could not be sent."), "error");
        resetButton.disabled = false;
        return;
      }
      request.reset_sent_at = new Date().toISOString();
      resetButton.textContent = "Resend link";
      resetButton.disabled = false;
      const sentTo = result?.sent_to || email || "the employee's saved Gmail";
      showAdminMessage(`A reset link was sent to ${sentTo}. It expires in 10 minutes; the request will remain until the employee changes their password.`, "success");
      await loadRequests();
    });
    const dismissButton = document.createElement("button");
    dismissButton.type = "button";
    dismissButton.className = "button button-outline button-small";
    dismissButton.textContent = "Dismiss";
    dismissButton.addEventListener("click", async () => {
      const confirmed = await askDialog({
        title: "Dismiss password reset request?",
        message: `This will close ${name}'s request and invalidate any reset link that has been sent.`,
        confirmText: "Dismiss request",
        danger: true
      });
      if (confirmed === null) return;

      dismissButton.disabled = true;
      const { data: result, error: functionError } = await sb.functions.invoke("employee-invitations", {
        body: { action: "dismiss-password-reset", request_id: request.id }
      });
      if (functionError || result?.error) {
        showAdminMessage(await functionFailure(functionError, result, "The reset request could not be dismissed."), "error");
        dismissButton.disabled = false;
        return;
      }
      showAdminMessage(`Password reset request for ${name} dismissed.`, "success");
      await loadRequests();
    });

    actions.append(resetButton, dismissButton);
    row.appendChild(actions);
    body.appendChild(row);
  });
  refreshResetLinkValidity();
}

/* --------------------------------------------------------------------- init */
// Verify access and start the employee management page.
async function initAdminUsers() {
  const { data, error } = await sb.auth.getSession();
  if (error || !data.session) {
    if (error) showAdminMessage(`Unable to verify your sign-in: ${error.message}`, "error");
    window.location.href = "../auth/index.html";
    return;
  }
  administratorId = data.session.user.id;

  const { data: profile, error: profileError } = await sb
    .from("profiles")
    .select("active,roles(name)")
    .eq("id", administratorId)
    .single();
  if (profileError || !profile?.active || profile.roles?.name !== "admin") {
    window.location.href = "../staff/dashboard.html";
    return;
  }

  const roleSelect = document.getElementById("role");
  const roleFilter = document.getElementById("roleFilter");
  EMPLOYEE_ROLES.forEach(([value, label]) => {
    roleSelect.appendChild(new Option(label, value));
    roleFilter.appendChild(new Option(label, value));
  });
  ["userSearch", "roleFilter", "statusFilter"].forEach((id) => {
    document.getElementById(id).addEventListener(id === "userSearch" ? "input" : "change", drawUsers);
  });
  document.getElementById("logoutBtn").addEventListener("click", async () => {
    try {
      await RoleGuard.signOutWithConfirmation("../public/home.html");
    } catch (error) {
      showAdminMessage(error.message || String(error), "error");
    }
  });
  await Promise.all([loadUsers(), loadRequests()]);
  window.setInterval(refreshResetLinkValidity, 30 * 1000);

  document.getElementById("empForm").addEventListener("submit", async (event) => {
    event.preventDefault();
    const button = document.getElementById("createBtn");
    const fullName = document.getElementById("fullName").value.trim();
    const email = document.getElementById("employeeEmail").value.trim();
    const role = roleSelect.value;

    button.disabled = true;
    button.textContent = "Creating and sending…";
    const { data: result, error: functionError } = await sb.functions.invoke("employee-invitations", {
      body: { action: "create", full_name: fullName, email, role }
    });
    button.disabled = false;
    button.textContent = "Create account and send invite";
    if (functionError || result?.error) {
      showAdminMessage(await functionFailure(functionError, result, "Employee account could not be created."), "error", "createMsg");
      return;
    }

    showAdminMessage(`Account created successfully. A setup link and employee login code were sent to ${email}. The link expires in 10 minutes.`, "success", "createMsg");
    document.getElementById("empForm").reset();
    await loadUsers();
  });
}

RoleGuard.require("staff", ["admin"]);
initAdminNavigation();
initAdminUsers();