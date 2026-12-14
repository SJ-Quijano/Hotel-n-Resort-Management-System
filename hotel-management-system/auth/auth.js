// Show status text in the authentication message box.
function showAuthMessage(text, type) {
  const box = document.getElementById("msg");
  box.textContent = text;
  box.className = `msg ${type}`;
}

// Decide whether booking or normal authentication page flow should continue.
function postAuthDestination() {
  return new URLSearchParams(window.location.search).get("next") === "book.html" ? "../public/book.html" : "";
}

// Send each account type to its own dashboard.
// If the role can't be read, fall back to the guest page (least privilege).
// Return the page for the signed-in user's role.
async function roleHome() {
  const { data, error } = await sb.rpc("current_role");
  if (!error && !data) {
    const notice = typeof RoleGuard !== "undefined"
      ? await RoleGuard.inactiveAccountNotice()
      : "Login failed. Please try again.";
    try {
      sessionStorage.setItem("hotel_auth_notice", notice);
    } catch (storageError) {
      console.error("Unable to store the deactivation notice:", storageError);
    }
    await sb.auth.signOut();
    return "index.html";
  }
  if (error || data === "guest") return "../guest/guest-dashboard.html";
  if (data === "admin") return "../admin/admin.html";
  if (data === "housekeeping") return "../housekeeping/housekeeping.html";
  if (data === "maintenance") return "../maintenance/maintenance.html";
  return data === "receptionist" ? "../receptionist/receptionist.html" : "../staff/dashboard.html";
}

// Choose the next page after authentication.
async function afterAuthDestination() {
  const bookingDestination = postAuthDestination();
  if (bookingDestination) {
    const { data: role, error } = await sb.rpc("current_role");
    if (!error && role === "guest") return bookingDestination;
  }
  return roleHome();
}

// Staff sign in with an employee code. Supabase needs an email-shaped login, so the code is
// turned into an internal address that never receives mail.
// This value MUST match STAFF_EMAIL_DOMAIN in supabase/functions/employee-invitations/index.ts.
const STAFF_EMAIL_DOMAIN = "staff.lunarahotels.com";
const EMPLOYEE_CODE_PATTERN = /^[A-Za-z0-9-]{3,20}$/;

// One sign-in box for everyone: an entry with "@" is an email (guests and older accounts),
// anything else is an employee code.
function loginEmailFor(value) {
  const entry = String(value || "").trim().toLowerCase();
  if (entry.includes("@")) return entry;
  return EMPLOYEE_CODE_PATTERN.test(entry) ? `${entry}@${STAFF_EMAIL_DOMAIN}` : null;
}

// True while an administrator-issued temporary password has not been replaced yet.
// Check whether a signed-in staff account still needs a password change.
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

