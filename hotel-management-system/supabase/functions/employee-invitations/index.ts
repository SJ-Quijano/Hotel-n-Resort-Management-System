import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers":
    "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

const roleLabels: Record<string, string> = {
  receptionist: "Receptionist",
  reservation_officer: "Reservation Officer",
  housekeeping: "Housekeeping",
  maintenance: "Maintenance",
  manager: "Manager",
  accountant: "Accountant",
  admin: "Administrator",
};

const supabaseUrl = Deno.env.get("SUPABASE_URL")!;
const serviceRoleKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
const appUrl = Deno.env.get("APP_URL")?.replace(/\/+$/, "");
const staffEmailDomain = Deno.env.get("STAFF_EMAIL_DOMAIN") ||
  "staff.lunarahotels.com";
const service = createClient(supabaseUrl, serviceRoleKey, {
  auth: { autoRefreshToken: false, persistSession: false },
});

function jsonResponse(body: Record<string, unknown>, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, "Content-Type": "application/json" },
  });
}

function randomToken() {
  const bytes = crypto.getRandomValues(new Uint8Array(32));
  return btoa(String.fromCharCode(...bytes)).replace(/\+/g, "-").replace(
    /\//g,
    "_",
  ).replace(/=+$/, "");
}

function relationRoleName(
  roles: { name: string } | { name: string }[] | null | undefined,
) {
  return Array.isArray(roles) ? roles[0]?.name : roles?.name;
}

function authPageUrl(page: string) {
  if (!appUrl) {
    throw new Error(
      "Authentication redirects are not configured. Set APP_URL in Supabase Function secrets.",
    );
  }
  const parsedUrl = new URL(appUrl);
  if (!["https:", "http:"].includes(parsedUrl.protocol)) {
    throw new Error("APP_URL must use HTTP or HTTPS.");
  }
  return `${appUrl}/auth/${page}`;
}

function setupRedirectUrl() {
  return authPageUrl("set-password.html");
}

function passwordResetRedirectUrl() {
  return authPageUrl("reset-password.html");
}

function resetMailer() {
  const anonymousKey = Deno.env.get("SUPABASE_ANON_KEY");
  if (!anonymousKey) {
    throw new Error(
      "The Supabase public API key is not configured for password resets.",
    );
  }
  return createClient(supabaseUrl, anonymousKey, {
    auth: { autoRefreshToken: false, persistSession: false },
  });
}

async function requireUser(request: Request) {
  const authorization = request.headers.get("Authorization");
  if (!authorization?.startsWith("Bearer ")) return null;
  const { data: { user }, error } = await service.auth.getUser(
    authorization.slice(7),
  );
  return error ? null : user;
}

function accessTokenIssuedAt(request: Request) {
  const authorization = request.headers.get("Authorization");
  if (!authorization?.startsWith("Bearer ")) return null;
  const payload = authorization.slice(7).split(".")[1];
  if (!payload) return null;
  try {
    const base64 = payload.replace(/-/g, "+").replace(/_/g, "/");
    const parsed = JSON.parse(
      atob(base64.padEnd(Math.ceil(base64.length / 4) * 4, "=")),
    );
    return typeof parsed.iat === "number" ? parsed.iat * 1000 : null;
  } catch {
    return null;
  }
}

async function requireAdministrator(request: Request) {
  const user = await requireUser(request);
  if (!user) return null;

  const { data: profile, error } = await service
    .from("profiles")
    .select("active,roles!inner(name)")
    .eq("id", user.id)
    .single();
  if (
    error || !profile?.active || relationRoleName(profile.roles) !== "admin"
  ) return null;
  return user;
}

