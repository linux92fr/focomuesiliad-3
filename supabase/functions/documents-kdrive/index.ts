import { createClient } from "@supabase/supabase-js";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type, Authorization, apikey, x-client-info",
};

const ELEVATED_ROLES = ["admin", "representant", "gestionnaire_documents"];

const KDRIVE_API_BASE = "https://api.infomaniak.com";
const KDRIVE_API_TOKEN = Deno.env.get("KDRIVE_API_TOKEN")!;
const KDRIVE_DRIVE_ID = Deno.env.get("KDRIVE_DRIVE_ID")!;
const KDRIVE_DIRECTORY_ID = Deno.env.get("KDRIVE_DIRECTORY_ID")!;

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, "Content-Type": "application/json" },
  });
}

function kdriveHeaders(extra?: Record<string, string>) {
  return { Authorization: `Bearer ${KDRIVE_API_TOKEN}`, ...extra };
}

function serviceClient() {
  return createClient(
    Deno.env.get("SUPABASE_URL")!,
    Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!,
    { auth: { persistSession: false, autoRefreshToken: false } },
  );
}

async function getCaller(authHeader: string) {
  if (!authHeader.startsWith("Bearer ")) return null;
  const anonClient = createClient(
    Deno.env.get("SUPABASE_URL")!,
    Deno.env.get("SUPABASE_ANON_KEY")!,
  );
  const { data: { user }, error } = await anonClient.auth.getUser(authHeader.slice(7));
  return error ? null : user;
}

async function isElevated(userId: string | null): Promise<boolean> {
  if (!userId) return false;
  const { data, error } = await serviceClient()
    .from("user_roles")
    .select("role")
    .eq("user_id", userId);
  if (error) return false;
  return (data ?? []).some((r) => ELEVATED_ROLES.includes(r.role as string));
}

function canManageOrOwn(userId: string | null, uploadedBy: string | null): Promise<boolean> {
  if (!userId) return Promise.resolve(false);
  if (uploadedBy === userId) return Promise.resolve(true);
  return isElevated(userId);
}

type DocumentRow = {
  id: string;
  file_path: string;
  uploaded_by: string | null;
  is_archived: boolean;
  storage_provider: string;
};