// Initialize the login, recovery, password change, and MFA flows.
async function initLogin() {
  setupPasswordEyes();
  bindPasswordChecklist("recoveryPassword", "recoveryConfirmation", "recoveryRules");
  bindPasswordChecklist("newPassword", "confirmNewPassword", "changeRules");
  // Back/forward cache: re-run this page so a logged-in user is redirected.
  window.addEventListener("pageshow", (event) => {
    if (event.persisted) window.location.reload();
  });
  const signupLink = document.getElementById("signupLink");
  if (signupLink && postAuthDestination() === "../public/book.html") {
    signupLink.href = "signup.html?next=book.html";
  }
  const loginForm = document.getElementById("loginForm");
  const loginId = document.getElementById("email");
  const resetEmployeeCode = new URLSearchParams(window.location.search)
    .get("employee_code");
  if (resetEmployeeCode && EMPLOYEE_CODE_PATTERN.test(resetEmployeeCode)) {
    loginId.value = resetEmployeeCode;
  }
  const forgotLink = document.getElementById("forgotPasswordLink");
  const recoveryPanel = document.getElementById("recoveryPanel");
  const recoveryEmail = document.getElementById("recoveryEmail");
  const recoveryCodeForm = document.getElementById("recoveryCodeForm");
  const recoveryCode = document.getElementById("recoveryCode");
  const recoveryPassword = document.getElementById("recoveryPassword");
  const recoveryConfirmation = document.getElementById("recoveryConfirmation");
  const recoveryCodeFields = document.getElementById("recoveryCodeFields");
  const loginSignupSwitch = document.getElementById("loginSignupSwitch");
  const changePanel = document.getElementById("changePasswordPanel");
  const changeForm = document.getElementById("changePasswordForm");
  const newPassword = document.getElementById("newPassword");
  const confirmNewPassword = document.getElementById("confirmNewPassword");
  const message = document.getElementById("msg");
  const changePasswordMessage = document.getElementById("changePasswordMsg");
  const mfaPanel = document.getElementById("mfaPanel");
  const mfaForm = document.getElementById("mfaForm");
  const mfaCode = document.getElementById("mfaCode");
  const mfaHint = document.getElementById("mfaHint");
  const mfaMsg = document.getElementById("mfaMsg");
  const showMfaMessage = (text, type = "") => {
    if (!mfaMsg) return;
    mfaMsg.textContent = text;
    mfaMsg.className = `msg ${type}`.trim();
  };
  const mfaResend = document.getElementById("mfaResend");

  // Shown after a deactivated account was signed out.
  try {
    const notice = sessionStorage.getItem("hotel_auth_notice");
    if (notice) {
      const noticeType = sessionStorage.getItem("hotel_auth_notice_type") || "error";
      sessionStorage.removeItem("hotel_auth_notice");
      sessionStorage.removeItem("hotel_auth_notice_type");
      showAuthMessage(notice, noticeType);
    }
  } catch (storageError) {
    console.error("Unable to read the sign-in notice:", storageError);
  }
  if (new URLSearchParams(window.location.search).get("password_reset") === "success") {
    showAuthMessage("Your password was changed. Sign in with your new password.", "success");
  }

  let signedInPassword = ""; // remembered only to refuse "new password = temporary password"

  function clearMessage() {
    message.textContent = "";
    message.className = "msg";
    changePasswordMessage.textContent = "";
    changePasswordMessage.className = "msg";
  }

  function showChangePasswordMessage(text, type) {
    changePasswordMessage.textContent = text;
    changePasswordMessage.className = `msg ${type}`;
  }

  function showOnly(section) {
    loginForm.hidden = section !== "login";
    loginSignupSwitch.hidden = section !== "login";
    recoveryPanel.hidden = section !== "recovery";
    changePanel.hidden = section !== "change";
    mfaPanel.hidden = section !== "mfa";
    clearMessage();
  }

  function showChangePassword() {
    showOnly("change");
    newPassword.focus();
  }

  forgotLink.addEventListener("click", (event) => {
    event.preventDefault();
    recoveryEmail.value = loginId.value.trim();
    recoveryCodeFields.hidden = true;
    showOnly("recovery");
  });

  document.getElementById("backToLoginLink").addEventListener("click", (event) => {
    event.preventDefault();
    recoveryCodeFields.hidden = true;
    showOnly("login");
  });

  document.getElementById("changeCancelLink").addEventListener("click", async (event) => {
    event.preventDefault();
    await recordAuthEvent("logout");
    await sb.auth.signOut();
    window.location.replace("index.html");
  });

  // ---- forgot password ----
  // Email addresses use Supabase recovery; employee codes go to the admin reset queue.
  document.getElementById("requestRecoveryCodeBtn").addEventListener("click", async () => {
    const entry = recoveryEmail.value.trim().toLowerCase();
    if (!entry) {
      showAuthMessage("Enter your email or your employee code.", "error");
      return;
    }
    const button = document.getElementById("requestRecoveryCodeBtn");

    if (!entry.includes("@")) {
      if (!EMPLOYEE_CODE_PATTERN.test(entry)) {
        showAuthMessage("Enter your email, or your employee code (for example RP-1001).", "error");
        return;
      }
      button.disabled = true;
      button.textContent = "Sending request…";
      try {
        const { error: requestError } = await sb.rpc("request_staff_password_reset", { p_code: entry });
        if (requestError) {
          showAuthMessage(`Unable to send the request: ${requestError.message}`, "error");
          return;
        }
        recoveryCodeFields.hidden = true;
        // Same answer whether or not the code exists, so codes cannot be guessed from this page.
        showAuthMessage("If the email or employee code belongs to an active employee account, a password reset request has been submitted for administrator review.", "success");
      } catch (requestError) {
        const detail = requestError instanceof Error ? requestError.message : String(requestError);
        showAuthMessage(`Unable to send the request: ${detail}`, "error");
      } finally {
        button.disabled = false;
        button.textContent = "Reset my password";
      }
      return;
    }

    if (!/^\S+@\S+\.\S+$/.test(entry)) {
      showAuthMessage("Enter a valid email address.", "error");
      return;
    }
    recoveryEmail.value = entry;
    button.disabled = true;
    button.textContent = "Sending code…";
    try {
      const { error: recoveryError } = await sb.auth.resetPasswordForEmail(entry);
      if (recoveryError) {
        showAuthMessage(`Unable to send a recovery code: ${recoveryError.message}`, "error");
        return;
      }
      recoveryCode.value = "";
      recoveryCodeFields.hidden = false;
      showAuthMessage(
        "If an account matches this email, a 6-digit code has been requested. Check your inbox and spam folder.",
        "success"
      );
      recoveryCode.focus();
    } catch (requestError) {
      const detail = requestError instanceof Error ? requestError.message : String(requestError);
      showAuthMessage(`Unable to send a recovery code: ${detail}`, "error");
    } finally {
      button.disabled = false;
      button.textContent = "Reset my password";
    }
  });

  recoveryCodeForm.addEventListener("submit", async (event) => {
    event.preventDefault();
    const button = document.getElementById("resetPasswordBtn");
    const email = recoveryEmail.value.trim().toLowerCase();
    const password = recoveryPassword.value;
    if (!isValidPassword(password)) {
      showAuthMessage(PASSWORD_REQUIREMENTS_TEXT, "error");
      return;
    }
    if (password !== recoveryConfirmation.value) {
      showAuthMessage("The passwords do not match.", "error");
      return;
    }

    button.disabled = true;
    button.textContent = "Verifying code…";
    try {
      const { error: verifyError } = await sb.auth.verifyOtp({
        email,
        token: recoveryCode.value.trim(),
        type: "recovery"
      });
      if (verifyError) {
        showAuthMessage("That recovery code is invalid or expired. Request a new code and try again.", "error");
        return;
      }

      button.textContent = "Updating password…";
      const { error: updateError } = await sb.auth.updateUser({ password });
      if (updateError) {
        showAuthMessage(`Unable to update your password: ${updateError.message}`, "error");
        return;
      }

      const { error: signOutError } = await sb.auth.signOut();
      recoveryCodeForm.reset();
      recoveryCodeFields.hidden = true;
      showOnly("login");
      loginId.value = email;
      document.getElementById("password").value = "";
      if (signOutError) {
        showAuthMessage(`Password updated, but sign-out failed: ${signOutError.message}. Please close this page before signing in again.`, "error");
        return;
      }
      showAuthMessage("Password updated. Sign in with your new password.", "success");
    } catch (recoveryError) {
      const detail = recoveryError instanceof Error ? recoveryError.message : String(recoveryError);
      showAuthMessage(`Unable to complete password recovery: ${detail}`, "error");
    } finally {
      button.disabled = false;
      button.textContent = "Reset password";
    }
  });

  // ---- two-step verification: a 6-digit code emailed after the password is accepted ----
  let mfaCooldown = null;
  let mfaSecondsLeft = 0;

  function startMfaCooldown(seconds) {
    mfaSecondsLeft = seconds;
    clearInterval(mfaCooldown);
    const tick = () => {
      if (mfaSecondsLeft <= 0) {
        clearInterval(mfaCooldown);
        mfaResend.textContent = "Resend code";
        return;
      }
      mfaResend.textContent = `Resend code in ${mfaSecondsLeft}s`;
      mfaSecondsLeft -= 1;
    };
    tick();
    mfaCooldown = setInterval(tick, 1000);
  }

  async function sendMfaCode() {
    try {
      const { data: sessionData } = await sb.auth.getSession();
      const session = sessionData?.session;
      let personalEmail = "";
      let accountName = "";
      if (session?.user?.id) {
        const { data: profile } = await sb
          .from("profiles")
          .select("personal_email,full_name")
          .eq("id", session.user.id)
          .maybeSingle();
        personalEmail = String(profile?.personal_email || "").trim();
        accountName = String(profile?.full_name || "").trim();
      }
      const result = await RoleGuard.otpCall({
        action: "send",
        email: personalEmail || undefined,
        full_name: accountName || undefined
      });
      const emailHint = personalEmail || String(result.email_hint || "");
      const [account, domain] = emailHint.split("@");
      const visibleAccount = account.replace(/\*+$/, "").slice(0, 3);
      const maskedEmail = domain ? `${visibleAccount}***@${domain}` : "***";
      mfaHint.textContent = `We sent a 6-digit code to ${maskedEmail}. It expires in 10 minutes.`;
      startMfaCooldown(30);
      showMfaMessage("Verification code sent. Check your inbox and spam folder.", "success");
    } catch (sendError) {
      showMfaMessage(sendError.message, "error");
    }
  }

  // Runs once the password is right: skips the code when it is not needed or already entered.
  async function continueAfterPassword() {
    const { data: { session } } = await sb.auth.getSession();
    if (!session) {
      showOnly("login");
      return;
    }
    if (RoleGuard.mfaVerifiedFor(session.user.id)) {
      window.location.replace(await afterAuthDestination());
      return;
    }
    try {
      const status = await RoleGuard.otpCall({ action: "status" });
      if (!status.required) {
        RoleGuard.markMfaVerified(session.user.id);
        window.location.replace(await afterAuthDestination());
        return;
      }
    } catch (statusError) {
      await sb.auth.signOut();
      showOnly("login");
      showAuthMessage(`Could not check two-step verification: ${statusError.message}`, "error");
      return;
    }
    mfaCode.value = "";
    showOnly("mfa");
    mfaCode.focus();
    await sendMfaCode();
  }

  mfaForm.addEventListener("submit", async (event) => {
    event.preventDefault();
    const button = document.getElementById("mfaBtn");
    const code = mfaCode.value.trim();
    if (!/^\d{6}$/.test(code)) {
      showMfaMessage("Enter the 6-digit code.", "error");
      return;
    }
    button.disabled = true;
    button.textContent = "Verifying…";
    try {
      await RoleGuard.otpCall({ action: "verify", code });
      const { data: { session } } = await sb.auth.getSession();
      RoleGuard.markMfaVerified(session.user.id);
      button.textContent = "Verified. Redirecting…";
      window.location.replace(await afterAuthDestination());
    } catch (verifyError) {
      showMfaMessage(verifyError.message, "error");
      mfaCode.value = "";
      mfaCode.focus();
      button.disabled = false;
      button.textContent = "Verify and continue";
    }
  });

  mfaResend.addEventListener("click", async (event) => {
    event.preventDefault();
    if (mfaSecondsLeft > 0) return;
    await sendMfaCode();
  });

  document.getElementById("mfaCancel").addEventListener("click", async (event) => {
    event.preventDefault();
    await recordAuthEvent("logout");
    await sb.auth.signOut();
    window.location.replace("index.html");
  });

  // ---- sign in (email or employee code, one form for everyone) ----
  loginForm.addEventListener("submit", async (event) => {
    event.preventDefault();
    const button = document.getElementById("loginBtn");
    const entry = loginId.value.trim();
    const password = document.getElementById("password").value;

    const email = loginEmailFor(entry);
    if (!email) {
      showAuthMessage("Enter your email, or your employee code (for example RP-1001).", "error");
      return;
    }

    button.disabled = true;
    button.textContent = "Signing in…";
    const { error: signInError } = await sb.auth.signInWithPassword({ email, password });

    if (signInError) {
      showAuthMessage("Login failed. Please try again.", "error");
      button.disabled = false;
      button.textContent = "Sign in";
      return;
    }
    await recordAuthEvent("login");
    RoleGuard.clearMfa(); // every sign-in asks for a fresh code
    button.disabled = false;
    button.textContent = "Sign in";
    if (await mustChangePassword()) {
      signedInPassword = password;
      showChangePassword();
      return;
    }
    await continueAfterPassword();
  });

  // ---- first sign-in: choose your own password ----
  changeForm.addEventListener("submit", async (event) => {
    event.preventDefault();
    const password = newPassword.value;
    if (!isValidPassword(password)) {
      showChangePasswordMessage(PASSWORD_REQUIREMENTS_TEXT, "error");
      return;
    }
    if (password !== confirmNewPassword.value) {
    return;
    }
    if (signedInPassword && password === signedInPassword) {
      showChangePasswordMessage("Choose a password that is different from the temporary one.", "error");
      return;
    }
    const button = document.getElementById("changePasswordBtn");
    button.disabled = true;
    button.textContent = "Saving…";
    try {
      const { error: updateError } = await sb.auth.updateUser({ password });
      if (updateError) {
        showChangePasswordMessage(`Unable to update your password: ${updateError.message}`, "error");
        return;
      }
      const { error: flagError } = await sb.rpc("complete_password_change");
      if (flagError) {
        showChangePasswordMessage(`Your password was changed, but the account could not be unlocked: ${flagError.message}`, "error");
        return;
      }
      await recordAuthEvent("password_change");
      await continueAfterPassword();
    } catch (changeError) {
      const detail = changeError instanceof Error ? changeError.message : String(changeError);
      showChangePasswordMessage(`Unable to update your password: ${detail}`, "error");
    } finally {
      button.disabled = false;
      button.textContent = "Save password and continue";
    }
  });

  // ---- already signed in? ----
  const { data, error } = await sb.auth.getSession();
  if (error) {
    showAuthMessage(`Unable to check your session: ${error.message}`, "error");
    return;
  }
  if (data.session) {
    if (await mustChangePassword()) {
      showChangePassword();
      return;
    }
    await continueAfterPassword();
  }
}

