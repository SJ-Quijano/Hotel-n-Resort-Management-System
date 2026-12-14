// Show status text in the employee password reset page.
function showResetMessage(text, type) {
  const box = document.getElementById("msg");
  box.textContent = text;
  box.className = `msg ${type}`;
}

// Extract a readable error from an employee password reset function.
async function resetFunctionError(error, data, fallback) {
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
function bindResetPasswordRules() {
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

// Validate the reset session and complete the employee password reset.
async function initEmployeePasswordReset() {
  setupPasswordEyes();
  bindResetPasswordRules();
  const form = document.getElementById("resetForm");
  const button = document.getElementById("resetPasswordBtn");
  const { data: { session }, error: sessionError } = await sb.auth.getSession();
  window.history.replaceState(null, "", window.location.pathname);
  if (sessionError || !session) {
    form.hidden = true;
    showResetMessage(
      sessionError
        ? `Unable to verify the reset link: ${sessionError.message}`
        : "This password reset link has already expired or is no longer valid. Ask an administrator to send another.",
      "error"
    );
    return;
  }

  const { data: validation, error: validationError } = await sb.functions.invoke(
    "employee-invitations",
    { body: { action: "validate-password-reset" } }
  );
  if (validationError || validation?.error) {
    form.hidden = true;
    showResetMessage(
      await resetFunctionError(
        validationError,
        validation,
        "This password reset link has already expired. Ask an administrator to send another."
      ),
      "error"
    );
    return;
  }

  form.addEventListener("submit", async (event) => {
    event.preventDefault();
    const password = document.getElementById("password").value;
    if (!isValidPassword(password)) {
      showResetMessage(PASSWORD_REQUIREMENTS_TEXT, "error");
      return;
    }
    if (password !== document.getElementById("confirmPassword").value) {
      showResetMessage("The passwords do not match.", "error");
      return;
    }

    button.disabled = true;
    button.textContent = "Updating password…";
    try {
      const { data, error } = await sb.functions.invoke("employee-invitations", {
        body: { action: "complete-password-reset", password }
      });
      if (error || data?.error) {
        showResetMessage(
          await resetFunctionError(error, data, "The password could not be updated."),
          "error"
        );
        return;
      }

      form.hidden = true;
      const loginLink = document.getElementById("loginLink");
      loginLink.hidden = false;
      const loginParams = new URLSearchParams({
        employee_code: data.employee_code || "",
        password_reset: "success"
      });
      loginLink.href = `index.html?${loginParams}`;
      loginLink.textContent = "Sign in with your new password";

      const { error: signOutError } = await sb.auth.signOut({ scope: "local" });
      const { data: sessionData, error: sessionCheckError } = await sb.auth.getSession();
      if (sessionCheckError || sessionData.session) {
        loginLink.hidden = true;
        showResetMessage(
          `Password changed, but the reset session could not be cleared${sessionCheckError ? `: ${sessionCheckError.message}` : signOutError ? `: ${signOutError.message}` : ""}. Sign out of this browser before signing in with your new password.`,
          "error"
        );
        return;
      }

      if (data.warning) {
        showResetMessage(
          `Password changed, but the reset request could not be cleared: ${data.warning}. Sign in with your new password.`,
          "error"
        );
        return;
      }

      window.location.replace(loginLink.href);
    } catch (resetError) {
      const detail = resetError instanceof Error ? resetError.message : String(resetError);
      showResetMessage(`Unable to update the password: ${detail}`, "error");
    } finally {
      button.disabled = false;
      button.textContent = "Save new password";
    }
  });
}

// Start the employee password reset page.
initEmployeePasswordReset();
