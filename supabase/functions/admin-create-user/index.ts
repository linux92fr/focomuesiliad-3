import { createClient } from "@supabase/supabase-js";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type, Authorization",
};

// Keep this list aligned with the public.user_role enum.
const ALLOWED_ROLES = [
  "admin",
  "representant",
  "adherent",
  "public",
  "redacteur",
  "tresorier",
  "secretaire",
  "visio",
  "gestionnaire_documents",
  "utilisateur_ia",
  "gestionnaire_formation",
] as const;

type AllowedRole = typeof ALLOWED_ROLES[number];

function jsonResponse(body: Record<string, unknown>, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, "Content-Type": "application/json" },
  });
}

// Supabase exposes new API keys to Edge Functions as JSON dictionaries.
// Keep legacy environment variables as a temporary compatibility fallback.
function readDefaultApiKey(dictionaryName: string): string | undefined {
  const raw = Deno.env.get(dictionaryName);
  if (!raw) return undefined;
  try {
    const parsed: unknown = JSON.parse(raw);
    if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
      const key = (parsed as Record<string, unknown>).default;
      return typeof key === "string" && key.length > 0 ? key : undefined;
    }
  } catch (error) {
    console.error(`Invalid ${dictionaryName} environment format`, error);
  }
  return undefined;
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") {
    return new Response("ok", { headers: corsHeaders });
  }
  if (req.method !== "POST") {
    return jsonResponse({ error: "Méthode non autorisée" }, 405);
  }

  const supabaseUrl = Deno.env.get("SUPABASE_URL");
  const publishableKey =
    readDefaultApiKey("SUPABASE_PUBLISHABLE_KEYS") ??
    Deno.env.get("SUPABASE_ANON_KEY");
  const secretKey =
    readDefaultApiKey("SUPABASE_SECRET_KEYS") ??
    Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  if (!supabaseUrl || !publishableKey || !secretKey) {
    console.error("Configuration Supabase incomplète pour admin-create-user");
    return jsonResponse({ error: "Service temporairement indisponible" }, 500);
  }

  // Authentifier explicitement l'appelant, même si le gateway vérifie aussi le JWT.
  const authHeader = req.headers.get("Authorization") ?? "";
  const bearerMatch = authHeader.match(/^Bearer\s+(.+)$/i);
  if (!bearerMatch) return jsonResponse({ error: "Non authentifié" }, 401);

  const callerClient = createClient(supabaseUrl, publishableKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
  const { data: { user: caller }, error: callerError } =
    await callerClient.auth.getUser(bearerMatch[1]);
  if (callerError || !caller) {
    return jsonResponse({ error: "Non authentifié" }, 401);
  }

  const adminClient = createClient(supabaseUrl, secretKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });

  const { data: callerRoles, error: rolesError } = await adminClient
    .from("user_roles")
    .select("role")
    .eq("user_id", caller.id);
  if (rolesError) {
    console.error("Impossible de vérifier le rôle de l'appelant:", rolesError);
    return jsonResponse({ error: "Vérification des droits impossible" }, 500);
  }
  if (!(callerRoles ?? []).some((r) => r.role === "admin")) {
    return jsonResponse({ error: "Accès réservé aux administrateurs" }, 403);
  }

  try {
    const payload = await req.json();
    if (!payload || typeof payload !== "object" || Array.isArray(payload)) {
      return jsonResponse({ error: "Corps de requête invalide" }, 400);
    }

    const { email, password, firstName, lastName } = payload;
    const requestedRole = payload.role ?? "adherent";

    if (typeof email !== "string" || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim()) ||
        email.trim().length > 254) {
      return jsonResponse({ error: "Adresse email invalide" }, 400);
    }
    if (typeof password !== "string" || password.length < 6 || password.length > 128) {
      return jsonResponse({ error: "Mot de passe invalide (6 à 128 caractères requis)" }, 400);
    }
    if (firstName !== undefined && firstName !== null &&
        (typeof firstName !== "string" || firstName.length > 100)) {
      return jsonResponse({ error: "Prénom invalide" }, 400);
    }
    if (lastName !== undefined && lastName !== null &&
        (typeof lastName !== "string" || lastName.length > 100)) {
      return jsonResponse({ error: "Nom invalide" }, 400);
    }
    if (typeof requestedRole !== "string" ||
        !ALLOWED_ROLES.includes(requestedRole as AllowedRole)) {
      return jsonResponse({ error: "Rôle non autorisé" }, 400);
    }

    const normalizedEmail = email.trim().toLowerCase();
    const cleanFirstName = typeof firstName === "string" ? firstName.trim() : "";
    const cleanLastName = typeof lastName === "string" ? lastName.trim() : "";
    const assignedRole = requestedRole as AllowedRole;

    const { data, error: createError } = await adminClient.auth.admin.createUser({
      email: normalizedEmail,
      password,
      email_confirm: true,
      user_metadata: {
        display_name: `${cleanFirstName} ${cleanLastName}`.trim(),
      },
    });
    if (createError || !data.user) {
      console.error("Échec de création du compte:", createError);
      return jsonResponse({ error: createError?.message ?? "Création du compte impossible" }, 400);
    }

    const userId = data.user.id;

    // Si une étape de persistance échoue, supprimer le compte créé pour éviter
    // de laisser un utilisateur sans profil ou sans rôle.
    if (cleanFirstName || cleanLastName) {
      const { error: profileError } = await adminClient
        .from("profiles")
        .update({
          first_name: cleanFirstName || null,
          last_name: cleanLastName || null,
        })
        .eq("id", userId);
      if (profileError) {
        console.error("Échec de mise à jour du profil:", profileError);
        const { error: rollbackError } = await adminClient.auth.admin.deleteUser(userId);
        if (rollbackError) console.error("Échec du rollback du compte:", rollbackError);
        return jsonResponse({ error: "Mise à jour du profil impossible; création annulée" }, 500);
      }
    }

    const { error: roleError } = await adminClient.from("user_roles").insert({
      user_id: userId,
      role: assignedRole,
      assigned_by: caller.id,
    });
    if (roleError) {
      console.error("Échec d'attribution du rôle:", roleError);
      const { error: rollbackError } = await adminClient.auth.admin.deleteUser(userId);
      if (rollbackError) console.error("Échec du rollback du compte:", rollbackError);
      return jsonResponse({ error: "Attribution du rôle impossible; création annulée" }, 500);
    }

    // Le secret API n'est pas un JWT : l'envoyer dans apikey, pas dans Authorization.
    // La fonction cible peut être déployée hors du dépôt ; conserver l'appel.
    let credentialsEmailSent = false;
    try {
      const credentialsResp = await fetch(
        `${supabaseUrl}/functions/v1/send-user-credentials`,
        {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            apikey: secretKey,
          },
          body: JSON.stringify({
            email: normalizedEmail,
            firstName: cleanFirstName,
            lastName: cleanLastName,
            role: assignedRole,
          }),
        },
      );
      credentialsEmailSent = credentialsResp.ok;
      if (!credentialsResp.ok) {
        console.error(
          "send-user-credentials failed:",
          credentialsResp.status,
          (await credentialsResp.text()).slice(0, 1000),
        );
      }
    } catch (emailErr) {
      console.error("send-user-credentials call error:", emailErr);
    }

    return jsonResponse({
      success: true,
      userId,
      email: normalizedEmail,
      credentialsEmailSent,
    });
  } catch (err) {
    console.error("Erreur admin-create-user:", err);
    return jsonResponse({ error: "Requête invalide ou erreur interne" }, 500);
  }
});
