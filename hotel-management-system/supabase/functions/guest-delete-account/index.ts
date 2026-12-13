import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers":
    "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

const supabaseUrl = Deno.env.get("SUPABASE_URL")!;
const serviceRoleKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
const service = createClient(supabaseUrl, serviceRoleKey, {
  auth: { autoRefreshToken: false, persistSession: false },
});

function jsonResponse(body: Record<string, unknown>, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, "Content-Type": "application/json" },
  });
}

function relationRoleName(
  roles: { name: string } | { name: string }[] | null | undefined,
) {
  return Array.isArray(roles) ? roles[0]?.name : roles?.name;
}

async function deleteGuestAccount(request: Request) {
  const authorization = request.headers.get("Authorization");
  if (!authorization?.startsWith("Bearer ")) {
    return jsonResponse(
      { error: "Please sign in to delete your account." },
      401,
    );
  }

  const { data: { user }, error: userError } = await service.auth.getUser(
    authorization.slice(7),
  );
  if (userError || !user) {
    return jsonResponse({
      error: "Your session is invalid. Please sign in again.",
    }, 401);
  }

  const { data: profile, error: profileError } = await service
    .from("profiles")
    .select("active,roles!inner(name)")
    .eq("id", user.id)
    .single();
  if (
    profileError || !profile?.active ||
    relationRoleName(profile.roles) !== "guest"
  ) {
    return jsonResponse({
      error: "Only an active guest account can be deleted.",
    }, 403);
  }

  const { data: guest, error: guestError } = await service
    .from("guests")
    .select("id,full_name,email,phone,address,user_id,profile_id")
    .or(`user_id.eq.${user.id},profile_id.eq.${user.id}`)
    .limit(1)
    .maybeSingle();
  if (guestError) {
    console.error("Unable to find the guest account record:", guestError);
    return jsonResponse({
      error: "The guest record could not be prepared for deletion.",
    }, 500);
  }

  if (guest) {
    const { error: anonymizeError } = await service
      .from("guests")
      .update({
        full_name: "Deleted Guest",
        email: `deleted-${user.id}@deleted.invalid`,
        phone: null,
        address: null,
        user_id: null,
        profile_id: null,
      })
      .eq("id", guest.id);
    if (anonymizeError) {
      console.error(
        "Unable to anonymize the guest account record:",
        anonymizeError,
      );
      return jsonResponse({
        error:
          "Your account could not be prepared for deletion. Please try again.",
      }, 500);
    }

    const { error: deleteError } = await service.auth.admin.deleteUser(user.id);
    if (deleteError) {
      const { error: restoreError } = await service
        .from("guests")
        .update({
          full_name: guest.full_name,
          email: guest.email,
          phone: guest.phone,
          address: guest.address,
          user_id: guest.user_id,
          profile_id: guest.profile_id,
        })
        .eq("id", guest.id);
      console.error("Unable to delete the guest auth user:", deleteError);
      if (restoreError) {
        console.error(
          "Unable to restore the guest record after deletion failed:",
          restoreError,
        );
      }
      return jsonResponse({
        error: restoreError
          ? "Your account could not be deleted. Contact the administrator for help."
          : "Your account could not be deleted. Please try again.",
      }, 500);
    }
  } else {
    const { error: deleteError } = await service.auth.admin.deleteUser(user.id);
    if (deleteError) {
      console.error("Unable to delete the guest auth user:", deleteError);
      return jsonResponse({
        error: "Your account could not be deleted. Please try again.",
      }, 500);
    }
  }

  return jsonResponse({ success: true });
}

Deno.serve(async (request: Request) => {
  if (request.method === "OPTIONS") {
    return new Response("ok", { headers: corsHeaders });
  }
  if (request.method !== "POST") {
    return jsonResponse({ error: "Method not allowed." }, 405);
  }
  return await deleteGuestAccount(request);
});
