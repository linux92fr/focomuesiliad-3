import { chunkText, hasWordAssociation, normalizeSearchQuery } from "./helpers.ts";
import { parseTemporaryArtifactName } from "./storage-artifacts.ts";
import "@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "@supabase/supabase-js";

const ALLOWED_ORIGINS = new Set([
  "https://focomues-iliad.fr",
  "https://focomuesiliad-3-a9bf9.kinsta.page",
  "http://localhost:5173",
  "http://127.0.0.1:5173",
]);

function corsHeaders(origin: string | null): Record<string, string> {
  const headers: Record<string, string> = {
    "Access-Control-Allow-Methods": "POST, OPTIONS",
    "Access-Control-Allow-Headers": "Content-Type, Authorization, x-access-code",
    "Vary": "Origin",
  };
  if (origin && ALLOWED_ORIGINS.has(origin)) {
    headers["Access-Control-Allow-Origin"] = origin;
  }
  return headers;
}

const supabase = createClient(
  Deno.env.get("SUPABASE_URL")!,
  Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!,
  { auth: { persistSession: false, autoRefreshToken: false } }
);

const ELEVATED_ROLES = ["admin", "representant", "gestionnaire_documents"];
const MAX_INDEX_TEXT = 1_000_000;

function json(body: unknown, status = 200, origin: string | null = null) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders(origin), "Content-Type": "application/json" },
  });
}

async function getCaller(authHeader: string) {
  if (!authHeader.startsWith("Bearer ")) return null;
  const anon = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_ANON_KEY")!);
  const { data: { user } } = await anon.auth.getUser(authHeader.slice(7));
  return user;
}

async function isElevated(userId: string | null) {
  if (!userId) return false;
  const { data } = await supabase.from("user_roles").select("role").eq("user_id", userId);
  return (data ?? []).some((r) => ELEVATED_ROLES.includes(r.role as string));
}

async function sha256Hex(value: string): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(value));
  return Array.from(new Uint8Array(digest)).map((b) => b.toString(16).padStart(2, "0")).join("");
}

// Code d'accès partagé : valide si son sha256 correspond à la valeur stockée
// dans public.pv_access (table protégée par RLS, lue uniquement avec la clé
// service depuis cette edge function).
async function isValidAccessCode(header: string | null): Promise<boolean> {
  const code = (header ?? "").trim();
  if (!code || code.length > 200) return false;
  const { data } = await supabase.from("pv_access").select("code_hash").eq("id", 1).maybeSingle();
  const stored = typeof data?.code_hash === "string" ? data.code_hash.trim().toLowerCase() : "";
  if (!stored) return false;
  const hashed = (await sha256Hex(code)).toLowerCase();
  let diff = 0;
  for (let i = 0; i < Math.max(hashed.length, stored.length); i++) {
    diff |= (hashed.charCodeAt(i) ?? 0) ^ (stored.charCodeAt(i) ?? 0);
  }
  return diff === 0;
}

