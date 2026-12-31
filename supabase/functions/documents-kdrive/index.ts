import { createClient } from "@supabase/supabase-js";
import {
  type DocumentRow,
  handleKdriveRequest,
  type KdriveDeps,
  MAX_UPLOAD_SIZE_BYTES,
  normalizeAllowedOrigins,
} from "./handler.ts";

const KDRIVE_API_BASE = "https://api.infomaniak.com";
const KDRIVE_TIMEOUT_MS = 30_000;

function getEnv(name: string): string {
  return (Deno.env.get(name) ?? "").trim();
}

function serviceClient() {
  return createClient(
    getEnv("SUPABASE_URL"),
    getEnv("SUPABASE_SERVICE_ROLE_KEY"),
    { auth: { persistSession: false, autoRefreshToken: false } },
  );
}

function kdriveHeaders(token: string, extra?: Record<string, string>) {
  return { Authorization: `Bearer ${token}`, ...extra };
}

function createRuntimeDeps(): KdriveDeps {
  const driveId = getEnv("KDRIVE_DRIVE_ID");
  const directoryId = getEnv("KDRIVE_DIRECTORY_ID");
  const apiToken = getEnv("KDRIVE_API_TOKEN");
  const allowedOrigins = normalizeAllowedOrigins(
    Deno.env.get("ALLOWED_ORIGINS") ?? Deno.env.get("ALLOWED_ORIGIN"),
  );

  return {
    driveId,
    directoryId,
    allowedOrigins,

    async getCaller(authHeader: string) {
      if (!authHeader.startsWith("Bearer ")) return null;
      const token = authHeader.slice(7).trim();
      if (!token) return null;
      const anonClient = createClient(
        getEnv("SUPABASE_URL"),
        getEnv("SUPABASE_ANON_KEY"),
      );
      const { data, error } = await anonClient.auth.getUser(token);
      if (error || !data?.user?.id) return null;
      return { id: data.user.id };
    },

    async getUserRoles(userId: string) {
      const { data, error } = await serviceClient()
        .from("user_roles")
        .select("role")
        .eq("user_id", userId);
      if (error || !Array.isArray(data)) return [];
      return data
        .map((row) => row.role)
        .filter((role): role is string => typeof role === "string");
    },

    async loadDocument(documentId: string) {
      const { data, error } = await serviceClient()
        .from("documents")
        .select("id, file_path, uploaded_by, is_archived, storage_provider, file_name, file_type")
        .eq("id", documentId)
        .maybeSingle();
      if (error || !data) return null;
      return data as DocumentRow;
    },

    async uploadToKdrive(file: File, safeName: string) {
      if (!apiToken) return { ok: false };
      const uploadUrl = `${KDRIVE_API_BASE}/3/drive/${driveId}/upload`
        + `?file_name=${encodeURIComponent(safeName)}`
        + `&directory_id=${encodeURIComponent(directoryId)}`
        + `&total_size=${file.size}`
        + `&conflict=rename`;

      const kdriveRes = await fetch(uploadUrl, {
        method: "POST",
        headers: kdriveHeaders(apiToken, { "Content-Type": "application/octet-stream" }),
        body: file,
        signal: AbortSignal.timeout(KDRIVE_TIMEOUT_MS),
      });
      const kdriveBody = await kdriveRes.json().catch(() => null);
      if (!kdriveRes.ok || kdriveBody?.result !== "success" || !kdriveBody?.data?.id) {
        console.error("[documents-kdrive] upload failed with status", kdriveRes.status);
        return { ok: false };
      }
      return { ok: true, fileId: String(kdriveBody.data.id) };
    },

    async getTemporaryUrl(fileId: string) {
      if (!apiToken) return { ok: false };
      const kdriveRes = await fetch(
        `${KDRIVE_API_BASE}/2/drive/${driveId}/files/${fileId}/temporary_url?duration=60`,
        {
          headers: kdriveHeaders(apiToken),
          signal: AbortSignal.timeout(KDRIVE_TIMEOUT_MS),
        },
      );
      const kdriveBody = await kdriveRes.json().catch(() => null);
      if (
        !kdriveRes.ok ||
        kdriveBody?.result !== "success" ||
        typeof kdriveBody?.data?.temporary_url !== "string"
      ) {
        console.error("[documents-kdrive] temporary_url failed with status", kdriveRes.status);
        return { ok: false };
      }
      return { ok: true, url: kdriveBody.data.temporary_url };
    },

    async downloadFromKdrive(fileId: string) {
      if (!apiToken) return { ok: false };
      const dlRes = await fetch(
        `${KDRIVE_API_BASE}/2/drive/${driveId}/files/${fileId}/download`,
        {
          headers: kdriveHeaders(apiToken),
          signal: AbortSignal.timeout(KDRIVE_TIMEOUT_MS),
        },
      );
      if (!dlRes.ok) {
        console.error("[documents-kdrive] download failed with status", dlRes.status);
        return { ok: false };
      }
      const rawLength = dlRes.headers.get("content-length");
      const contentLength = rawLength ? Number(rawLength) : null;
      if (contentLength !== null && Number.isFinite(contentLength) && contentLength > MAX_UPLOAD_SIZE_BYTES) {
        await dlRes.body?.cancel().catch(() => {});
        return { ok: true, bytes: new ArrayBuffer(0), contentLength };
      }
      const bytes = await dlRes.arrayBuffer();
      return { ok: true, bytes, contentLength };
    },

    async deleteFromKdrive(fileId: string) {
      if (!apiToken) return { ok: false };
      const trashRes = await fetch(
        `${KDRIVE_API_BASE}/2/drive/${driveId}/files/${fileId}`,
        {
          method: "DELETE",
          headers: kdriveHeaders(apiToken),
          signal: AbortSignal.timeout(KDRIVE_TIMEOUT_MS),
        },
      );
      if (!trashRes.ok) {
        console.error("[documents-kdrive] trash failed with status", trashRes.status);
        return { ok: false };
      }
      // Suppression définitive (best effort : si ça échoue, le fichier reste en corbeille kDrive).
      const purgeRes = await fetch(
        `${KDRIVE_API_BASE}/2/drive/${driveId}/trash/${fileId}`,
        {
          method: "DELETE",
          headers: kdriveHeaders(apiToken),
          signal: AbortSignal.timeout(KDRIVE_TIMEOUT_MS),
        },
      );
      if (!purgeRes.ok) {
        console.error("[documents-kdrive] purge failed with status", purgeRes.status);
      }
      return { ok: true };
    },

    async uploadToSupabaseStorage(targetPath: string, bytes: ArrayBuffer, contentType: string) {
      const { error } = await serviceClient().storage
        .from("documents")
        .upload(targetPath, bytes, { contentType, upsert: true });
      if (error) {
        console.error("[documents-kdrive] storage upload failed:", error.message);
        return { ok: false };
      }
      return { ok: true };
    },

    async removeFromSupabaseStorage(targetPath: string) {
      const { error } = await serviceClient().storage
        .from("documents")
        .remove([targetPath]);
      if (error) {
        console.error("[documents-kdrive] rollback storage remove failed:", error.message);
      }
    },

    async updateDocumentMigrated(documentId: string, targetPath: string, byteLength: number) {
      const { error } = await serviceClient()
        .from("documents")
        .update({
          storage_provider: "supabase",
          file_path: targetPath,
          file_size: byteLength,
          updated_at: new Date().toISOString(),
        })
        .eq("id", documentId);
      if (error) {
        console.error("[documents-kdrive] documents update failed:", error.message);
        return { ok: false };
      }
      return { ok: true };
    },
  };
}

Deno.serve((req) => handleKdriveRequest(req, createRuntimeDeps()));