async function validatePendingInvite(request: Request) {
  const user = await requireUser(request);
  if (!user) {
    return {
      error:
        "This setup link has already expired or is no longer valid. Ask your administrator to resend it.",
      status: 410,
    };
  }

  const { data: profile, error } = await service
    .from("profiles")
    .select(
      "id,personal_email,employee_code,active,invitation_status,invite_sent_at",
    )
    .eq("id", user.id)
    .single();
  if (
    error || !profile || profile.active ||
    profile.invitation_status !== "pending" ||
    user.email?.toLowerCase() !== profile.personal_email?.toLowerCase()
  ) {
    return {
      error: error
        ? `Unable to verify this employee invitation: ${error.message}`
        : "This setup link has already expired or is no longer valid. Ask your administrator to resend it.",
      status: 400,
    };
  }

  const sentAt = Date.parse(profile.invite_sent_at || "");
  const issuedAt = accessTokenIssuedAt(request);
  if (
    !Number.isFinite(sentAt) || issuedAt === null ||
    issuedAt >= sentAt + 10 * 60 * 1000
  ) {
    return {
      error:
        "This setup link has already expired. Ask your administrator to resend it.",
      status: 410,
    };
  }

  return { user, profile };
}

function normalizePersonalEmail(value: unknown) {
  if (typeof value !== "string") return null;
  const email = value.trim().toLowerCase();
  if (
    !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) ||
    email.endsWith(`@${staffEmailDomain.toLowerCase()}`)
  ) return null;
  return email;
}

function employeePersonalEmail(
  profile: { personal_email: string | null; email: string | null },
  authUser: { email?: string; user_metadata?: Record<string, unknown> },
) {
  const metadata = authUser.user_metadata || {};
  const candidates = [
    profile.personal_email,
    metadata.personal_email,
    profile.email,
    metadata.email,
    authUser.email,
  ];
  for (const candidate of candidates) {
    const email = normalizePersonalEmail(candidate);
    if (email) return email;
  }
  return null;
}

async function restoreEmployeeLoginEmail(userId: string, loginEmail: string) {
  const { error } = await service.auth.admin.updateUserById(userId, {
    email: loginEmail,
    email_confirm: true,
  });
  if (!error) return "";
  console.error("Unable to restore employee login email:", error);
  return ` The employee login email also could not be restored: ${error.message}`;
}

async function validatePendingPasswordReset(request: Request) {
  const user = await requireUser(request);
  if (!user) {
    return {
      error:
        "This password reset link is invalid or expired. Ask an administrator to send another.",
      status: 410,
    };
  }

  const { data: profile, error: profileError } = await service
    .from("profiles")
    .select("id,personal_email,email,employee_code,active")
    .eq("id", user.id)
    .single();
  if (profileError || !profile || !profile.active || !profile.employee_code) {
    return {
      error: profileError
        ? `Unable to verify the employee account: ${profileError.message}`
        : "This password reset link is invalid or expired.",
      status: 400,
    };
  }

  const { data: resetRequest, error: requestError } = await service
    .from("password_reset_requests")
    .select("id,reset_sent_at")
    .eq("profile_id", user.id)
    .eq("status", "pending")
    .not("reset_sent_at", "is", null)
    .order("reset_sent_at", { ascending: false })
    .limit(1)
    .maybeSingle();
  if (requestError || !resetRequest) {
    return {
      error: requestError
        ? `Unable to verify the password reset request: ${requestError.message}`
        : "This password reset link is invalid or expired. Ask an administrator to send another.",
      status: requestError ? 500 : 410,
    };
  }

  const personalEmail = employeePersonalEmail(profile, user);
  const sentAt = Date.parse(resetRequest.reset_sent_at || "");
  const issuedAt = accessTokenIssuedAt(request);
  const loginEmail =
    `${profile.employee_code.toLowerCase()}@${staffEmailDomain}`;
  const currentEmail = user.email?.toLowerCase();
  if (
    !personalEmail ||
    (currentEmail !== personalEmail && currentEmail !== loginEmail) ||
    !Number.isFinite(sentAt) || issuedAt === null ||
    issuedAt < Math.floor(sentAt / 1000) * 1000 ||
    issuedAt >= sentAt + 10 * 60 * 1000
  ) {
    return {
      error:
        "This password reset link has already expired. Ask an administrator to send another.",
      status: 410,
    };
  }

  return { user, profile, resetRequest, personalEmail };
}