function extractTextFromPdfBytes(bytes: Uint8Array): string {
  const decoder = new TextDecoder("latin1");
  const content = decoder.decode(bytes);
  const parts: string[] = [];
  const btEt = /BT([\s\S]*?)ET/g;
  let m;
  while ((m = btEt.exec(content)) !== null) {
    const block = m[1];
    const tj = /\(((?:[^\\()]|\\.)*?)\)\s*(?:Tj|')/g;
    let t;
    while ((t = tj.exec(block)) !== null) {
      parts.push(t[1].replace(/\\n/g, " ").replace(/\\\(/g, "(").replace(/\\\)/g, ")"));
    }
    const tjArr = /\[[\s\S]*?\]\s*TJ/g;
    let a;
    while ((a = tjArr.exec(block)) !== null) {
      const str = /\(((?:[^\\()]|\\.)*?)\)/g;
      let s;
      while ((s = str.exec(a[1])) !== null) parts.push(s[1]);
    }
  }
  return parts.join(" ").replace(/\s+/g, " ").trim();
}

function isSafeStoragePath(path: string): boolean {
  if (!path || path.length > 500 || !/^[A-Za-z0-9._/-]+$/.test(path)) return false;
  const segments = path.split("/");
  return segments.every((segment) => segment.length > 0 && segment !== "." && segment !== "..");
}

function isUuidV4(value: string): boolean {
  return /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(value);
}

function isOperationPath(path: string, filename: string, kind: "upload" | "backup"): boolean {
  if (!isSafeStoragePath(path) || path === filename) return false;
  const slash = filename.lastIndexOf("/");
  const parent = slash >= 0 ? filename.slice(0, slash + 1) : "";
  const name = slash >= 0 ? filename.slice(slash + 1) : filename;
  const prefix = kind === "upload" ? ".upload-" : ".backup-";
  const expectedStart = `${parent}.${name}${prefix}`;
  return path.startsWith(expectedStart) && isUuidV4(path.slice(expectedStart.length));
}

async function assertDocumentLock(filename: string, token: string): Promise<boolean> {
  if (!isSafeStoragePath(filename) || !isUuidV4(token)) return false;
  const { data, error } = await supabase.rpc("pv_document_lock", {
    p_filename: filename,
    p_token: token,
    p_action: "acquire",
  });
  if (error) throw error;
  return data === true;
}

function toSearchResult(row: { filename: string | null; original_filename: string | null; content: string | null; chunk_index: number | null }, similarity: number) {
  return { filename: row.filename, original_filename: row.original_filename, content: row.content, chunk_index: row.chunk_index, similarity };
}

Deno.serve(async (req) => {
  const origin = req.headers.get("Origin");
  const respond = (body: unknown, status = 200) => json(body, status, origin);
  if (req.method === "OPTIONS") {
    if (origin && !ALLOWED_ORIGINS.has(origin)) {
      return new Response("Forbidden", { status: 403, headers: corsHeaders(null) });
    }
    return new Response("ok", { headers: corsHeaders(origin) });
  }
  const url = new URL(req.url);

  try {
    // Vérification d'un code d'accès partagé (ne renvoie que sa validité,
    // sans jamais exposer le hash ni les documents).
    if (url.pathname.endsWith("/check-code")) {
      const valid = await isValidAccessCode(req.headers.get("x-access-code"));
      return respond({ valid });
    }

    // Mise à jour du code d'accès partagé (réservée aux gestionnaires).
    if (url.pathname.endsWith("/set-code")) {
      const setUser = await getCaller(req.headers.get("Authorization") ?? "");
      if (!setUser || !(await isElevated(setUser.id))) return respond({ error: "Accès réservé aux gestionnaires" }, 403);
      const setBody = await req.json();
      const code = typeof setBody?.code === "string" ? setBody.code.trim() : "";
      if (code.length < 4 || code.length > 200) return respond({ error: "Le code doit contenir entre 4 et 200 caractères" }, 400);
      const codeHash = await sha256Hex(code);
      const { error: upsertError } = await supabase
        .from("pv_access")
        .upsert({ id: 1, code_hash: codeHash, updated_at: new Date().toISOString() });
      if (upsertError) throw upsertError;
      return respond({ success: true });
    }

    if (url.pathname.endsWith("/search")) {
      const searchUser = await getCaller(req.headers.get("Authorization") ?? "");
      if (!searchUser && !(await isValidAccessCode(req.headers.get("x-access-code")))) {
        return respond({ error: "Connexion ou code d'accès requis pour rechercher dans les PV" }, 401);
      }

      const body = await req.json();
      const normalizedQuery = normalizeSearchQuery(typeof body?.query === "string" ? body.query : "");
      const rawCount = Number(body?.match_count);
      const matchCount = Number.isFinite(rawCount) ? Math.min(20, Math.max(1, Math.floor(rawCount))) : 10;
      const docType = typeof body?.type === "string" && /^[A-Za-z]+$/.test(body.type) ? body.type : null;
      if (!normalizedQuery) return respond({ error: "Paramètre 'query' manquant" }, 400);

      // Nouveau moteur : RPC pv_search (classement par pertinence, accents
      // ignorés, tolérance aux fautes de frappe, filtre par type de document).
      const { data: rpcData, error: rpcError } = await supabase.rpc("pv_search", {
        p_query: normalizedQuery,
        p_match_count: matchCount,
        p_type: docType,
      });
      if (!rpcError) return respond({ results: rpcData ?? [] });

      console.warn("pv_search indisponible, bascule sur l'ancien moteur :", rpcError.message);

      // -- Repli sur l'ancien moteur (expression exacte + plein texte) --
      const resultsByChunk = new Map<string, { filename: string | null; original_filename: string | null; content: string | null; chunk_index: number | null; similarity: number }>();

      if (hasWordAssociation(normalizedQuery)) {
        let phraseQuery = supabase
          .from("pv_documents")
          .select("filename, original_filename, content, chunk_index, metadata")
          .ilike("content", "%" + normalizedQuery + "%");
        if (docType) phraseQuery = phraseQuery.like("filename", docType + "/%");
        const { data: phraseData, error: phraseError } = await phraseQuery.limit(matchCount);
        if (phraseError) throw phraseError;
        for (const row of phraseData ?? []) {
          const key = (row.filename ?? "") + ":" + (row.chunk_index ?? "");
          resultsByChunk.set(key, toSearchResult(row, 1.2));
        }
      }

      let ftsQuery = supabase
        .from("pv_documents")
        .select("filename, original_filename, content, chunk_index, metadata")
        .textSearch("content", normalizedQuery, { type: "plain", config: "french" });
      if (docType) ftsQuery = ftsQuery.like("filename", docType + "/%");
      const { data, error } = await ftsQuery.limit(matchCount);
      if (error) throw error;

      for (const row of data ?? []) {
        const key = (row.filename ?? "") + ":" + (row.chunk_index ?? "");
        if (!resultsByChunk.has(key)) resultsByChunk.set(key, toSearchResult(row, 1));
      }

      return respond({ results: Array.from(resultsByChunk.values()).slice(0, matchCount) });
    }

    if (url.pathname.endsWith("/download")) {
      const dlUser = await getCaller(req.headers.get("Authorization") ?? "");
      if (!dlUser && !(await isValidAccessCode(req.headers.get("x-access-code")))) {
        return respond({ error: "Connexion ou code d'accès requis" }, 401);
      }
      const dlBody = await req.json();
      const filename = typeof dlBody?.filename === "string" ? dlBody.filename : "";
      if (!isSafeStoragePath(filename)) {
        return respond({ error: "Chemin de fichier invalide" }, 400);
      }
      // Ne pas signer un chemin arbitraire du bucket : le fichier doit
      // correspondre à un document actuellement indexé dans pv_documents.
      const { data: indexedDocument, error: lookupError } = await supabase
        .from("pv_documents")
        .select("filename")
        .eq("filename", filename)
        .limit(1)
        .maybeSingle();
      if (lookupError) throw lookupError;
      if (!indexedDocument) return respond({ error: "Document introuvable" }, 404);

      const { data: urlData, error: urlError } = await supabase.storage
        .from("pv-documents")
        .createSignedUrl(filename, 120);
      if (urlError || !urlData?.signedUrl) return respond({ error: "Lien de téléchargement indisponible" }, 404);
      return respond({ url: urlData.signedUrl });
    }

    const authUser = await getCaller(req.headers.get("Authorization") ?? "");
    if (!authUser || !(await isElevated(authUser.id))) return respond({ error: "Accès réservé aux gestionnaires" }, 403);

    // Upload du PDF dans un chemin de staging unique. Le chemin final est
    // fourni uniquement pour lier strictement le staging à son document cible.
    if (req.headers.get("content-type")?.toLowerCase().startsWith("multipart/form-data")) {
      const form = await req.formData();
      const filename = form.get("filename");
      const stagingPath = form.get("stagingPath");
      const file = form.get("file");
      if (typeof filename !== "string" || !isSafeStoragePath(filename) ||
          typeof stagingPath !== "string" || !isOperationPath(stagingPath, filename, "upload")) {
        return respond({ error: "Chemin de staging invalide" }, 400);
      }
      if (!(file instanceof File)) return respond({ error: "Fichier PDF manquant" }, 400);
      const MAX_PDF_BYTES = 25 * 1024 * 1024;
      if (file.size <= 0 || file.size > MAX_PDF_BYTES) {
        return respond({ error: "Le PDF doit peser entre 1 octet et 25 Mo" }, 413);
      }
      if (file.type && file.type !== "application/pdf") {
        return respond({ error: "Seuls les fichiers PDF sont acceptés" }, 415);
      }
      const header = new Uint8Array(await file.slice(0, 5).arrayBuffer());
      if (new TextDecoder().decode(header) !== "%PDF-") {
        return respond({ error: "Le contenu du fichier n'est pas un PDF valide" }, 415);
      }
      const { data: uploaded, error: uploadError } = await supabase.storage
        .from("pv-documents")
        .upload(stagingPath, file, {
          upsert: false,
          contentType: "application/pdf",
        });
      if (uploadError) throw uploadError;
      return respond({ success: true, action: "storage-upload-staging", path: uploaded.path });
    }

    const body = await req.json();

    // Diagnostic en lecture seule des objets temporaires. Réservé aux rôles élevés.
    if (body?.action === "storage-artifacts-diagnostic") {
      const artifacts: {
        path: string;
        filename: string;
        kind: "staging" | "backup";
        size: number | null;
        created_at: string | null;
        final_exists: boolean | null;
        indexed_chunks: number | null;
        lock_active: boolean | null;
      }[] = [];
      const bucket = supabase.storage.from("pv-documents");
      const pageSize = 100;
      const scanFolder = async (prefix: string, depth: number): Promise<void> => {
        if (depth > 8) return;
        for (let offset = 0; ; offset += pageSize) {
          const { data: items, error: listError } = await bucket.list(prefix, { limit: pageSize, offset, sortBy: { column: "name", order: "asc" } });
          if (listError) throw listError;
          const page = items ?? [];
          for (const item of page) {
            if (item.name === ".emptyFolderPlaceholder") continue;
            const fullPath = prefix ? `${prefix}/${item.name}` : item.name;
            if (!item.metadata) {
              await scanFolder(fullPath, depth + 1);
              continue;
            }
            const parsed = parseTemporaryArtifactName(item.name, prefix);
            if (!parsed) continue;
            const filename = parsed.filename;
            const basename = filename.slice(prefix ? prefix.length + 1 : 0);
            const { data: finalObject, error: finalError } = await bucket.list(prefix, { search: basename, limit: 100 });
            if (finalError) throw finalError;
            const finalExists = (finalObject ?? []).some((candidate) => candidate.name === basename && !!candidate.metadata);
            const { count, error: indexError } = await supabase
              .from("pv_documents")
              .select("filename", { count: "exact", head: true })
              .eq("filename", filename);
            if (indexError) throw indexError;
            const { data: lock, error: lockError } = await supabase
              .from("pv_document_locks")
              .select("expires_at")
              .eq("filename", filename)
              .gt("expires_at", new Date().toISOString())
              .maybeSingle();
            if (lockError) throw lockError;
            artifacts.push({
              path: fullPath,
              filename,
              kind: parsed.kind,
              size: typeof item.metadata.size === "number" ? item.metadata.size : null,
              created_at: item.created_at ?? null,
              final_exists: finalExists,
              indexed_chunks: count ?? 0,
              lock_active: !!lock,
            });
          }
          if (page.length < pageSize) break;
        }
      };
      await scanFolder("", 0);
      artifacts.sort((a, b) => (a.created_at ?? "").localeCompare(b.created_at ?? ""));
      return respond({ artifacts, read_only: true });
    }

    // Verrouillage distribué par document : seul le détenteur du token peut libérer.
    if (body?.action === "lock-acquire" || body?.action === "lock-release") {
      const lockFilename = typeof body.filename === "string" ? body.filename : "";
      const lockToken = typeof body.token === "string" ? body.token : "";
      if (!isSafeStoragePath(lockFilename)) {
        return respond({ error: "Chemin de fichier invalide" }, 400);
      }
      if (!/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(lockToken)) return respond({ error: "Jeton de verrou invalide" }, 400);
      const { data: acquired, error: lockError } = await supabase.rpc("pv_document_lock", {
        p_filename: lockFilename,
        p_token: lockToken,
        p_action: body.action === "lock-acquire" ? "acquire" : "release",
      });
      if (lockError) throw lockError;
      if (body.action === "lock-acquire" && acquired !== true) {
        return respond({ error: "Ce PDF est déjà en cours de modification par une autre opération. Réessayez plus tard." }, 409);
      }
      if (body.action === "lock-release" && acquired !== true) {
        return respond({ error: "Le verrou n’a pas été libéré : jeton absent ou non correspondant." }, 409);
      }
      return respond({ success: true });
    }

    if (body?.action === "storage-move") {
      const filename = typeof body.filename === "string" ? body.filename : "";
      const sourcePath = typeof body.sourcePath === "string" ? body.sourcePath : "";
      const destinationPath = typeof body.destinationPath === "string" ? body.destinationPath : "";
      const token = typeof body.token === "string" ? body.token : "";
      if (!isSafeStoragePath(filename) || !isSafeStoragePath(sourcePath) || !isSafeStoragePath(destinationPath)) {
        return respond({ error: "Chemin de fichier invalide" }, 400);
      }
      if (!isUuidV4(token)) return respond({ error: "Jeton de verrou invalide" }, 400);

      const allowedMove =
        (sourcePath === filename && isOperationPath(destinationPath, filename, "backup")) ||
        (isOperationPath(sourcePath, filename, "upload") && destinationPath === filename) ||
        (isOperationPath(sourcePath, filename, "backup") && destinationPath === filename);
      if (!allowedMove) return respond({ error: "Déplacement non autorisé pour ce document" }, 400);
      if (!(await assertDocumentLock(filename, token))) {
        return respond({ error: "Verrou du PDF absent ou détenu par une autre opération" }, 409);
      }

      const { error: moveError } = await supabase.storage.from("pv-documents").move(sourcePath, destinationPath);
      if (moveError) throw moveError;
      return respond({ success: true, action: "storage-move", filename, sourcePath, destinationPath });
    }

    if (body?.action === "storage-remove") {
      const filename = typeof body.filename === "string" ? body.filename : "";
      const path = typeof body.path === "string" ? body.path : "";
      const token = typeof body.token === "string" ? body.token : "";
      if (!isSafeStoragePath(filename) || !isSafeStoragePath(path)) {
        return respond({ error: "Chemin de fichier invalide" }, 400);
      }
      if (!isUuidV4(token)) return respond({ error: "Jeton de verrou invalide" }, 400);
      const allowedPath = path === filename ||
        isOperationPath(path, filename, "upload") ||
        isOperationPath(path, filename, "backup");
      if (!allowedPath) return respond({ error: "Suppression non autorisée pour ce document" }, 400);
      if (!(await assertDocumentLock(filename, token))) {
        return respond({ error: "Verrou du PDF absent ou détenu par une autre opération" }, 409);
      }

      const { error: removeError } = await supabase.storage.from("pv-documents").remove([path]);
      if (removeError) throw removeError;
      return respond({ success: true, action: "storage-remove", filename, path });
    }

    if (body?.action === "delete-index") {
      const deleteFilename = typeof body.filename === "string" ? body.filename : "";
      const deleteToken = typeof body.token === "string" ? body.token : "";
      if (!isSafeStoragePath(deleteFilename)) return respond({ error: "Chemin de fichier invalide" }, 400);
      if (!/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(deleteToken)) {
        return respond({ error: "Jeton de verrou requis pour supprimer l'index" }, 400);
      }
      const { data: lockOwned, error: lockError } = await supabase.rpc("pv_document_lock", {
        p_filename: deleteFilename,
        p_token: deleteToken,
        p_action: "acquire",
      });
      if (lockError) throw lockError;
      if (lockOwned !== true) return respond({ error: "Verrou du PDF absent ou détenu par une autre opération" }, 409);
      const { error: deleteError } = await supabase.from("pv_documents").delete().eq("filename", deleteFilename);
      if (deleteError) throw deleteError;
      return respond({ success: true, filename: deleteFilename });
    }

    const { filename, original_filename } = body;
    if (typeof filename !== "string" || !isSafeStoragePath(filename)) return respond({ error: "Chemin de fichier invalide" }, 400);

    // Every indexing write must prove ownership of the distributed document lock.
    // Re-acquiring with the same token is idempotent and refreshes the lease.
    const lockToken = typeof body.lockToken === "string" ? body.lockToken : "";
    if (!/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(lockToken)) {
      return respond({ error: "Jeton de verrou requis pour indexer ce PDF" }, 400);
    }
    const { data: lockOwned, error: lockCheckError } = await supabase.rpc("pv_document_lock", {
      p_filename: filename,
      p_token: lockToken,
      p_action: "acquire",
    });
    if (lockCheckError) throw lockCheckError;
    if (lockOwned !== true) return respond({ error: "Verrou du PDF absent ou détenu par une autre opération" }, 409);

    let text: string = typeof body.text === "string" ? body.text : "";
    if (text.length > MAX_INDEX_TEXT) return respond({ error: "Texte trop volumineux" }, 413);

    if ((!text || text.trim().length === 0) && typeof body.storagePath === "string") {
      if (!isSafeStoragePath(body.storagePath)) return respond({ error: "Chemin de stockage invalide" }, 400);
      const { data, error: dlError } = await supabase.storage.from("pv-documents").download(body.storagePath);
      if (dlError || !data) throw new Error("Impossible de télécharger le PDF");
      const bytes = new Uint8Array(await data.arrayBuffer());
      text = extractTextFromPdfBytes(bytes);
      if (text.trim().length < 100) return respond({ error: "PDF vide ou scanné — extraction impossible côté serveur" }, 400);
    }

    if (!text.trim()) return respond({ error: "Paramètre 'text' manquant ou vide" }, 400);

    let chunks: string[];
    try {
      chunks = chunkText(text);
    } catch (chunkError) {
      return respond({ error: chunkError instanceof Error ? chunkError.message : "Document trop volumineux pour l’indexation" }, 413);
    }
    if (chunks.length === 0) return respond({ error: "Aucun texte exploitable à indexer" }, 400);

    const chunkPayload = chunks.map((content, chunk_index) => ({ chunk_index, content }));
    const { data: indexedCount, error: indexError } = await supabase.rpc("pv_replace_document_chunks", {
      p_filename: filename,
      p_original_filename: typeof original_filename === "string"
        ? original_filename.slice(0, 255)
        : filename.split("/").pop() ?? filename,
      p_chunks: chunkPayload,
      p_metadata: { chunk_count: chunks.length, extracted_at: new Date().toISOString() },
    });
    if (indexError) throw indexError;
    if (Number(indexedCount) !== chunks.length) {
      throw new Error("Indexation incomplète : le nombre de sections enregistrées est inattendu");
    }
    return respond({ success: true, filename, chunks_indexed: chunks.length });
  } catch (err) {
    console.error(err);
    return respond({ error: err instanceof Error ? err.message : "Erreur inconnue" }, 500);
  }
});
