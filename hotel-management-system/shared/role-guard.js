/* role-guard.js
*/
const RoleGuard = (() => {
  const LOGIN_PAGE = "../auth/index.html";
  const STAFF_HOME = "../staff/dashboard.html";
  const RECEPTIONIST_HOME = "../receptionist/receptionist.html";
  const ADMIN_HOME = "../admin/admin.html";
  const GUEST_HOME = "../guest/guest-dashboard.html";

  async function getRole() {
    const { data: { session } } = await sb.auth.getSession();
    if (!session) return null;
    const { data, error } = await sb.rpc("current_role");
    if (error) return "guest"; // least privilege if the role can't be read
    if (!data) {
      // The database answered but there is no active profile: the account is deactivated.
      // It must be signed out, never treated as a guest.
      try {
        sessionStorage.setItem("hotel_auth_notice", "This account is not active. Please contact the administrator.");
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
      overlay.style.cssText = "position:fixed;inset:0;z-index:2000;display:flex;align-items:center;justify-content:center;background:rgba(8,26,34,.5);padding:16px";
      const card = document.createElement("div");
      card.style.cssText = "width:min(380px,100%);padding:24px;border-radius:10px;background:#fff;box-shadow:0 20px 50px rgba(0,0,0,.3);font-family:inherit";
      const title = document.createElement("h3");
      title.textContent = "Log out?";
      title.style.cssText = "margin:0 0 8px;color:#18313c;font-size:1.2rem";
      const text = document.createElement("p");
      text.textContent = "Are you sure you want to log out?";
      text.style.cssText = "margin:0 0 18px;font-size:.9rem;color:#35484e";
      const row = document.createElement("div");
      row.style.cssText = "display:flex;justify-content:flex-end;gap:8px";
      const finish = (value) => { overlay.remove(); resolve(value); };
      const mk = (label, primary, value) => {
        const b = document.createElement("button");
        b.type = "button";
        b.textContent = label;
        b.style.cssText = primary
          ? "padding:9px 16px;border:0;border-radius:6px;background:#122b3a;color:#fff;font:inherit;cursor:pointer"
          : "padding:9px 16px;border:1px solid #cfd6d2;border-radius:6px;background:#fff;color:#18313c;font:inherit;cursor:pointer";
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

  async function signOutWithConfirmation(redirectTo) {
    if (!(await askLogout())) return false;
    const auditError = typeof recordAuthEvent === "function" ? await recordAuthEvent("logout") : null;
    const { error } = await sb.auth.signOut();
    if (error) throw error;
    if (auditError) window.alert(`You were signed out, but the activity event could not be recorded: ${auditError.message}`);
    window.location.replace(redirectTo);
    return true;
  }

  return { getRole, mustChangePassword, redirectByRole, redirectIfLoggedIn, require, signOutWithConfirmation };
})();