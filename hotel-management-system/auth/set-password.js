// Show status text in the employee password setup page.
function showInviteMessage(text, type) {
  const box = document.getElementById("msg");
  box.textContent = text;
  box.className = `msg ${type}`;
}

// Extract a readable error from an employee invitation function.
async function invitationError(error, data, fallback) {
  let detail = data?.error || error?.message || fallback;
  if (error?.context && typeof error.context.json === "function") {
    try {
      detail = (await error.context.json()).error || detail;
    } catch {
      detail = error.message || detail;
    }
  }
  return detail;
}

// Update the password requirements checklist as the user types.
function bindInvitePasswordRules() {
  const password = document.getElementById("password");
  const confirmation = document.getElementById("confirmPassword");
  const list = document.getElementById("passwordRules");
  const refresh = () => {
    const checks = {
      length: PASSWORD_RULES.length(password.value),
      upper: PASSWORD_RULES.upper(password.value),
      number: PASSWORD_RULES.number(password.value),
      special: PASSWORD_RULES.special(password.value),
      match: confirmation.value !== "" && password.value === confirmation.value
    };
    Object.entries(checks).forEach(([name, passed]) => {
      list.querySelector(`[data-rule="${name}"]`).classList.toggle("met", passed);
    });
    list.hidden = Object.values(checks).every(Boolean);
  };
  password.addEventListener("input", refresh);
  confirmation.addEventListener("input", refresh);
  refresh();
}

// Validate the setup link and complete first-password setup.
async function initEmployeePasswordSetup() {
  setupPasswordEyes();
  bindInvitePasswordRules();
  const form = document.getElementById("inviteForm");
  const button = document.getElementById("savePasswordBtn");
  const { data: { session }, error: sessionError } = await sb.auth.getSession();
  window.history.replaceState(null, "", window.location.pathname);
  if (sessionError || !session) {
    form.hidden = true;
    showInviteMessage(
      sessionError
        ? `Unable to verify the setup link: ${sessionError.message}`
        : "This setup link has already expired or is no longer valid. Ask your administrator to resend it.",
      "error"
    );
    return;
  }

  const { data: validation, error: validationError } = await sb.functions.invoke(
    "employee-invitations",
    { body: { action: "validate" } }
  );
  if (validationError || validation?.error) {
    form.hidden = true;
    showInviteMessage(
      await invitationError(
        validationError,
        validation,
        "This setup link has already expired. Ask your administrator to resend it."
      ),
      "error"
    );
    return;
  }

  form.addEventListener("submit", async (event) => {
    event.preventDefault();
    const password = document.getElementById("password").value;
    if (!isValidPassword(password)) {
      showInviteMessage(PASSWORD_REQUIREMENTS_TEXT, "error");
      return;
    }
    if (password !== document.getElementById("confirmPassword").value) {
      showInviteMessage("The passwords do not match.", "error");
      return;
    }

    button.disabled = true;
    button.textContent = "Setting password…";
    try {
      const { data, error } = await sb.functions.invoke("employee-invitations", {
        body: { action: "complete", password }
      });
      if (error || data?.error) {
        const detail = await invitationError(error, data, "The password could not be set.");
        showInviteMessage(detail, "error");
        return;
      }

      form.hidden = true;
      document.getElementById("loginLink").hidden = false;
      const { error: signOutError } = await sb.auth.signOut();
      if (signOutError) {
        showInviteMessage(
          `Password set and account activated, but sign-out failed: ${signOutError.message}. Close this page before signing in.`,
          "error"
        );
        return;
      }
      showInviteMessage("Password set and employee account activated. Sign in with the employee code from your email.", "success");
    } catch (requestError) {
      const detail = requestError instanceof Error ? requestError.message : String(requestError);
      showInviteMessage(`Unable to set your password: ${detail}`, "error");
    } finally {
      button.disabled = false;
      button.textContent = "Set password";
    }
  });
}

// Start the employee first-password setup page.
initEmployeePasswordSetup();