// Requirements checklist that follows PASSWORD_RULES (shared/config.js) and
// disappears once every rule is met.
// Synchronize password and confirmation requirements for an auth form.
function bindPasswordChecklist(passwordId, confirmId, rulesId) {
  const password = document.getElementById(passwordId);
  const confirmation = document.getElementById(confirmId);
  const rules = document.getElementById(rulesId);
  if (!password || !confirmation || !rules) return;
  const refresh = () => {
    const met = {
      length: PASSWORD_RULES.length(password.value),
      upper: PASSWORD_RULES.upper(password.value),
      number: PASSWORD_RULES.number(password.value),
      special: PASSWORD_RULES.special(password.value),
      match: confirmation.value !== "" && password.value === confirmation.value
    };
    rules.querySelectorAll("li[data-rule]").forEach((item) => {
      item.classList.toggle("met", Boolean(met[item.dataset.rule]));
    });
    rules.hidden = Object.values(met).every(Boolean);
  };
  password.addEventListener("input", refresh);
  confirmation.addEventListener("input", refresh);
  if (password.form) password.form.addEventListener("reset", () => setTimeout(refresh, 0));
  refresh();
}

// Open supporting password tools for login and recovery forms.
function initPasswordTools() {
  setupPasswordEyes();
  bindPasswordChecklist("password", "confirm", "passwordRules");
}