async function sendEmployeePasswordReset(body: Record<string, unknown>) {
  const requestId = typeof body.request_id === "string" ? body.request_id : "";
  if (!requestId) {
    return jsonResponse(
      { error: "A password reset request is required." },
      400,
    );
  }

  const { data: resetRequest, error: requestError } = await service
    .from("password_reset_requests")
    .select("id,profile_id,status")
    .eq("id", requestId)
    .eq("status", "pending")
    .single();
  if (requestError || !resetRequest) {
    return jsonResponse({
      error: requestError
        ? `The password reset request could not be loaded: ${requestError.message}`
        : "The password reset request is no longer pending.",
    }, requestError ? 500 : 404);
  }

  const { data: profile, error: profileError } = await service
    .from("profiles")
    .select("id,personal_email,email,employee_code,active")
    .eq("id", resetRequest.profile_id)
    .single();
  if (profileError || !profile || !profile.active || !profile.employee_code) {
    return jsonResponse({
      error: profileError
        ? `The employee account could not be loaded: ${profileError.message}`
        : "A reset link can only be sent for an active employee account.",
    }, profileError ? 500 : 400);
  }

  const { data: authResult, error: authError } = await service.auth.admin
    .getUserById(profile.id);
  if (authError || !authResult.user) {
    return jsonResponse({
      error: authError
        ? `The employee's sign-in account could not be loaded: ${authError.message}`
        : "The employee's sign-in account could not be found.",
    }, 500);
  }

  const personalEmail = employeePersonalEmail(profile, authResult.user);
  if (!personalEmail) {
    return jsonResponse({
      error:
        "No valid personal email is stored for this employee. Update the employee profile before sending a reset link.",
    }, 400);
  }

  if (!profile.personal_email) {
    const { error: saveEmailError } = await service
      .from("profiles")
      .update({ personal_email: personalEmail })
      .eq("id", profile.id)
      .is("personal_email", null);
    if (saveEmailError) {
      return jsonResponse({
        error:
          `The employee's recovery email could not be saved: ${saveEmailError.message}`,
      }, 500);
    }
  }

  const loginEmail =
    `${profile.employee_code.toLowerCase()}@${staffEmailDomain}`;
  const currentEmail = authResult.user.email?.toLowerCase();
  if (currentEmail !== loginEmail && currentEmail !== personalEmail) {
    return jsonResponse({
      error:
        "The employee's sign-in email does not match their account. Contact support before resetting this password.",
    }, 409);
  }

  let redirectTo: string;
  let mailer: ReturnType<typeof resetMailer>;
  try {
    redirectTo = passwordResetRedirectUrl();
    mailer = resetMailer();
  } catch (error) {
    return jsonResponse({
      error: error instanceof Error
        ? error.message
        : "Password reset email is not configured.",
    }, 500);
  }

  let changedAuthEmail = false;
  if (currentEmail !== personalEmail) {
    const { error: emailError } = await service.auth.admin.updateUserById(
      profile.id,
      { email: personalEmail, email_confirm: true },
    );
    if (emailError) {
      return jsonResponse({
        error:
          `The employee's Gmail could not be prepared for password recovery: ${emailError.message}`,
      }, 500);
    }
    changedAuthEmail = true;
  }

  const sentAt = new Date().toISOString();
  const { error: timestampError } = await service
    .from("password_reset_requests")
    .update({ reset_sent_at: sentAt })
    .eq("id", resetRequest.id)
    .eq("status", "pending")
    .select("id")
    .single();
  if (timestampError) {
    let restoreMessage = "";
    if (changedAuthEmail) {
      restoreMessage = await restoreEmployeeLoginEmail(profile.id, loginEmail);
    }
    return jsonResponse({
      error:
        `The reset request could not be prepared: ${timestampError.message}. Apply migration 026_employee_password_reset_links.sql.${restoreMessage}`,
    }, 500);
  }

  const { error: emailSendError } = await mailer.auth.resetPasswordForEmail(
    personalEmail,
    { redirectTo },
  );
  if (emailSendError) {
    const { error: clearTimestampError } = await service
      .from("password_reset_requests")
      .update({ reset_sent_at: null })
      .eq("id", resetRequest.id)
      .eq("reset_sent_at", sentAt);
    let restoreMessage = "";
    if (changedAuthEmail) {
      restoreMessage = await restoreEmployeeLoginEmail(profile.id, loginEmail);
    }
    if (clearTimestampError) {
      console.error(
        "Unable to clear failed employee reset timestamp:",
        clearTimestampError,
      );
      restoreMessage +=
        ` The reset timestamp could not be cleared: ${clearTimestampError.message}`;
    }
    return jsonResponse({
      error:
        `The reset email could not be sent: ${emailSendError.message}.${restoreMessage}`,
    }, 500);
  }

  return jsonResponse({
    success: true,
    sent_to: personalEmail,
    sent_at: sentAt,
  });
}

