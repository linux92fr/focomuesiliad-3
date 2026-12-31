import "@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "@supabase/supabase-js";
import {
  createInMemoryAccessRateLimiter,
  type EmbedPvDeps,
  handleEmbedPvRequest,
  normalizeAllowedOrigins,
  type PvChunkInsert,
  type PvSearchRow,
} from "./handler.ts";

function getEnv(name: string): string {
  return (Deno.env.get(name) ?? "").trim();
}

const supabase = createClient(
  getEnv("SUPABASE_URL"),
  getEnv("SUPABASE_SERVICE_ROLE_KEY"),
  { auth: { persistSession: false, autoRefreshToken: false } },
);

const sharedRateLimiter = createInMemoryAccessRateLimiter();

function createRuntimeDeps(): EmbedPvDeps {
  const allowedOrigins = normalizeAllowedOrigins(
    Deno.env.get("ALLOWED_ORIGINS") ?? Deno.env.get("ALLOWED_ORIGIN"),
  );
  const hmacSecret = getEnv("PV_ACCESS_HMAC_SECRET");
  const rejectLegacySha256 = getEnv("PV_REJECT_LEGACY_HASH").toLowerCase() === "true";

  return {
    allowedOrigins,
    hmacSecret,
    rejectLegacySha256,
    rateLimiter: sharedRateLimiter,

    async getCaller(authHeader: string) {
      if (!authHeader.startsWith("Bearer ")) return null;
      const token = authHeader.slice(7).trim();
      if (!token) return null;
      const anon = createClient(getEnv("SUPABASE_URL"), getEnv("SUPABASE_ANON_KEY"));
      const { data, error } = await anon.auth.getUser(token);
      if (error || !data?.user?.id) return null;
      return { id: data.user.id };
    },

    async getUserRoles(userId: string) {
      const { data, error } = await supabase
        .from("user_roles")
        .select("role")
        .eq("user_id", userId);
      if (error || !Array.isArray(data)) return [];
      return data
        .map((r) => r.role)
        .filter((role): role is string => typeof role === "string");
    },

    async getStoredCodeHash() {
      const { data, error } = await supabase
        .from("pv_access")
        .select("code_hash")
        .eq("id", 1)
        .maybeSingle();
      if (error || typeof data?.code_hash !== "string") return null;
      return data.code_hash;
    },

    async setStoredCodeHash(codeHash: string) {
      const { error } = await supabase
        .from("pv_access")
        .upsert({ id: 1, code_hash: codeHash, updated_at: new Date().toISOString() });
      if (error) {
        console.error("[embed-pv] setStoredCodeHash failed:", error.message);
        return { ok: false };
      }
      return { ok: true };
    },

    async isIndexedDocument(filename: string) {
      const { data, error } = await supabase
        .from("pv_documents")
        .select("filename")
        .eq("filename", filename)
        .limit(1)
        .maybeSingle();
      if (error) {
        console.error("[embed-pv] isIndexedDocument failed:", error.message);
        return { ok: false, found: false };
      }
      return { ok: true, found: Boolean(data?.filename) };
    },

    async createSignedUrl(filename: string, expiresInSeconds: number) {
      const { data, error } = await supabase.storage
        .from("pv-documents")
        .createSignedUrl(filename, expiresInSeconds);
      if (error || !data?.signedUrl) {
        console.error("[embed-pv] createSignedUrl failed:", error?.message ?? "missing url");
        return { ok: false };
      }
      return { ok: true, signedUrl: data.signedUrl };
    },

    async downloadPdf(storagePath: string) {
      const { data, error } = await supabase.storage
        .from("pv-documents")
        .download(storagePath);
      if (error || !data) {
        console.error("[embed-pv] downloadPdf failed:", error?.message ?? "missing data");
        return { ok: false };
      }
      return { ok: true, bytes: new Uint8Array(await data.arrayBuffer()) };
    },

    async rpcPvSearch(query: string, matchCount: number, docType: string | null) {
      const { data, error } = await supabase.rpc("pv_search", {
        p_query: query,
        p_match_count: matchCount,
        p_type: docType,
      });
      if (error) return { ok: false, errorMessage: error.message };
      return { ok: true, results: (data ?? []) as PvSearchRow[] };
    },

    async fallbackPhraseSearch(escapedPattern: string, docType: string | null, matchCount: number) {
      let query = supabase
        .from("pv_documents")
        .select("filename, original_filename, content, chunk_index")
        .ilike("content", escapedPattern);
      if (docType) query = query.like("filename", `${docType}/%`);
      const { data, error } = await query.limit(matchCount);
      if (error) {
        console.error("[embed-pv] fallbackPhraseSearch failed:", error.message);
        return { ok: false };
      }
      return { ok: true, rows: (data ?? []) as PvSearchRow[] };
    },

    async fallbackFtsSearch(queryText: string, docType: string | null, matchCount: number) {
      let query = supabase
        .from("pv_documents")
        .select("filename, original_filename, content, chunk_index")
        .textSearch("content", queryText, { type: "plain", config: "french" });
      if (docType) query = query.like("filename", `${docType}/%`);
      const { data, error } = await query.limit(matchCount);
      if (error) {
        console.error("[embed-pv] fallbackFtsSearch failed:", error.message);
        return { ok: false };
      }
      return { ok: true, rows: (data ?? []) as PvSearchRow[] };
    },

    async replaceDocumentChunks(filename: string, chunks: PvChunkInsert[]) {
      const { error: delError } = await supabase
        .from("pv_documents")
        .delete()
        .eq("filename", filename);
      if (delError) {
        console.error("[embed-pv] delete existing chunks failed:", delError.message);
        return { ok: false };
      }
      for (let i = 0; i < chunks.length; i += 50) {
        const { error: insError } = await supabase
          .from("pv_documents")
          .insert(chunks.slice(i, i + 50));
        if (insError) {
          console.error("[embed-pv] insert chunks failed:", insError.message);
          return { ok: false };
        }
      }
      return { ok: true };
    },
  };
}

Deno.serve((req) => handleEmbedPvRequest(req, createRuntimeDeps()));
