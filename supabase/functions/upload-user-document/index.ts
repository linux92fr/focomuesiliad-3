import { createClient } from "@supabase/supabase-js";
import {
  BUCKET,
  handleUploadUserDocument,
  normalizeAllowedOrigins,
  type UploadUserDocumentDeps,
  type UserDocumentInsertPayload,
} from "./handler.ts";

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

function createRuntimeDeps(): UploadUserDocumentDeps {
  const allowedOrigins = normalizeAllowedOrigins(
    Deno.env.get("ALLOWED_ORIGINS") ?? Deno.env.get("ALLOWED_ORIGIN"),
  );
  const allowPublicEnv = (Deno.env.get("ALLOW_USER_DOCUMENT_PUBLIC_ON_UPLOAD") ?? "true")
    .trim()
    .toLowerCase();
  const allowPublicOnUpload = allowPublicEnv !== "false";

  return {
    allowedOrigins,
    allowPublicOnUpload,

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

    async verifyFolderOwnership(folderId: string, userId: string) {
      const { data, error } = await serviceClient()
        .from("document_folders")
        .select("id")
        .eq("id", folderId)
        .eq("user_id", userId)
        .maybeSingle();
      if (error) {
        console.error("[upload-user-document] folder ownership check failed:", error.message);
        return { ok: false, found: false };
      }
      return { ok: true, found: Boolean(data?.id) };
    },

    async uploadToStorage(path: string, bytes: Uint8Array, contentType: string) {
      const { error } = await serviceClient().storage
        .from(BUCKET)
        .upload(path, bytes, { contentType, upsert: false });
      if (error) {
        console.error("[upload-user-document] storage upload failed:", error.message);
        return { ok: false };
      }
      return { ok: true };
    },

    async removeFromStorage(path: string) {
      const { error } = await serviceClient().storage
        .from(BUCKET)
        .remove([path]);
      if (error) {
        console.error("[upload-user-document] storage remove failed:", error.message);
        return { ok: false };
      }
      return { ok: true };
    },

    async insertUserDocument(row: UserDocumentInsertPayload) {
      const { data, error } = await serviceClient()
        .from("user_documents")
        .insert(row)
        .select("id")
        .single();
      if (error || !data?.id) {
        console.error("[upload-user-document] sql insert failed:", error?.message ?? "missing id");
        return { ok: false };
      }
      return { ok: true, id: String(data.id) };
    },
  };
}

Deno.serve((req) => handleUploadUserDocument(req, createRuntimeDeps()));
