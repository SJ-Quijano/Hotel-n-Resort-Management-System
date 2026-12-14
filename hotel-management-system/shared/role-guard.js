// Provides shared staff utilities role guard behavior and data handling.
/* role-guard.js
*/
// Provides role guard as a reusable helper.
const RoleGuard = (() => {
  const LOGIN_PAGE = "../auth/index.html";
  const STAFF_HOME = "../staff/dashboard.html";
  const RECEPTIONIST_HOME = "../receptionist/receptionist.html";
  const ADMIN_HOME = "../admin/admin.html";
  const GUEST_HOME = "../guest/guest-dashboard.html";

  async function inactiveAccountNotice() {
    const { data: { session }, error: sessionError } = await sb.auth.getSession();
    if (sessionError || !session) return "Login failed. Please try again.";

    const { data: profile, error } = await sb
      .from("profiles")
      .select("roles!inner(name)")
      .eq("id", session.user.id)
      .maybeSingle();
    if (error || !profile) return "Login failed. Please try again.";

    const role = Array.isArray(profile.roles)
      ? profile.roles[0]?.name
      : profile.roles?.name;
    return role && role !== "guest"
      ? "This account is not active. Please contact the administrator."
      : "Login failed. Please try again.";
  }

  async function getRole() {
    const { data: { session } } = await sb.auth.getSession();
    if (!session) return null;
    const { data, error } = await sb.rpc("current_role");
    if (error) return "guest"; // least privilege if the role can't be read
    if (!data) {
      try {
        sessionStorage.setItem("hotel_auth_notice", await inactiveAccountNotice());
      } catch (storageError) {
        console.error("Unable to store the deactivation notice:", storageError);
      }
      await sb.auth.signOut();
      return null;
    }
    return data;
  }

  // True while an administrator-issued temporary password has not been replaced yet.
  async function mustChangePassword() {
    const { data: { session } } = await sb.auth.getSession();
    if (!session) return false;
    const { data, error } = await sb
      .from("profiles")
      .select("must_change_password")
      .eq("id", session.user.id)
      .single();
    return !error && data?.must_change_password === true;
  }


  /* ---------- two-step verification (email code) ---------- */
  const MFA_KEY = "lunara_mfa_ok";

  function mfaVerifiedFor(userId) {
    try { return sessionStorage.getItem(MFA_KEY) === userId; } catch (error) { return false; }
  }
  function markMfaVerified(userId) {
    try { sessionStorage.setItem(MFA_KEY, userId); } catch (error) { console.error(error); }
  }
  function clearMfa() {
    try { sessionStorage.removeItem(MFA_KEY); } catch (error) { console.error(error); }
  }
  // Any sign-out, from any page, clears the "code already entered" mark.
  if (typeof sb !== "undefined") {
    sb.auth.onAuthStateChange((event) => {
      if (event === "SIGNED_OUT") clearMfa();
    });
  }

  // Calls the email-otp edge function and turns its error into a plain message.
  async function otpCall(body) {
    const { data, error } = await sb.functions.invoke("email-otp", { body });
    if (error) {
      let message = error.message;
      try {
        const detail = await error.context.json();
        if (detail?.error) message = detail.error;
      } catch (parseError) { /* keep the default message */ }
      throw new Error(message);
    }
    return data;
  }

  // True when this account needs no code, or already entered it in this browser tab.
  async function mfaSatisfied() {
    const { data: { session } } = await sb.auth.getSession();
    if (!session) return false;
    if (mfaVerifiedFor(session.user.id)) return true;
    try {
      const status = await otpCall({ action: "status" });
      if (!status.required) {
        markMfaVerified(session.user.id);
        return true;
      }
    } catch (error) {
      console.error("Two-step check failed:", error);
    }
    return false;
  }

  // Each kind of account has its own home page.
  function homeFor(role) {
    if (role === "guest") return GUEST_HOME;
    if (role === "receptionist") return RECEPTIONIST_HOME;
    if (role === "housekeeping") return "../housekeeping/housekeeping.html";
    if (role === "maintenance") return "../maintenance/maintenance.html";
    return role === "admin" ? ADMIN_HOME : STAFF_HOME;
  }

  function onLoginPage() {
    return /(?:^|\/)(?:index\.html)?$/.test(window.location.pathname);
  }

  async function redirectByRole() {
    const role = await getRole();
    window.location.replace(role ? homeFor(role) : LOGIN_PAGE);
  }

  // Browsers can restore a page from their back/forward cache without running scripts,
  // so a dashboard could reappear after logout. Reloading re-runs the check.
  function reloadWhenRestoredFromCache() {
    window.addEventListener("pageshow", (event) => {
      if (event.persisted) window.location.reload();
    });
  }

  // For public pages: logged-in users are sent to their own dashboard.
  async function redirectIfLoggedIn() {
    const check = async () => {
      document.documentElement.style.visibility = "hidden";
      try {
        const role = await getRole();
        if (role) {
          if (role !== "guest" && await mustChangePassword()) {
            // Must choose a new password first: the sign-in page shows that form.
            if (!onLoginPage()) {
              window.location.replace(LOGIN_PAGE);
              return;
            }
          } else if (!(await mfaSatisfied())) {
            // Password was right but the email code is still missing: the sign-in page asks for it.
            if (!onLoginPage()) {
              window.location.replace(LOGIN_PAGE);
              return;
            }
          } else {
            window.location.replace(homeFor(role));
            return;
          }
        }
      } catch (err) {
        console.error("Role check failed:", err);
      }
      document.documentElement.style.visibility = "visible";
    };
    window.addEventListener("pageshow", (event) => {
      if (event.persisted) check();
    });
    await check();
  }

  // kind: "guest" or "staff". allowedRoles (optional) narrows it to specific roles.
  // Anyone who is not allowed on the page is sent to their own home page.
  async function require(kind, allowedRoles) {
    reloadWhenRestoredFromCache();
    document.documentElement.style.visibility = "hidden";
    try {
      const role = await getRole();
      if (!role) {
        window.location.replace(LOGIN_PAGE);
        return false;
      }
      const isGuest = role === "guest";
      if (!isGuest && await mustChangePassword()) {
        window.location.replace(LOGIN_PAGE);
        return false;
      }
      if (!(await mfaSatisfied())) {
        window.location.replace(LOGIN_PAGE);
        return false;
      }
      let allowed = kind === "guest" ? isGuest : !isGuest;
      if (allowed && Array.isArray(allowedRoles)) allowed = allowedRoles.includes(role);
      if (!allowed) {
        window.location.replace(homeFor(role));
        return false;
      }
      document.documentElement.style.visibility = "visible";
      return true;
    } catch (err) {
      console.error("Role check failed:", err);
      window.location.replace(LOGIN_PAGE);
      return false;
    }
  }
  
    function askLogout() {
    return new Promise((resolve) => {
      const overlay = document.createElement("div");
      overlay.className = "role-dialog-overlay";
      overlay.setAttribute("role", "dialog");
      overlay.setAttribute("aria-modal", "true");
      overlay.setAttribute("aria-labelledby", "roleLogoutTitle");
      const card = document.createElement("div");
      card.className = "role-dialog-card";
      const title = document.createElement("h3");
      title.id = "roleLogoutTitle";
      title.textContent = "Log out?";
      const text = document.createElement("p");
      text.textContent = "Are you sure you want to log out?";
      const row = document.createElement("div");
      row.className = "role-dialog-actions";
      const finish = (value) => { overlay.remove(); resolve(value); };
      const mk = (label, primary, value) => {
        const b = document.createElement("button");
        b.type = "button";
        b.textContent = label;
        b.className = `role-dialog-button ${primary ? "role-dialog-button-primary" : "role-dialog-button-secondary"}`;
        b.addEventListener("click", () => finish(value));
        return b;
      };
      const ok = mk("Log out", true, true);
      row.append(mk("Cancel", false, false), ok);
      card.append(title, text, row);
      overlay.appendChild(card);
      overlay.addEventListener("click", (event) => { if (event.target === overlay) finish(false); });
      overlay.addEventListener("keydown", (event) => { if (event.key === "Escape") finish(false); });
      document.body.appendChild(overlay);
      ok.focus();
    });
  }

  function bindLogoutButton(button, redirectTo) {
    if (!button || button.dataset.roleLogoutBound === "true") return;
    button.dataset.roleLogoutBound = "true";
    button.classList.add("role-logout-button");
    button.setAttribute("aria-haspopup", "dialog");
    button.addEventListener("click", async () => {
      button.disabled = true;
      try {
        await signOutWithConfirmation(redirectTo);
      } catch (error) {
        console.error("Unable to log out:", error);
      } finally {
        if (document.body.contains(button)) button.disabled = false;
      }
    });
  }

  async function signOutWithConfirmation(redirectTo) {
    if (!(await askLogout())) return false;
    const auditError = typeof recordAuthEvent === "function" ? await recordAuthEvent("logout") : null;
    clearMfa();
    const { error } = await sb.auth.signOut();
    if (error) throw error;
    if (auditError) window.alert(`You were signed out, but the activity event could not be recorded: ${auditError.message}`);
    window.location.replace(redirectTo);
    return true;
  }

  return {
    getRole, inactiveAccountNotice, mustChangePassword, redirectByRole, redirectIfLoggedIn, require, signOutWithConfirmation, bindLogoutButton,
    otpCall, mfaSatisfied, mfaVerifiedFor, markMfaVerified, clearMfa
  };
})();