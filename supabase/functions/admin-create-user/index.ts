import { createClient } from "@supabase/supabase-js";

const EMAIL_REGEX =
  /^[a-z0-9._%+-]{1,64}@[a-z0-9-]{1,63}(?:\.[a-z0-9-]{1,63})+$/i;
const ALLOWED_USER_ROLES = new Set([
  "admin",
  "redacteur",
  "representant",
  "secretaire",
  "tresorier",
  "adherent",
  "gestionnaire_documents",
  "gestionnaire_formation",
  "utilisateur_ia",
]);

const DEFAULT_ALLOWED_ORIGINS = [
  "https://focomues-iliad.fr",
  "https://www.focomues-iliad.fr",
  "https://focomuesiliad-3-a9bf9.kinsta.page",
  "http://localhost:3000",
  "http://localhost:5173",
  "http://localhost:8080",
  "http://127.0.0.1:3000",
  "http://127.0.0.1:5173",
  "http://127.0.0.1:8080",
];

function getAllowedOrigins(): string[] {
  const extra = Deno.env.get("ALLOWED_ORIGINS") ??
    Deno.env.get("ALLOWED_ORIGIN") ?? "";
  const set = new Set<string>(DEFAULT_ALLOWED_ORIGINS);
  for (const part of extra.split(",")) {
    const trimmed = part.trim();
    if (!trimmed || trimmed === "*") continue;
    try {
      const u = new URL(trimmed);
      if (u.protocol === "https:" || u.protocol === "http:") set.add(u.origin);
    } catch {
      // ignore invalid origin
    }
  }
  return Array.from(set);
}

function buildCorsHeaders(
  origin: string | null,
  allowed: string[],
): Record<string, string> {
  const headers: Record<string, string> = {
    "Access-Control-Allow-Methods": "POST, OPTIONS",
    "Access-Control-Allow-Headers":
      "Content-Type, Authorization, apikey, x-client-info",
    Vary: "Origin",
  };
  if (origin) {
    try {
      const parsed = new URL(origin).origin;
      if (allowed.includes(parsed)) {
        headers["Access-Control-Allow-Origin"] = parsed;
      }
    } catch {
      // ignore
    }
  }
  return headers;
}

