import { createClient } from "@supabase/supabase-js";
import { handleDeleteUser, isAuthUserNotFoundError } from "./handler.ts";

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

function isRetryableTimeoutError(err: unknown): boolean {
  if (!err || typeof err !== "object") return false;
  const e = err as { name?: string; status?: number; message?: string };
  if (
    e.name === "AbortError" ||
    e.name === "TimeoutError" ||
    e.name === "AuthRetryableFetchError" ||
    e.status === 0
  ) {
    return true;
  }
  const msg = typeof e.message === "string" ? e.message.toLowerCase() : "";
  return (
    msg.includes("timeout") ||
    msg.includes("timed out") ||
    msg.includes("network") ||
    msg.includes("fetch failed") ||
    msg.includes("etimedout")
  );
}

function fetchWithTimeout(timeoutMs: number): typeof fetch {
  return (input, init) => {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    if (init?.signal) {
      init.signal.addEventListener("abort", () => controller.abort(), {
        once: true,
      });
    }
    return fetch(input, { ...init, signal: controller.signal }).finally(() =>
      clearTimeout(timer)
    );
  };
}

Deno.serve(async (req) => {
  const supabaseUrl = Deno.env.get("SUPABASE_URL") ?? "";
  const anonKey = Deno.env.get("SUPABASE_ANON_KEY") ?? "";
  const serviceRoleKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? "";
  if (!supabaseUrl || !anonKey || !serviceRoleKey) {
    return new Response(
      JSON.stringify({ error: "Configuration serveur incomplète" }),
      { status: 503, headers: { "Content-Type": "application/json" } },
    );
  }

  const callerClient = createClient(supabaseUrl, anonKey, {
    auth: { persistSession: false, autoRefreshToken: false },
    global: { fetch: fetchWithTimeout(10_000) },
  });
  const adminClient = createClient(supabaseUrl, serviceRoleKey, {
    auth: { persistSession: false, autoRefreshToken: false },
    global: { fetch: fetchWithTimeout(25_000) },
  });

  return await handleDeleteUser(req, {
    allowedOrigins: getAllowedOrigins(),
    getCaller: async (token) => {
      const { data, error } = await callerClient.auth.getUser(token);
      if (error || !data.user) return null;
      return { id: data.user.id };
    },
    getUserRoles: async (userId) => {
      const { data, error } = await adminClient
        .from("user_roles")
        .select("role")
        .eq("user_id", userId);
      if (error) return null;
      return (data ?? []).map((r) => String(r.role));
    },
    countOtherAdmins: async (excludeUserId) => {
      const { count, error } = await adminClient
        .from("user_roles")
        .select("user_id", { count: "exact", head: true })
        .eq("role", "admin")
        .neq("user_id", excludeUserId);
      if (error) return null;
      return count ?? 0;
    },
    hasBlockingReferences: async (userId) => {
      const { count: sendsCount, error: sendsErr } = await adminClient
        .from("newsletter_sends")
        .select("id", { count: "exact", head: true })
        .eq("sent_by", userId);
      if (sendsErr) {
        return "Impossible de vérifier les dépendances newsletter.";
      }
      if ((sendsCount ?? 0) > 0) {
        return "Ce compte est référencé par l'historique des newsletters et ne peut pas être supprimé.";
      }

      const { count: popupsCount, error: popupsErr } = await adminClient
        .from("popups")
        .select("id", { count: "exact", head: true })
        .eq("created_by", userId);
      if (popupsErr) {
        return "Impossible de vérifier les dépendances popups.";
      }
      if ((popupsCount ?? 0) > 0) {
        return "Ce compte est référencé par des popups et ne peut pas être supprimé.";
      }

      const { count: bannersCount, error: bannersErr } = await adminClient
        .from("flash_banners")
        .select("id", { count: "exact", head: true })
        .eq("created_by", userId);
      if (bannersErr) {
        return "Impossible de vérifier les dépendances bannières flash.";
      }
      if ((bannersCount ?? 0) > 0) {
        return "Ce compte est référencé par des bannières flash et ne peut pas être supprimé.";
      }

      return null;
    },
    listStorageFolderPage: async (bucket, folder, offset, limit) => {
      const { data, error } = await adminClient.storage
        .from(bucket)
        .list(folder, { limit, offset });
      if (error) return { entries: [], error: error.message };
      const entries = (data ?? []).map((item) => ({
        name: String(item.name ?? ""),
        id: item.id ?? null,
      }));
      return { entries };
    },
    removeBucketPaths: async (bucket, paths) => {
      const { error } = await adminClient.storage.from(bucket).remove(paths);
      return error ? { error: error.message } : {};
    },
    reserveUserDeletion: async (callerId, targetUserId) => {
      const { data, error } = await adminClient.rpc(
        "reserve_admin_user_deletion",
        {
          p_caller_id: callerId,
          p_target_user_id: targetUserId,
          p_ttl_seconds: 120,
        },
      );
      if (error || typeof data !== "string") {
        const msg = error?.message ?? "Réservation de suppression refusée.";
        if (msg.startsWith("RECONCILE_REQUIRED:")) {
          return {
            ok: false,
            reconcileRequired: true,
            status: 409,
            error: msg,
          };
        }
        const status = error?.code === "42501" ? 403 : 409;
        return { ok: false, status, error: msg };
      }
      return { ok: true, reservationToken: data };
    },
    markAuthCallStarted: async (targetUserId, reservationToken) => {
      const { error } = await adminClient.rpc(
        "mark_admin_deletion_auth_started",
        {
          p_target_user_id: targetUserId,
          p_reservation_token: reservationToken,
        },
      );
      if (error) {
        return { ok: false, error: error.message };
      }
      return { ok: true };
    },
    markOutcomeUnknown: async (targetUserId, reservationToken) => {
      const { error } = await adminClient.rpc(
        "mark_admin_deletion_outcome_unknown",
        {
          p_target_user_id: targetUserId,
          p_reservation_token: reservationToken,
        },
      );
      if (error) {
        console.error(
          "[delete-user] markOutcomeUnknown failed:",
          error.message,
        );
      }
    },
    finalizeUserDeletion: async (targetUserId, reservationToken) => {
      const { error } = await adminClient.rpc(
        "finalize_admin_user_deletion",
        {
          p_target_user_id: targetUserId,
          p_reservation_token: reservationToken,
        },
      );
      if (error) {
        console.error("[delete-user] finalize failed:", error.message);
        return { ok: false, error: error.message };
      }
      return { ok: true };
    },
    releaseUserDeletion: async (targetUserId, reservationToken) => {
      const { error } = await adminClient.rpc(
        "release_admin_user_deletion",
        {
          p_target_user_id: targetUserId,
          p_reservation_token: reservationToken,
        },
      );
      if (error) {
        console.error("[delete-user] release failed:", error.message);
      }
    },
    reconcileUserDeletion: async (callerId, targetUserId, authStillExists) => {
      const { data, error } = await adminClient.rpc(
        "reconcile_admin_user_deletion",
        {
          p_caller_id: callerId,
          p_target_user_id: targetUserId,
          p_auth_still_exists: authStillExists,
        },
      );
      if (error) {
        return { ok: false, error: error.message };
      }
      return { ok: true, outcome: typeof data === "string" ? data : undefined };
    },
    deleteAuthUser: async (userId) => {
      try {
        const { error } = await adminClient.auth.admin.deleteUser(userId);
        if (!error) return { status: "deleted" };
        if (isAuthUserNotFoundError(error)) {
          return { status: "already_deleted" };
        }
        if (isRetryableTimeoutError(error)) {
          return { status: "timeout_unknown", error: error.message };
        }
        console.error("[delete-user] deleteUser failed:", error.message);
        return { status: "failed", error: error.message };
      } catch (err) {
        if (isRetryableTimeoutError(err)) {
          return {
            status: "timeout_unknown",
            error: err instanceof Error ? err.message : "timeout",
          };
        }
        return {
          status: "failed",
          error: err instanceof Error ? err.message : "deleteUser error",
        };
      }
    },
    checkAuthUserExists: async (userId) => {
      try {
        const { data, error } = await adminClient.auth.admin.getUserById(
          userId,
        );
        if (!error && data?.user) return true;
        if (error && isAuthUserNotFoundError(error)) return false;
        return null;
      } catch {
        return null;
      }
    },
  });
});
