import "@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "@supabase/supabase-js";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type, Authorization, x-access-code",
};

function readDefaultApiKey(dictionaryName: "SUPABASE_PUBLISHABLE_KEYS" | "SUPABASE_SECRET_KEYS"): string | null {
  const raw = Deno.env.get(dictionaryName);
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw) as Record<string, unknown>;
    const value = parsed.default;
    return typeof value === "string" && value.length > 0 ? value : null;
  } catch {
    console.error(`[embed-pv] Invalid ${dictionaryName} JSON`);
    return null;
  }
}

const SUPABASE_URL = Deno.env.get("SUPABASE_URL");
const SECRET_KEY = readDefaultApiKey("SUPABASE_SECRET_KEYS")
  ?? Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
const PUBLISHABLE_KEY = readDefaultApiKey("SUPABASE_PUBLISHABLE_KEYS")
  ?? Deno.env.get("SUPABASE_ANON_KEY");

if (!SUPABASE_URL || !SECRET_KEY) {
  throw new Error("[embed-pv] Supabase server configuration is unavailable");
}

const supabase = createClient(
  SUPABASE_URL,
  SECRET_KEY,
  { auth: { persistSession: false, autoRefreshToken: false } }
);

const ELEVATED_ROLES = ["admin", "representant", "gestionnaire_documents"];
const MAX_INDEX_TEXT = 1_000_000;

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, "Content-Type": "application/json" },
  });
}