async function dismissEmployeePasswordReset(
  body: Record<string, unknown>,
  administratorId: string,
) {
  const requestId = typeof body.request_id === "string" ? body.request_id : "";
  if (!requestId) {
    return jsonResponse(
      { error: "A password reset request is required." },
      400,
    );
  }

  const { data: resetRequest, error: requestError } = await service
    .from("password_reset_requests")
    .select("id,profile_id")
    .eq("id", requestId)
    .eq("status", "pending")
    .single();
  if (requestError || !resetRequest) {
    return jsonResponse({
      error: requestError
        ? `The password reset request could not be loaded: ${requestError.message}`
        : "The password reset request is no longer pending.",
    }, requestError ? 500 : 404);
  }

  const { data: profile, error: profileError } = await service
    .from("profiles")
    .select("id,personal_email,email,employee_code")
    .eq("id", resetRequest.profile_id)
    .single();
  if (profileError || !profile?.employee_code) {
    return jsonResponse({
      error: profileError
        ? `The employee account could not be loaded: ${profileError.message}`
        : "The employee account could not be found.",
    }, profileError ? 500 : 404);
  }

  const { data: authResult, error: authError } = await service.auth.admin
    .getUserById(profile.id);
  if (authError || !authResult.user) {
    return jsonResponse({
      error: authError
        ? `The employee's sign-in account could not be loaded: ${authError.message}`
        : "The employee's sign-in account could not be found.",
    }, 500);
  }

  const loginEmail =
    `${profile.employee_code.toLowerCase()}@${staffEmailDomain}`;
  const personalEmail = employeePersonalEmail(profile, authResult.user);
  const currentEmail = authResult.user.email?.toLowerCase();
  if (currentEmail !== loginEmail && currentEmail !== personalEmail) {
    return jsonResponse({
      error:
        "The employee's sign-in email does not match their account. Contact support before dismissing this request.",
    }, 409);
  }
  if (currentEmail !== loginEmail) {
    const { error: restoreError } = await service.auth.admin.updateUserById(
      profile.id,
      { email: loginEmail, email_confirm: true },
    );
    if (restoreError) {
      return jsonResponse({
        error:
          `The employee login email could not be restored: ${restoreError.message}`,
      }, 500);
    }
  }

  const { error: dismissError } = await service
    .from("password_reset_requests")
    .update({
      status: "dismissed",
      resolved_at: new Date().toISOString(),
      resolved_by: administratorId,
    })
    .eq("id", resetRequest.id)
    .eq("status", "pending");
  if (dismissError) {
    return jsonResponse({
      error: `The request could not be dismissed: ${dismissError.message}`,
    }, 500);
  }
  return jsonResponse({ success: true });
}

