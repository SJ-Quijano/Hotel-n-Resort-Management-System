async function renderModule(name) {
  document.getElementById("sectionEyebrow").textContent = "FRONT DESK";
  try {
    const menu = ROLE_MENUS.receptionist || [];
    if (name !== "Dashboard" && !menu.includes(name)) {
      const { content } = setContentTitle("Access unavailable", "Your receptionist role does not have access to this module.");
      addPanel(content, "Permission required", "Ask an administrator to review your role modules if you need access.");
      return;
    }
    if (name === "Dashboard") return await FrontDesk.overview();
    if (FrontDesk.handles(name)) return await FrontDesk.render(name);

    const { content } = setContentTitle(name, "");
    if (name === "Guest Registration") return await renderGuestRegistration(content);
    if (name === "Room Assignment") return await renderRoomAssignment(content);
  } catch (error) {
    notify(`Unable to load ${name.toLowerCase()}: ${error.message}`, "error");
  }
}

async function signOut() {
  const auditError = await recordAuthEvent("logout");
  const { error } = await sb.auth.signOut();
  if (error) {
    notify(`Unable to sign out: ${error.message}`, "error");
    return;
  }
  if (auditError) window.alert(`You were signed out, but the activity event could not be recorded: ${auditError.message}`);
  window.location.href = "../public/home.html";
}

async function initReceptionist() {
  if (!(await RoleGuard.require("staff", ["receptionist"]))) return;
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
  if (profileError || !profile || profile.active === false || profile.roles?.name !== "receptionist") {
    notify(`Unable to load your active receptionist profile${profileError ? `: ${profileError.message}` : "."}`, "error");
    await sb.auth.signOut();
    window.location.href = "../auth/index.html";
    return;
  }

  activeRole = profile.roles.name;
  await applyRoleModuleOverrides(activeRole);
  document.getElementById("userName").textContent = profile.full_name || profile.email;
  document.getElementById("roleBadge").textContent = ROLE_TITLES[activeRole] || humanize(activeRole);
  addNavigation(activeRole);
  await renderModule("Dashboard");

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
}

if (document.readyState === "complete") initReceptionist();
else window.addEventListener("load", initReceptionist);