async function getCaller(authHeader: string) {
  if (!authHeader.startsWith("Bearer ")) return null;
  if (!SUPABASE_URL || !PUBLISHABLE_KEY) throw new Error("Configuration Supabase Auth indisponible");
  const anon = createClient(SUPABASE_URL, PUBLISHABLE_KEY, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
  const { data: { user } } = await anon.auth.getUser(authHeader.slice(7).trim());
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

// Découpe le texte en tranches alignées sur les paragraphes :
// plus de coupures au milieu d'un mot, avec un léger recouvrement
// pour préserver le contexte entre deux tranches.
function chunkText(text: string): string[] {
  const MAX_LEN = 1000;
  const OVERLAP = 120;
  const chunks: string[] = [];
  const pushChunk = (chunk: string) => {
    const trimmed = chunk.trim();
    if (trimmed.length > 50 && chunks.length < 200) chunks.push(trimmed);
  };

  const blocks = text
    .replace(/\r\n?/g, "\n")
    .split(/\n+/)
    .map((s) => s.trim())
    .filter(Boolean);

  let current = "";
  for (const block of blocks) {
    const pieces: string[] = [];
    if (block.length <= MAX_LEN) {
      pieces.push(block);
    } else {
      let rest = block;
      while (rest.length > MAX_LEN) {
        const cut = rest.lastIndexOf(" ", MAX_LEN);
        const at = cut > 200 ? cut : MAX_LEN;
        pieces.push(rest.slice(0, at).trim());
        rest = rest.slice(at).trim();
      }
      if (rest) pieces.push(rest);
    }
    for (const piece of pieces) {
      if (!current) {
        current = piece;
      } else if (current.length + piece.length + 1 <= MAX_LEN) {
        current += "\n" + piece;
      } else {
        pushChunk(current);
        current = current.slice(-OVERLAP) + "\n" + piece;
      }
    }
  }
  pushChunk(current);
  return chunks;
}

function normalizeSearchQuery(query: string): string {
  return query.replace(/\s+/g, " ").trim().slice(0, 200);
}

function hasWordAssociation(query: string): boolean {
  return normalizeSearchQuery(query).split(/\s+/).length > 1;
}

function toSearchResult(row: { filename: string | null; original_filename: string | null; content: string | null; chunk_index: number | null }, similarity: number) {
  return { filename: row.filename, original_filename: row.original_filename, content: row.content, chunk_index: row.chunk_index, similarity };
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  const url = new URL(req.url);

  try {
    // Vérification d'un code d'accès partagé (ne renvoie que sa validité,
    // sans jamais exposer le hash ni les documents).
    if (url.pathname.endsWith("/check-code")) {
      const valid = await isValidAccessCode(req.headers.get("x-access-code"));
      return json({ valid });
    }

    // Mise à jour du code d'accès partagé (réservée aux gestionnaires).
    if (url.pathname.endsWith("/set-code")) {
      const setUser = await getCaller(req.headers.get("Authorization") ?? "");
      if (!setUser || !(await isElevated(setUser.id))) return json({ error: "Accès réservé aux gestionnaires" }, 403);
      const setBody = await req.json();
      const code = typeof setBody?.code === "string" ? setBody.code.trim() : "";
      if (code.length < 4 || code.length > 200) return json({ error: "Le code doit contenir entre 4 et 200 caractères" }, 400);
      const codeHash = await sha256Hex(code);
      const { error: upsertError } = await supabase
        .from("pv_access")
        .upsert({ id: 1, code_hash: codeHash, updated_at: new Date().toISOString() });
      if (upsertError) throw upsertError;
      return json({ success: true });
    }

    if (url.pathname.endsWith("/search")) {
      const searchUser = await getCaller(req.headers.get("Authorization") ?? "");
      if (!searchUser && !(await isValidAccessCode(req.headers.get("x-access-code")))) {
        return json({ error: "Connexion ou code d'accès requis pour rechercher dans les PV" }, 401);
      }

      const body = await req.json();
      const normalizedQuery = normalizeSearchQuery(typeof body?.query === "string" ? body.query : "");
      const rawCount = Number(body?.match_count);
      const matchCount = Number.isFinite(rawCount) ? Math.min(20, Math.max(1, Math.floor(rawCount))) : 10;
      const docType = typeof body?.type === "string" && /^[A-Za-z]+$/.test(body.type) ? body.type : null;
      if (!normalizedQuery) return json({ error: "Paramètre 'query' manquant" }, 400);

      // Nouveau moteur : RPC pv_search (classement par pertinence, accents
      // ignorés, tolérance aux fautes de frappe, filtre par type de document).
      const { data: rpcData, error: rpcError } = await supabase.rpc("pv_search", {
        p_query: normalizedQuery,
        p_match_count: matchCount,
        p_type: docType,
      });
      if (!rpcError) return json({ results: rpcData ?? [] });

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

      return json({ results: Array.from(resultsByChunk.values()).slice(0, matchCount) });
    }

    if (url.pathname.endsWith("/download")) {
      const dlUser = await getCaller(req.headers.get("Authorization") ?? "");
      if (!dlUser && !(await isValidAccessCode(req.headers.get("x-access-code")))) {
        return json({ error: "Connexion ou code d'accès requis" }, 401);
      }
      const dlBody = await req.json();
      const filename = typeof dlBody?.filename === "string" ? dlBody.filename : "";
      if (!filename || filename.length > 500 || !/^[A-Za-z0-9._/-]+$/.test(filename)) {
        return json({ error: "Chemin de fichier invalide" }, 400);
      }
      const { data: urlData, error: urlError } = await supabase.storage
        .from("pv-documents")
        .createSignedUrl(filename, 120);
      if (urlError || !urlData?.signedUrl) return json({ error: "Lien de téléchargement indisponible" }, 500);
      return json({ url: urlData.signedUrl });
    }

    const authUser = await getCaller(req.headers.get("Authorization") ?? "");
    if (!authUser || !(await isElevated(authUser.id))) return json({ error: "Accès réservé aux gestionnaires" }, 403);

    const body = await req.json();
    const { filename, original_filename } = body;
    if (typeof filename !== "string" || !filename || filename.length > 500) return json({ error: "Paramètre 'filename' invalide" }, 400);
    if (!/^[A-Za-z0-9._/-]+$/.test(filename)) return json({ error: "Chemin de fichier invalide" }, 400);

    let text: string = typeof body.text === "string" ? body.text : "";
    if (text.length > MAX_INDEX_TEXT) return json({ error: "Texte trop volumineux" }, 413);

    if ((!text || text.trim().length === 0) && typeof body.storagePath === "string") {
      if (body.storagePath.length > 500 || !/^[A-Za-z0-9._/-]+$/.test(body.storagePath)) return json({ error: "Chemin de stockage invalide" }, 400);
      const { data, error: dlError } = await supabase.storage.from("pv-documents").download(body.storagePath);
      if (dlError || !data) throw new Error("Impossible de télécharger le PDF");
      const bytes = new Uint8Array(await data.arrayBuffer());
      text = extractTextFromPdfBytes(bytes);
      if (text.trim().length < 100) return json({ error: "PDF vide ou scanné — extraction impossible côté serveur" }, 400);
    }

    if (!text.trim()) return json({ error: "Paramètre 'text' manquant ou vide" }, 400);

    await supabase.from("pv_documents").delete().eq("filename", filename);
    const chunks = chunkText(text);
    for (let i = 0; i < chunks.length; i += 50) {
      const docs = chunks.slice(i, i + 50).map((chunk, j) => ({
        filename,
        original_filename: typeof original_filename === "string" ? original_filename.slice(0, 255) : filename.split("/").pop() ?? filename,
        chunk_index: i + j,
        content: chunk,
        metadata: { chunk_count: chunks.length, extracted_at: new Date().toISOString() },
      }));
      const { error } = await supabase.from("pv_documents").insert(docs);
      if (error) throw error;
    }
    return json({ success: true, filename, chunks_indexed: chunks.length });
  } catch (err) {
    console.error(err);
    return json({ error: err instanceof Error ? err.message : "Erreur inconnue" }, 500);
  }
});