// Initialize the signup and account-creation form.
function initSignup() {
  initPasswordTools();
  // A logged-in user has no business on the signup page: send them to their dashboard.
  window.addEventListener("pageshow", (event) => {
    if (event.persisted) window.location.reload();
  });
  sb.auth.getSession().then(async ({ data }) => {
    if (data.session) window.location.replace(await afterAuthDestination());
  });
  const loginLink = document.getElementById("loginLink");
  if (loginLink && postAuthDestination() === "../public/book.html") {
    loginLink.href = "index.html?next=book.html";
  }
  document.getElementById("signupForm").addEventListener("submit", async (event) => {
    event.preventDefault();
    const button = document.getElementById("signupBtn");
    const fullName = document.getElementById("fullName").value.trim();
    const phoneDigits = document.getElementById("phone").value.replace(/\D/g, "");
    const phoneNationalNumber = phoneDigits.replace(/^(?:63)?0?/, "");
    const phone = phoneNationalNumber ? `+63${phoneNationalNumber}` : "";
    const email = document.getElementById("email").value.trim().toLowerCase();
    const password = document.getElementById("password").value;
    const confirmation = document.getElementById("confirm").value;

    if (password !== confirmation) {
      const message = document.getElementById("msg");
      message.textContent = "";
      message.className = "msg";
      return;
    }
    if (!isValidPassword(password)) {
      showAuthMessage(PASSWORD_REQUIREMENTS_TEXT, "error");
      return;
    }

    button.disabled = true;
    button.textContent = "Creating account…";
    let data;
    let error;
    try {
      ({ data, error } = await sb.auth.signUp({
        email,
        password,
        options: { data: { full_name: fullName, phone } }
      }));
    } catch (signupError) {
      showAuthMessage(
        `Unable to create the account: ${signupError instanceof Error ? signupError.message : String(signupError)}`,
        "error"
      );
      button.disabled = false;
      button.textContent = "Create account";
      return;
    }
    button.disabled = false;
    button.textContent = "Create account";

    if (error) {
      showAuthMessage(error.message, "error");
      return;
    }
    if (data.session) {
      await recordAuthEvent("login");
      window.location.replace(await afterAuthDestination());
      return;
    }
    // Email confirmation is on: ask for the code that was just emailed.
    showSignupOtp(email);
  });
}