function inviteEmployee(
  email: string,
  fullName: string,
  code: string,
  role: string,
) {
  return service.auth.admin.inviteUserByEmail(email, {
    redirectTo: setupRedirectUrl(),
    data: {
      full_name: fullName,
      employee_code: code,
      employee_role: role,
      personal_email: email,
    },
  });
}

async function findAuthUserByEmail(email: string) {
  for (let page = 1; page <= 100; page += 1) {
    const { data, error } = await service.auth.admin.listUsers({
      page,
      perPage: 1000,
    });
    if (error) throw error;
    const user = data.users.find(
      (candidate) => candidate.email?.toLowerCase() === email.toLowerCase(),
    );
    if (user) return user;
    if (data.users.length < 1000) return null;
  }
  return null;
}

async function savePendingProfile(
  userId: string,
  profile: {
    full_name: string;
    personal_email: string;
    employee_code: string;
    role_id: string;
  },
  inviteSentAt: string | null,
) {
  const { error } = await service.from("profiles").upsert({
    id: userId,
    full_name: profile.full_name,
    email: profile.personal_email,
    personal_email: profile.personal_email,
    employee_code: profile.employee_code,
    role_id: profile.role_id,
    active: false,
    invitation_status: "pending",
    invite_claimed_at: null,
    invite_sent_at: inviteSentAt,
    must_change_password: false,
  }, { onConflict: "id" });
  return error;
}

async function createEmployee(body: Record<string, unknown>) {
  const fullName = typeof body.full_name === "string"
    ? body.full_name.trim()
    : "";
  const email = typeof body.email === "string"
    ? body.email.trim().toLowerCase()
    : "";
  const role = typeof body.role === "string" ? body.role : "";
  if (
    !fullName || fullName.length > 120 ||
    !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || email.length > 254 ||
    !roleLabels[role]
  ) {
    return jsonResponse({
      error: "Enter a valid full name, Gmail address, and employee role.",
    }, 400);
  }

  try {
    setupRedirectUrl();
  } catch (error) {
    return jsonResponse({
      error: error instanceof Error
        ? error.message
        : "The setup URL is invalid.",
    }, 500);
  }

  const { data: roleRecord, error: roleError } = await service
    .from("roles")
    .select("id")
    .eq("name", role)
    .single();
  if (roleError || !roleRecord) {
    return jsonResponse({
      error: roleError
        ? `The selected employee role could not be loaded: ${roleError.message}`
        : "The selected employee role is unavailable.",
    }, 400);
  }

  const { error: profileSchemaError } = await service
    .from("profiles")
    .select(
      "id,personal_email,invitation_status,invite_claimed_at,invite_sent_at",
    )
    .limit(0);
  if (profileSchemaError) {
    console.error(
      "Employee profile migrations are unavailable:",
      profileSchemaError,
    );
    return jsonResponse({
      error:
        `Employee account setup is not ready in the database: ${profileSchemaError.message}. Apply migrations 020_employee_invitations.sql, 021_employee_auth_mailer.sql, and 023_employee_invite_expiry.sql.`,
    }, 500);
  }

  const { data: generatedCode, error: codeError } = await service.rpc(
    "next_employee_code",
    { p_role: role },
  );
  if (codeError || !generatedCode) {
    console.error("Unable to generate an employee code:", codeError);
    return jsonResponse({
      error: codeError
        ? `An employee login code could not be generated: ${codeError.message}`
        : "An employee login code could not be generated.",
    }, 500);
  }

  const { data: existingCode, error: codeCheckError } = await service
    .from("profiles")
    .select("id")
    .ilike("employee_code", generatedCode)
    .maybeSingle();
  if (codeCheckError) {
    return jsonResponse({
      error:
        `The generated employee code could not be checked: ${codeCheckError.message}`,
    }, 500);
  }
  if (existingCode) {
    return jsonResponse({
      error:
        "The employee-code counter is out of date. Apply migration 022_employee_code_collision_guard.sql, then try again.",
    }, 500);
  }

  const { data: invited, error: inviteError } = await inviteEmployee(
    email,
    fullName,
    generatedCode,
    role,
  );
  if (inviteError || !invited.user) {
    console.error("Unable to invite employee:", inviteError);
    return jsonResponse({
      error: inviteError
        ? `The employee account or setup email could not be created: ${inviteError.message}`
        : "The employee account or setup email could not be created.",
    }, 500);
  }

  const { error: profileError } = await service.from("profiles").upsert({
    id: invited.user.id,
    full_name: fullName,
    email,
    personal_email: email,
    employee_code: generatedCode,
    role_id: roleRecord.id,
    active: false,
    invitation_status: "pending",
    invite_claimed_at: null,
    invite_sent_at: new Date().toISOString(),
    must_change_password: false,
  }, { onConflict: "id" });
  if (profileError) {
    const { error: deleteUserError } = await service.auth.admin.deleteUser(
      invited.user.id,
    );
    console.error("Unable to create employee profile:", profileError);
    if (deleteUserError) {
      console.error(
        "Unable to remove the invited user after profile failure:",
        deleteUserError,
      );
    }
    const migrationHint =
      /personal_email|invitation_status|invite_claimed_at|invite_sent_at/i
          .test(profileError.message)
        ? " Apply migrations 020_employee_invitations.sql, 021_employee_auth_mailer.sql, and 023_employee_invite_expiry.sql, then try again."
        : "";
    return jsonResponse(
      {
        error:
          `The employee profile could not be created: ${profileError.message}.${migrationHint}`,
      },
      500,
    );
  }

  return jsonResponse({ success: true });
}

