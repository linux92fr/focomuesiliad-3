import { createClient } from "@supabase/supabase-js";

const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

const json = (data: unknown, status = 200) =>
  new Response(JSON.stringify(data), {
    status,
    headers: { ...CORS, "Content-Type": "application/json" },
  });

async function sha256(value: string): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(value));
  return Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, "0")).join("");
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: CORS });
  if (req.method !== "POST") return json({ error: "Méthode non autorisée" }, 405);

  try {
    const payload = await req.json();
    const token = payload?.token;
    if (typeof token !== "string" || !/^[a-f0-9]{64}$/.test(token)) {
      return json({ success: false, message: "Ce lien est invalide ou a expiré." }, 400);
    }

    const supabaseUrl = Deno.env.get("SUPABASE_URL");
    const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
    if (!supabaseUrl || !serviceKey) {
      console.error("Missing Supabase configuration for newsletter confirmation.");
      return json({ success: false, message: "Une erreur est survenue. Veuillez réessayer." }, 500);
    }

    const admin = createClient(supabaseUrl, serviceKey, {
      auth: { persistSession: false, autoRefreshToken: false },
    });

    const tokenHash = await sha256(token);
    const { data, error } = await admin.rpc("confirm_newsletter_resubscription", {
      p_token_hash: tokenHash,
    });

    if (error) {
      console.error("Newsletter resubscription confirmation failed:", error.message);
      return json({ success: false, message: "Une erreur est survenue. Veuillez réessayer." }, 500);
    }

    if (data !== true) {
      return json({ success: false, message: "Ce lien est invalide, expiré ou déjà utilisé." }, 400);
    }

    return json({ success: true, message: "Votre réinscription à la newsletter est confirmée." });
  } catch (error) {
    console.error("Newsletter resubscription confirmation failed:", error);
    return json({ success: false, message: "Une erreur est survenue. Veuillez réessayer." }, 500);
  }
});