async function loadDocument(documentId: string): Promise<DocumentRow | null> {
  const { data, error } = await serviceClient()
    .from("documents")
    .select("id, file_path, uploaded_by, is_archived, storage_provider")
    .eq("id", documentId)
    .single();
  if (error || !data) return null;
  return data as DocumentRow;
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });

  const url = new URL(req.url);
  const action = url.searchParams.get("action");
  const authHeader = req.headers.get("Authorization") ?? "";

  try {
    if (action === "save-upload") {
      const user = await getCaller(authHeader);
      if (!user) return json({ error: "Non authentifié" }, 401);
      if (!(await isElevated(user.id))) return json({ error: "Accès réservé aux gestionnaires" }, 403);

      const form = await req.formData();
      const file = form.get("file");
      const title = String(form.get("title") ?? "").trim();
      const descriptionValue = String(form.get("description") ?? "").trim();
      const categoryValue = String(form.get("category_id") ?? "");
      const documentId = String(form.get("documentId") ?? "").trim();
      if (!(file instanceof File) || file.size <= 0) return json({ error: "Fichier requis ou vide" }, 400);
      // file_size is a PostgreSQL integer in the existing documents schema.
      if (file.size > 2147483647) return json({ error: "Fichier trop volumineux pour le format de stockage actuel" }, 413);
      if (!title) return json({ error: "Titre du document requis" }, 400);
      if (!file.name.trim()) return json({ error: "Nom de fichier invalide" }, 400);

      const admin = serviceClient();
      if (documentId) {
        const existing = await loadDocument(documentId);
        if (!existing) return json({ error: "Document introuvable" }, 404);
      }

      const uploadUrl = `${KDRIVE_API_BASE}/3/drive/${KDRIVE_DRIVE_ID}/upload`
        + `?file_name=${encodeURIComponent(file.name)}`
        + `&directory_id=${KDRIVE_DIRECTORY_ID}`
        + `&total_size=${file.size}`
        + `&conflict=rename`;
      const kdriveRes = await fetch(uploadUrl, {
        method: "POST",
        headers: kdriveHeaders({ "Content-Type": "application/octet-stream" }),
        body: file,
      });
      const kdriveBody = await kdriveRes.json().catch(() => null);
      if (!kdriveRes.ok || kdriveBody?.result !== "success" || !kdriveBody?.data?.id) {
        console.error("kDrive upload error", { status: kdriveRes.status, body: kdriveBody });
        return json({ error: "Échec de l'upload vers kDrive" }, 502);
      }

      const newFileId = String(kdriveBody.data.id);
      const values = {
        title,
        description: descriptionValue || null,
        category_id: categoryValue && categoryValue !== "none" ? categoryValue : null,
        file_name: file.name,
        file_path: newFileId,
        file_size: file.size,
        file_type: file.type || null,
        storage_provider: "kdrive",
        updated_at: new Date().toISOString(),
      };

      let savedDocumentId: string | null = null;
      let writeFailure: unknown = null;
      try {
        const write = documentId
          ? await admin.from("documents").update(values).eq("id", documentId).select("id").single()
          : await admin.from("documents").insert({ ...values, uploaded_by: user.id }).select("id").single();
        if (write.error || !write.data) {
          writeFailure = write.error ?? new Error("Aucune fiche documentaire retournée");
        } else {
          savedDocumentId = write.data.id;
        }
      } catch (error) {
        writeFailure = error;
      }

      if (writeFailure || !savedDocumentId) {
        console.error("documents write failed after kDrive upload", {
          documentId: documentId || null,
          kdriveFileId: newFileId,
          error: writeFailure,
        });
        // Compensate only the newly-created file. Never target a client-supplied path.
        let cleanupSucceeded = false;
        try {
          const cleanup = await fetch(
            `${KDRIVE_API_BASE}/2/drive/${KDRIVE_DRIVE_ID}/files/${newFileId}`,
            { method: "DELETE", headers: kdriveHeaders() },
          );
          cleanupSucceeded = cleanup.ok;
          if (!cleanup.ok) {
            console.error("kDrive upload compensation failed; orphan may remain", {
              kdriveFileId: newFileId,
              status: cleanup.status,
            });
          }
        } catch (cleanupError) {
          console.error("kDrive upload compensation threw; orphan may remain", {
            kdriveFileId: newFileId,
            error: cleanupError,
          });
        }
        return json({
          error: "La fiche documentaire n'a pas été enregistrée. "
            + (cleanupSucceeded ? "Le fichier temporaire a été supprimé." : "Le nettoyage du fichier a échoué et nécessite une vérification."),
        }, 500);
      }
      // Keep the previous physical file until a separately verified cleanup workflow exists.
      return json({ success: true, documentId: savedDocumentId, path: newFileId, size: file.size });
    }

    if (action === "download") {
      const { documentId } = await req.json();
      if (!documentId) return json({ error: "documentId requis" }, 400);

      const doc = await loadDocument(documentId);
      if (!doc || doc.storage_provider !== "kdrive") return json({ error: "Document introuvable" }, 404);

      const user = await getCaller(authHeader);
      const authorized = !doc.is_archived || await canManageOrOwn(user?.id ?? null, doc.uploaded_by);
      if (!authorized) return json({ error: "Accès refusé" }, 403);

      const kdriveRes = await fetch(
        `${KDRIVE_API_BASE}/2/drive/${KDRIVE_DRIVE_ID}/files/${doc.file_path}/temporary_url?duration=60`,
        { headers: kdriveHeaders() },
      );
      const kdriveBody = await kdriveRes.json();
      if (!kdriveRes.ok || kdriveBody.result !== "success") {
        console.error("kDrive temporary_url error", kdriveBody);
        return json({ error: "Fichier introuvable sur kDrive" }, 502);
      }
      return json({ url: kdriveBody.data.temporary_url });
    }

    if (action === "weburl") {
      const { documentId } = await req.json();
      if (!documentId) return json({ error: "documentId requis" }, 400);

      const doc = await loadDocument(documentId);
      if (!doc || doc.storage_provider !== "kdrive") return json({ error: "Document introuvable" }, 404);

      const user = await getCaller(authHeader);
      const authorized = !doc.is_archived || await canManageOrOwn(user?.id ?? null, doc.uploaded_by);
      if (!authorized) return json({ error: "Accès refusé" }, 403);

      return json({ url: `https://drive.infomaniak.com/app/drive/${KDRIVE_DRIVE_ID}/files/${doc.file_path}` });
    }

    if (action === "migrate") {
      const { documentId } = await req.json();
      if (!documentId) return json({ error: "documentId requis" }, 400);

      const doc = await loadDocument(documentId);
      if (!doc || doc.storage_provider !== "kdrive") return json({ error: "Document introuvable" }, 404);

      const user = await getCaller(authHeader);
      if (!user) return json({ error: "Non authentifié" }, 401);
      const authorized = await canManageOrOwn(user.id, doc.uploaded_by);
      if (!authorized) return json({ error: "Accès refusé" }, 403);

      const admin = serviceClient();
      const { data: meta } = await admin
        .from("documents")
        .select("file_name, file_type")
        .eq("id", documentId)
        .single();

      const safeFileName = String(meta?.file_name ?? `${documentId}.bin`)
        .replace(/[^a-zA-Z0-9._-]/g, "-")
        .slice(0, 180);
      const targetPath = `migrated/${documentId}/${safeFileName}`;

      const dlRes = await fetch(
        `${KDRIVE_API_BASE}/2/drive/${KDRIVE_DRIVE_ID}/files/${doc.file_path}/download`,
        { headers: kdriveHeaders() },
      );
      if (!dlRes.ok) {
        console.error("kDrive download error", await dlRes.text());
        return json({ error: "Échec du téléchargement kDrive" }, 502);
      }
      const bytes = await dlRes.arrayBuffer();

      const { error: uploadError } = await admin.storage
        .from("documents")
        .upload(targetPath, bytes, {
          contentType: meta?.file_type || "application/octet-stream",
          upsert: true,
        });
      if (uploadError) {
        console.error("Supabase storage upload error", uploadError);
        return json({ error: "Échec de l'enregistrement dans Supabase Storage" }, 500);
      }

      const { error: rowError } = await admin
        .from("documents")
        .update({
          storage_provider: "supabase",
          file_path: targetPath,
          file_size: bytes.byteLength,
          updated_at: new Date().toISOString(),
        })
        .eq("id", documentId);
      if (rowError) {
        console.error("documents update error", rowError);
        return json({ error: "Fichier enregistré mais fiche non mise à jour" }, 500);
      }

      // Le fichier reste sur kDrive (sécurité). Il peut être nettoyé plus tard via action=delete.
      return json({ success: true, path: targetPath, size: bytes.byteLength });
    }

    if (action === "delete") {
      const { documentId } = await req.json();
      if (!documentId) return json({ error: "documentId requis" }, 400);

      const doc = await loadDocument(documentId);
      if (!doc || doc.storage_provider !== "kdrive" || !doc.file_path) {
        return json({ error: "Document introuvable" }, 404);
      }

      const user = await getCaller(authHeader);
      const authorized = await canManageOrOwn(user?.id ?? null, doc.uploaded_by);
      if (!authorized) return json({ error: "Accès refusé" }, 403);

      // Le chemin est exclusivement issu de la fiche autorisée en base.
      const fileId = doc.file_path;
      const trashRes = await fetch(`${KDRIVE_API_BASE}/2/drive/${KDRIVE_DRIVE_ID}/files/${fileId}`, {
        method: "DELETE",
        headers: kdriveHeaders(),
      });
      if (!trashRes.ok) {
        console.error("kDrive trash error", await trashRes.text());
        return json({ error: "Échec de la suppression sur kDrive" }, 502);
      }
      // Suppression définitive (best effort : si ça échoue, le fichier reste en corbeille kDrive).
      const purgeRes = await fetch(`${KDRIVE_API_BASE}/2/drive/${KDRIVE_DRIVE_ID}/trash/${fileId}`, {
        method: "DELETE",
        headers: kdriveHeaders(),
      });
      if (!purgeRes.ok) console.error("kDrive purge error", await purgeRes.text());

      return json({ success: true });
    }

    return json({ error: "Action inconnue" }, 400);
  } catch (err) {
    console.error(err);
    return json({ error: err instanceof Error ? err.message : "Erreur inconnue" }, 500);
  }
});