async function resendInvite(body: Record<string, unknown>) {
  const userId = typeof body.user_id === "string" ? body.user_id : "";
  if (!userId) {
    return jsonResponse({ error: "Employee account is required." }, 400);
  }

  const { data: profile, error } = await service
    .from("profiles")
    .select(
      "id,full_name,personal_email,employee_code,role_id,active,invitation_status,roles!inner(name)",
    )
    .eq("id", userId)
    .single();
  if (error || !profile) {
    return jsonResponse({
      error: error
        ? `Employee account could not be loaded: ${error.message}`
        : "Employee account could not be found.",
    }, error ? 500 : 404);
  }
  if (
    profile.active || profile.invitation_status !== "pending" ||
    !profile.personal_email
  ) {
    return jsonResponse({
      error: "A setup email can only be resent to a pending employee account.",
    }, 400);
  }

  try {
    setupRedirectUrl();
  } catch (redirectError) {
    return jsonResponse({
      error: redirectError instanceof Error
        ? redirectError.message
        : "The setup URL is invalid.",
    }, 500);
  }

  const role = relationRoleName(profile.roles);
  if (!role || !roleLabels[role]) {
    return jsonResponse(
      { error: "The employee role could not be loaded." },
      500,
    );
  }

  const { error: deleteUserError } = await service.auth.admin.deleteUser(
    profile.id,
  );
  if (deleteUserError) {
    console.error(
      "Unable to replace the expired employee invitation:",
      deleteUserError,
    );
    return jsonResponse({
      error:
        `The expired invitation could not be replaced: ${deleteUserError.message}`,
    }, 500);
  }
  const { error: deleteProfileError } = await service
    .from("profiles")
    .delete()
    .eq("id", profile.id);
  if (deleteProfileError) {
    console.error(
      "Unable to replace the pending employee profile:",
      deleteProfileError,
    );
    return jsonResponse({
      error:
        `The pending employee account could not be updated: ${deleteProfileError.message}`,
    }, 500);
  }

  const { data: invited, error: inviteError } = await inviteEmployee(
    profile.personal_email,
    profile.full_name,
    profile.employee_code,
    role,
  );
  let replacementUser = invited.user;
  if (
    replacementUser &&
    replacementUser.user_metadata?.employee_code !== profile.employee_code
  ) {
    console.error("Invite returned an unexpected auth user.");
    return jsonResponse({
      error:
        "The replacement invitation returned a different employee code than expected.",
    }, 500);
  }
  if (inviteError || !replacementUser) {
    console.error("Unable to resend employee invitation:", inviteError);
    let restoreFailure = "";
    try {
      const existingUser = await findAuthUserByEmail(profile.personal_email);
      if (
        existingUser &&
        existingUser.user_metadata?.employee_code === profile.employee_code
      ) {
        replacementUser = existingUser;
      } else if (existingUser) {
        throw new Error(
          "The Gmail address is now associated with another account.",
        );
      }
      if (!replacementUser) {
        const { data: restored, error: restoreError } = await service.auth.admin
          .createUser({
            email: profile.personal_email,
            password: `Invite-${randomToken()}-A1!`,
            email_confirm: false,
            user_metadata: {
              full_name: profile.full_name,
              employee_code: profile.employee_code,
              employee_role: role,
              personal_email: profile.personal_email,
            },
          });
        if (restoreError) throw restoreError;
        replacementUser = restored.user;
      }
      if (replacementUser) {
        const restoreProfileError = await savePendingProfile(
          replacementUser.id,
          profile,
          null,
        );
        if (restoreProfileError) throw restoreProfileError;
      }
    } catch (restoreError) {
      console.error(
        "Unable to restore pending employee after resend failure:",
        restoreError,
      );
      restoreFailure = restoreError instanceof Error
        ? ` Pending account restoration also failed: ${restoreError.message}`
        : " Pending account restoration also failed.";
    }
    return jsonResponse({
      error: `${
        inviteError?.message || "The new setup email could not be sent."
      }${restoreFailure}`,
    }, 500);
  }

  const profileSaveError = await savePendingProfile(
    replacementUser.id,
    profile,
    new Date().toISOString(),
  );
  if (profileSaveError) {
    console.error(
      "Unable to save the replacement employee profile:",
      profileSaveError,
    );
    await service.auth.admin.deleteUser(replacementUser.id);
    return jsonResponse({
      error:
        `The replacement employee profile could not be saved: ${profileSaveError.message}`,
    }, 500);
  }

  return jsonResponse({ success: true });
}