Deno.serve(async (req) => {
  const allowedOrigins = getAllowedOrigins();
  const origin = req.headers.get("Origin");
  const corsHeaders = buildCorsHeaders(origin, allowedOrigins);
  const originAllowed = !origin ||
    Boolean(corsHeaders["Access-Control-Allow-Origin"]);

  const json = (body: unknown, status = 200) =>
    new Response(JSON.stringify(body), {
      status,
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });

  if (req.method === "OPTIONS") {
    if (!originAllowed) {
      return new Response("Forbidden", { status: 403, headers: corsHeaders });
    }
    return new Response("ok", { status: 200, headers: corsHeaders });
  }
  if (req.method !== "POST") {
    return json({ error: "Méthode non autorisée" }, 405);
  }
  if (!originAllowed) return json({ error: "Origine non autorisée" }, 403);

  const supabaseUrl = Deno.env.get("SUPABASE_URL") ?? "";
  const anonKey = Deno.env.get("SUPABASE_ANON_KEY") ?? "";
  const serviceRoleKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? "";
  if (!supabaseUrl || !anonKey || !serviceRoleKey) {
    return json({ error: "Configuration serveur incomplète" }, 503);
  }

  const authHeader = req.headers.get("Authorization") ?? "";
  if (!authHeader.startsWith("Bearer ")) {
    return json({ error: "Non authentifié" }, 401);
  }
  const token = authHeader.slice(7).trim();
  if (!token) return json({ error: "Non authentifié" }, 401);

  const callerClient = createClient(supabaseUrl, anonKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
  const { data: { user: caller }, error: callerError } = await callerClient.auth
    .getUser(token);
  if (callerError || !caller) return json({ error: "Non authentifié" }, 401);

  const adminClient = createClient(supabaseUrl, serviceRoleKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });

  const { data: callerRoles, error: callerRolesError } = await adminClient
    .from("user_roles")
    .select("role")
    .eq("user_id", caller.id);
  if (callerRolesError) {
    return json({ error: "Vérification des droits indisponible" }, 503);
  }
  const isAdmin = (callerRoles ?? []).some((r) => r.role === "admin");
  if (!isAdmin) {
    return json({ error: "Accès réservé aux administrateurs" }, 403);
  }

  try {
    const body = await req.json();
    const email = typeof body?.email === "string"
      ? body.email.trim().toLowerCase()
      : "";
    const password = typeof body?.password === "string" ? body.password : "";
    const firstName = typeof body?.firstName === "string"
      ? body.firstName.trim().slice(0, 80)
      : "";
    const lastName = typeof body?.lastName === "string"
      ? body.lastName.trim().slice(0, 80)
      : "";
    const requestedRole = typeof body?.role === "string"
      ? body.role.trim()
      : "adherent";

    if (!EMAIL_REGEX.test(email) || email.length > 254) {
      return json({ error: "Adresse email invalide" }, 400);
    }
    if (password.length < 12 || password.length > 128) {
      return json({
        error: "Le mot de passe doit contenir entre 12 et 128 caractères",
      }, 400);
    }
    if (!ALLOWED_USER_ROLES.has(requestedRole)) {
      return json({ error: "Rôle demandé invalide" }, 400);
    }

    const { data, error } = await adminClient.auth.admin.createUser({
      email,
      password,
      email_confirm: true,
      user_metadata: { display_name: `${firstName} ${lastName}`.trim() },
    });
    if (error || !data.user) {
      console.error("[admin-create-user] createUser failed:", error?.message);
      return json({ error: "Création du compte impossible" }, 400);
    }
    const userId = data.user.id;

    if (firstName || lastName) {
      await adminClient
        .from("profiles")
        .update({ first_name: firstName || null, last_name: lastName || null })
        .eq("id", userId);
    }

    const { error: roleInsertError } = await adminClient.from("user_roles")
      .insert({
        user_id: userId,
        role: requestedRole,
        assigned_by: caller.id,
      });
    if (roleInsertError) {
      console.error(
        "[admin-create-user] role insert failed:",
        roleInsertError.message,
      );
      await adminClient.auth.admin.deleteUser(userId).catch(() => {});
      return json(
        { error: "Impossible d'attribuer le rôle au nouveau compte" },
        500,
      );
    }

    let emailSent = false;
    let emailWarning: string | undefined;
    try {
      const credentialsResp = await fetch(
        `${supabaseUrl}/functions/v1/send-user-credentials`,
        {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            Authorization: `Bearer ${serviceRoleKey}`,
          },
          body: JSON.stringify({
            email,
            firstName,
            lastName,
            role: requestedRole,
          }),
          signal: AbortSignal.timeout(15_000),
        },
      );
      if (!credentialsResp.ok) {
        console.error(
          "[admin-create-user] send-user-credentials failed:",
          credentialsResp.status,
        );
        emailWarning =
          "Le compte a été créé, mais l'envoi de l'e-mail d'accès a échoué.";
      } else {
        const credPayload = await credentialsResp.json().catch(() => null);
        if (credPayload && credPayload.success === true) {
          emailSent = true;
        } else {
          emailWarning =
            "Le compte a été créé, mais la réponse d'envoi d'e-mail est invalide.";
        }
      }
    } catch (emailErr) {
      console.error(
        "[admin-create-user] send-user-credentials call error:",
        emailErr,
      );
      emailWarning =
        "Le compte a été créé, mais le service d'envoi d'e-mail est indisponible.";
    }

    return json({
      success: true,
      userId,
      email,
      emailSent,
      ...(emailWarning ? { emailWarning } : {}),
    });
  } catch (err) {
    console.error("[admin-create-user] unexpected error:", err);
    return json({ error: "Erreur interne du serveur" }, 500);
  }
});