// Number of digits in the code from your confirmation email (Supabase default is 6).
// If your emails contain a longer code, change this number.
const OTP_LENGTH = 6;

// Shows a "type the code from your email" card in place of the signup form.
// Replace the signup form with the email verification card.
function showSignupOtp(email) {
  const signupForm = document.getElementById("signupForm");
  const existing = document.getElementById("otpForm");
  if (existing) existing.remove();

  const template = document.getElementById("signupOtpTemplate");
  const form = template
    ? template.content.firstElementChild.cloneNode(true)
    : document.createElement("form");
  if (!template) {
    form.id = "otpForm";
    form.noValidate = true;
  }
  form.querySelector("#otpEmail").textContent = email;

  const boxesWrap = form.querySelector("#otpBoxes");
  const boxes = [];
  for (let i = 0; i < OTP_LENGTH; i += 1) {
    const box = document.createElement("input");
    box.type = "text";
    box.inputMode = "numeric";
    box.autocomplete = i === 0 ? "one-time-code" : "off";
    box.className = "otp-box";
    box.setAttribute("aria-label", `Digit ${i + 1} of ${OTP_LENGTH}`);
    boxesWrap.appendChild(box);
    boxes.push(box);
  }

  signupForm.hidden = true;
  signupForm.after(form);
  showAuthMessage(
    `A verification email was requested for ${email}. Check your inbox and spam folder.`,
    "success"
  );

  const getCode = () => boxes.map((b) => b.value).join("");
  const refreshStyles = () => boxes.forEach((b) => b.classList.toggle("filled", b.value !== ""));
  const clearError = () => boxes.forEach((b) => b.classList.remove("error"));
  const showCodeError = () => {
    boxes.forEach((b) => { b.value = ""; b.classList.remove("filled"); b.classList.add("error"); });
    boxes[0].focus();
  };
  // Put digits into the boxes starting at `start`; returns the index of the next empty box.
  const fillFrom = (start, digits) => {
    let i = start;
    for (const d of digits) {
      if (i >= OTP_LENGTH) break;
      boxes[i].value = d;
      i += 1;
    }
    refreshStyles();
    return i;
  };

  let busy = false;
  const verifyBtn = form.querySelector("#otpBtn");

  async function submitCode() {
    if (busy) return;
    const code = getCode();
    if (code.length < OTP_LENGTH) {
      showAuthMessage(`Enter all ${OTP_LENGTH} digits of the code.`, "error");
      boxes.find((b) => b.value === "")?.focus();
      return;
    }
    busy = true;
    verifyBtn.disabled = true;
    verifyBtn.textContent = "Verifying…";
    const { data, error } = await sb.auth.verifyOtp({ email, token: code, type: "signup" });
    if (error || !data.session) {
      busy = false;
      verifyBtn.disabled = false;
      verifyBtn.textContent = "Verify and continue";
      showCodeError();
      showAuthMessage("That code is invalid or expired. Check it and try again, or resend a new code.", "error");
      return;
    }
    verifyBtn.textContent = "Confirmed. Redirecting…";
    await recordAuthEvent("login");
    window.location.replace(await afterAuthDestination());
  }

  boxes.forEach((box, index) => {
    box.addEventListener("input", () => {
      clearError();
      const digits = box.value.replace(/\D/g, "");
      box.value = "";
      if (!digits) { refreshStyles(); return; }
      // Typing one digit, or autofill/paste of several, both land here.
      const next = fillFrom(index, digits);
      boxes[Math.min(next, OTP_LENGTH - 1)].focus();
      if (getCode().length === OTP_LENGTH) form.requestSubmit();
    });
    box.addEventListener("keydown", (event) => {
      if (event.key === "Backspace" && box.value === "" && index > 0) {
        boxes[index - 1].value = "";
        boxes[index - 1].focus();
        refreshStyles();
        event.preventDefault();
      } else if (event.key === "ArrowLeft" && index > 0) {
        boxes[index - 1].focus();
      } else if (event.key === "ArrowRight" && index < OTP_LENGTH - 1) {
        boxes[index + 1].focus();
      }
    });
    box.addEventListener("focus", () => box.select());
    box.addEventListener("paste", (event) => {
      const digits = (event.clipboardData?.getData("text") || "").replace(/\D/g, "");
      if (!digits) return;
      event.preventDefault();
      clearError();
      const next = fillFrom(0, digits);
      boxes[Math.min(next, OTP_LENGTH - 1)].focus();
      if (getCode().length === OTP_LENGTH) form.requestSubmit();
    });
  });

  form.addEventListener("submit", (event) => {
    event.preventDefault();
    submitCode();
  });

  const resendBtn = form.querySelector("#otpResend");
  let cooldownTimer = null;
  function startCooldown(seconds) {
    let left = seconds;
    resendBtn.disabled = true;
    resendBtn.textContent = `Resend code in ${left}s`;
    clearInterval(cooldownTimer);
    cooldownTimer = setInterval(() => {
      left -= 1;
      if (left <= 0) {
        clearInterval(cooldownTimer);
        resendBtn.disabled = false;
        resendBtn.textContent = "Resend code";
      } else {
        resendBtn.textContent = `Resend code in ${left}s`;
      }
    }, 1000);
  }
  startCooldown(60); // a code was just sent

  resendBtn.addEventListener("click", async () => {
    resendBtn.disabled = true;
    const { error } = await sb.auth.resend({ type: "signup", email });
    if (error) {
      showAuthMessage(`Unable to resend the code: ${error.message}`, "error");
      resendBtn.disabled = false;
      return;
    }
    showAuthMessage("A new code has been sent. Check your email.", "success");
    startCooldown(60);
  });

  form.querySelector("#otpBack").addEventListener("click", () => {
    clearInterval(cooldownTimer);
    form.remove();
    signupForm.hidden = false;
    showAuthMessage("", "");
  });

  boxes[0].focus();
}