async function completeInvite(request: Request, body: Record<string, unknown>) {
  const validation = await validatePendingInvite(request);
  if ("error" in validation) {
    return jsonResponse({ error: validation.error }, validation.status);
  }
  const { user, profile } = validation;
  const password = typeof body.password === "string" ? body.password : "";
  if (
    password.length < 8 || password.length > 128 || !/[A-Z]/.test(password) ||
    !/[0-9]/.test(password) || !/[^A-Za-z0-9]/.test(password)
  ) {
    return jsonResponse({
      error:
        "Use 8–128 characters with an uppercase letter, a number, and a special character.",
    }, 400);
  }

  const { data: claimed, error: claimError } = await service.rpc(
    "claim_employee_activation",
    { p_profile_id: user.id },
  );
  if (claimError || !claimed) {
    return jsonResponse({
      error:
        "Account setup is already in progress. Ask your administrator to resend the setup email if it does not finish.",
    }, 409);
  }

  const loginEmail =
    `${profile.employee_code.toLowerCase()}@${staffEmailDomain}`;
  const { error: authUpdateError } = await service.auth.admin.updateUserById(
    user.id,
    {
      email: loginEmail,
      password,
      email_confirm: true,
    },
  );
  if (authUpdateError) {
    await service.rpc("release_employee_activation", {
      p_profile_id: user.id,
    });
    console.error("Unable to finish employee account setup:", authUpdateError);
    return jsonResponse({
      error:
        "The password could not be saved. Ask your administrator to resend the setup email.",
    }, 500);
  }

  const { data: activated, error: activationError } = await service.rpc(
    "activate_employee_account",
    { p_profile_id: user.id, p_email: loginEmail },
  );
  if (activationError || !activated) {
    const { error: restoreError } = await service.auth.admin.updateUserById(
      user.id,
      { email: profile.personal_email, email_confirm: true },
    );
    if (restoreError) {
      console.error("Unable to restore pending employee email:", restoreError);
    }
    await service.rpc("release_employee_activation", {
      p_profile_id: user.id,
    });
    console.error("Unable to activate employee account:", activationError);
    return jsonResponse({
      error:
        "The employee account could not be activated. Ask your administrator to resend the setup email.",
    }, 500);
  }

  return jsonResponse({ success: true });
}

async function completeEmployeePasswordReset(
  request: Request,
  body: Record<string, unknown>,
) {
  const validation = await validatePendingPasswordReset(request);
  if ("error" in validation) {
    return jsonResponse({ error: validation.error }, validation.status);
  }

  const password = typeof body.password === "string" ? body.password : "";
  if (
    password.length < 8 || password.length > 128 || !/[A-Z]/.test(password) ||
    !/[0-9]/.test(password) || !/[^A-Za-z0-9]/.test(password)
  ) {
    return jsonResponse({
      error:
        "Use 8–128 characters with an uppercase letter, a number, and a special character.",
    }, 400);
  }

  const loginEmail =
    `${validation.profile.employee_code.toLowerCase()}@${staffEmailDomain}`;
  const { error: authUpdateError } = await service.auth.admin.updateUserById(
    validation.user.id,
    {
      email: loginEmail,
      password,
      email_confirm: true,
    },
  );
  if (authUpdateError) {
    console.error(
      "Unable to complete employee password reset:",
      authUpdateError,
    );
    return jsonResponse({
      error:
        "The password could not be updated. Ask the administrator to send a new reset link.",
    }, 500);
  }

  const { error: requestDeleteError } = await service
    .from("password_reset_requests")
    .delete()
    .eq("profile_id", validation.profile.id)
    .eq("status", "pending");
  if (requestDeleteError) {
    console.error(
      "Unable to remove the completed employee password reset request:",
      requestDeleteError,
    );
    return jsonResponse({
      success: true,
      password_updated: true,
      employee_code: validation.profile.employee_code,
      login_email: loginEmail,
      warning:
        "Your password was changed, but the reset request could not be removed. Ask the administrator to dismiss it.",
    });
  }

  return jsonResponse({
    success: true,
    password_updated: true,
    employee_code: validation.profile.employee_code,
    login_email: loginEmail,
  });
}

Deno.serve(async (request: Request) => {
  if (request.method === "OPTIONS") {
    return new Response("ok", { headers: corsHeaders });
  }
  if (request.method !== "POST") {
    return jsonResponse({ error: "Method not allowed." }, 405);
  }

  let body: Record<string, unknown>;
  try {
    body = await request.json();
  } catch {
    return jsonResponse({ error: "Invalid request body." }, 400);
  }

  const action = body.action;
  if (action === "validate") {
    const validation = await validatePendingInvite(request);
    if ("error" in validation) {
      return jsonResponse({ error: validation.error }, validation.status);
    }
    return jsonResponse({ success: true });
  }
  if (action === "complete") return await completeInvite(request, body);
  if (action === "validate-password-reset") {
    const validation = await validatePendingPasswordReset(request);
    if ("error" in validation) {
      return jsonResponse({ error: validation.error }, validation.status);
    }
    return jsonResponse({ success: true });
  }
  if (action === "complete-password-reset") {
    return await completeEmployeePasswordReset(request, body);
  }

  const administrator = await requireAdministrator(request);
  if (!administrator) {
    return jsonResponse({ error: "Administrator access is required." }, 403);
  }
  if (action === "create") {
    return await createEmployee(body);
  }
  if (action === "resend") return await resendInvite(body);
  if (action === "send-password-reset") {
    return await sendEmployeePasswordReset(body);
  }
  if (action === "dismiss-password-reset") {
    return await dismissEmployeePasswordReset(body, administrator.id);
  }
  return jsonResponse({ error: "Unknown invitation action." }, 400);
});
