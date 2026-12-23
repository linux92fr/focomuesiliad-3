import React, { useState, useCallback } from "react";
import * as pdfjsLib from "pdfjs-dist";
import PdfjsWorker from "pdfjs-dist/build/pdf.worker.min.mjs?worker";
import { createWorker } from "tesseract.js";
import { isSupabaseConfigured, supabase } from "@/integrations/supabase/client";
import { AdminAuthGuard } from "@/components/admin/AdminLayout";
import { ConfirmDialog } from "@/components/ConfirmDialog";

pdfjsLib.GlobalWorkerOptions.workerPort = new PdfjsWorker();
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import {
  Upload,
  FileText,
  Trash2,
  RefreshCw,
  AlertCircle,
  CheckCircle2,
  Loader2,
  CloudUpload,
  Folder,
  ChevronRight,
  ShieldCheck,
  KeyRound,
} from "lucide-react";
import { toast } from "sonner";
import { reindexDocument } from "@/lib/pv/reindex-document.ts";

const EDGE_FUNCTION_URL = `${import.meta.env.VITE_SUPABASE_URL}/functions/v1/embed-pv`;

const TYPES = ["CSE", "CSSCT", "NAO", "Accord", "Reglement", "Charte", "Note", "Autre"];
const CURRENT_YEAR = new Date().getFullYear();
const YEARS = Array.from({ length: CURRENT_YEAR - 2018 + 1 }, (_, i) => String(CURRENT_YEAR - i));

interface StoredFile {
  name: string;
  path: string;
  size: number;
  created_at: string;
  indexed: boolean;
  chunk_count?: number;
}

interface FileStatus {
  path: string;
  status: "uploading" | "indexing" | "done" | "error";
  message?: string;
}

interface TemporaryStorageObject {
  path: string;
  filename: string;
  kind: "staging" | "backup";
  size: number | null;
  created_at: string | null;
  final_exists: boolean | null;
  indexed_chunks: number | null;
  lock_active: boolean | null;
}

async function getAuthHeader(): Promise<Record<string, string>> {
  const { data } = await supabase.auth.getSession();
  const token = data.session?.access_token;
  return token ? { Authorization: `Bearer ${token}` } : {};
}

async function callStorageMutation(payload: Record<string, unknown>, authHeader?: Record<string, string>) {
  const headers = authHeader ?? await getAuthHeader();
  const response = await fetch(EDGE_FUNCTION_URL, {
    method: "POST",
    headers: { ...headers, "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  });
  const result = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(result.error ?? `Erreur Storage côté serveur (HTTP ${response.status})`);
  return result;
}

async function uploadPdfToStaging(file: File, filename: string, stagingPath: string) {
  const authHeader = await getAuthHeader();
  const form = new FormData();
  form.append("file", file, file.name);
  form.append("filename", filename);
  form.append("stagingPath", stagingPath);
  const response = await fetch(EDGE_FUNCTION_URL, {
    method: "POST",
    headers: authHeader,
    body: form,
  });
  const result = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(result.error ?? `Upload serveur refusé (HTTP ${response.status})`);
  return result;
}

async function movePdfOnServer(filename: string, sourcePath: string, destinationPath: string, token: string, authHeader?: Record<string, string>) {
  return callStorageMutation({ action: "storage-move", filename, sourcePath, destinationPath, token }, authHeader);
}

async function removePdfOnServer(filename: string, path: string, token: string, authHeader?: Record<string, string>) {
  return callStorageMutation({ action: "storage-remove", filename, path, token }, authHeader);
}

function sanitizeStorageKey(name: string): string {
  return name
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/[^a-zA-Z0-9._-]/g, "_")
    .replace(/_+/g, "_")
    .replace(/^\.+/, "") || "document.pdf";
}

// Densité de lettres du texte extrait : détecte les textes natifs illisibles (glyphes vides, symboles).
function letterDensity(text: string): number {
  if (!text.length) return 0;
  return (text.match(/[A-Za-zÀ-ÿ]/g) ?? []).length / text.length;
}

type OcrConfig = { deg: number; binarize: boolean };

// Mots-outils français les plus courants : un OCR réussi en reconnaît
// forcément une bonne partie, un OCR perdu n'en produit presque jamais.
// Les accents sont retirés avant comparaison (l'OCR les omet souvent).
const FRENCH_STOPWORDS = [
  "le", "la", "les", "de", "des", "du", "et", "en", "est", "un", "une",
  "pour", "dans", "par", "sur", "que", "qui", "au", "aux", "pas", "plus",
  "avec", "ont", "ete", "nous", "vous", "cette", "sont", "leur", "mais",
  "etre", "ainsi", "dont", "chez", "sans", "sous", "entre", "apres", "avant",
];

function stripAccents(s: string): string {
  return s.normalize("NFD").replace(/[\u0300-\u036f]/g, "");
}

function frenchHits(text: string): number {
  const set = new Set(stripAccents(text.toLowerCase()).split(/[^a-z]+/));
  return FRENCH_STOPWORDS.filter((w) => set.has(w)).length;
}

// Comptage des sections indexées par fichier.
// L'API Supabase plafonne les réponses à 1000 lignes : la requête directe sur
// pv_documents ne renvoie qu'une fraction des 10 000+ sections. On passe par
// une RPC d'agrégation (1 ligne par fichier), avec repli paginé si besoin.
async function fetchIndexedMap(): Promise<Record<string, number>> {
  const map: Record<string, number> = {};
  const { data: rpcData, error: rpcError } = await supabase.rpc("pv_document_chunk_counts");
  if (!rpcError && Array.isArray(rpcData)) {
    for (const row of rpcData as { filename: string; chunks: number }[]) {
      map[row.filename] = row.chunks;
    }
    return map;
  }
  if (rpcError) {
    console.warn("[INDEX] RPC pv_document_chunk_counts indisponible, repli paginé", rpcError);
  }
  let from = 0;
  for (;;) {
    const { data } = await supabase
      .from("pv_documents")
      .select("filename, chunk_index")
      .range(from, from + 999);
    const rows = (data ?? []) as { filename: string }[];
    for (const row of rows) {
      map[row.filename] = (map[row.filename] ?? 0) + 1;
    }
    if (rows.length < 1000) break;
    from += 1000;
  }
  return map;
}

// Clé canonique de nom de fichier : minuscules, sans accents, sans extension,
// sans suffixe de hachage (ex. "_1d07703add") ni séparateurs. Sert à détecter
// dynamiquement les doublons entre la racine et les dossiers typés.
function canonPath(name: string): string {
  return stripAccents(name.toLowerCase())
    .replace(/\.pdf$/, "")
    .replace(/_[0-9a-f]{6,}$/, "")
    .replace(/[^a-z0-9]/g, "");
}

// Détecte les fichiers posés à la racine du bucket dont une copie identique
// existe dans les dossiers typés, par comparaison de noms canoniques.
function findRootDuplicates(files: StoredFile[]): { path: string; twin: string }[] {
  const folders = files.filter((f) => f.path.includes("/"));
  const byCanon = new Map<string, string>();
  for (const f of folders) {
    const k = canonPath(f.name);
    if (!byCanon.has(k)) byCanon.set(k, f.path);
  }
  return files
    .filter((f) => !f.path.includes("/") && byCanon.has(canonPath(f.name)))
    .map((f) => ({ path: f.path, twin: byCanon.get(canonPath(f.name))! }));
}

// Parcourt toutes les pages Storage : l'API renvoie au plus 100 objets par page.
async function listAllStorageObjects(
  folder: string,
  sortBy?: { column: string; order: "asc" | "desc" }
) {
  const all: Awaited<ReturnType<ReturnType<typeof supabase.storage.from>["list"]>>["data"] extends (infer T)[] | null ? T[] : never = [];
  const pageSize = 100;
  for (let offset = 0; ; offset += pageSize) {
    const { data, error } = await supabase.storage.from("pv-documents").list(folder, {
      limit: pageSize,
      offset,
      ...(sortBy ? { sortBy } : {}),
    });
    if (error) throw error;
    const page = data ?? [];
    all.push(...page);
    if (page.length < pageSize) break;
  }
  return all;
}

// Évite de lancer simultanément un nombre illimité d'opérations Storage/DB.
async function mapWithConcurrency<T, R>(
  items: T[],
  concurrency: number,
  worker: (item: T) => Promise<R>
): Promise<R[]> {
  const results = new Array<R>(items.length);
  let next = 0;
  const runners = Array.from({ length: Math.min(concurrency, items.length) }, async () => {
    while (true) {
      const index = next++;
      if (index >= items.length) return;
      results[index] = await worker(items[index]);
    }
  });
  await Promise.all(runners);
  return results;
}

function AdminPVDepotContent() {
  const [files, setFiles] = useState<StoredFile[]>([]);
  const [loading, setLoading] = useState(isSupabaseConfigured);
  const [dragging, setDragging] = useState(false);
  const [fileStatuses, setFileStatuses] = useState<Record<string, FileStatus>>({});
  const [selectedType, setSelectedType] = useState("CSE");
  const [selectedYear, setSelectedYear] = useState(String(CURRENT_YEAR));
  const [currentFolder, setCurrentFolder] = useState<string | null>(null);
  const [cleaningOrphans, setCleaningOrphans] = useState(false);
  const [purgingDuplicates, setPurgingDuplicates] = useState(false);
  const [temporaryObjects, setTemporaryObjects] = useState<TemporaryStorageObject[]>([]);
  const [scanningTemporaryObjects, setScanningTemporaryObjects] = useState(false);
  const [accessCodeDraft, setAccessCodeDraft] = useState("");
  const [savingAccessCode, setSavingAccessCode] = useState(false);
  const [confirmCleanOrphans, setConfirmCleanOrphans] = useState(false);
  const [confirmPurgeDuplicates, setConfirmPurgeDuplicates] = useState(false);
  const [fileToDelete, setFileToDelete] = useState<string | null>(null);

  React.useEffect(() => {
    if (!isSupabaseConfigured) return;
    loadFiles();
  }, []);

  const loadFiles = async () => {
    if (!isSupabaseConfigured) {
      setLoading(false);
      return;
    }
    setLoading(true);
    try {
      // Liste récursive depuis la racine
      const allFiles: StoredFile[] = [];
      const indexedMap = await fetchIndexedMap();

      // Lister tous les types (dossiers racine)
      const rootItems = await listAllStorageObjects("", { column: "name", order: "asc" });

      for (const item of rootItems ?? []) {
        if (item.name === ".emptyFolderPlaceholder") continue;
        if (!item.metadata) {
          // C'est un dossier (type)
          const yearItems = await listAllStorageObjects(item.name, { column: "name", order: "asc" });

          for (const yearItem of yearItems ?? []) {
            if (yearItem.name === ".emptyFolderPlaceholder") continue;
            if (!yearItem.metadata) {
              // C'est un sous-dossier (année)
              const prefix = `${item.name}/${yearItem.name}`;
              const pdfItems = await listAllStorageObjects(prefix, { column: "created_at", order: "desc" });

              for (const pdf of pdfItems ?? []) {
                // Dot-prefixed objects are internal staging/backup artifacts, not user PDFs.
                if (pdf.name === ".emptyFolderPlaceholder" || pdf.name.startsWith(".")) continue;
                const fullPath = `${prefix}/${pdf.name}`;
                allFiles.push({
                  name: pdf.name,
                  path: fullPath,
                  size: pdf.metadata?.size ?? 0,
                  created_at: pdf.created_at ?? "",
                  indexed: !!indexedMap[fullPath],
                  chunk_count: indexedMap[fullPath],
                });
              }
            } else {
              // Fichier directement dans le dossier type (ancien format)
              const fullPath = `${item.name}/${yearItem.name}`;
              allFiles.push({
                name: yearItem.name,
                path: fullPath,
                size: yearItem.metadata?.size ?? 0,
                created_at: yearItem.created_at ?? "",
                indexed: !!indexedMap[fullPath],
                chunk_count: indexedMap[fullPath],
              });
            }
          }
        } else {
          // Fichier à la racine (ancien format plat)
          allFiles.push({
            name: item.name,
            path: item.name,
            size: item.metadata?.size ?? 0,
            created_at: item.created_at ?? "",
            indexed: !!indexedMap[item.name],
            chunk_count: indexedMap[item.name],
          });
        }
      }

      setFiles(allFiles);
    } catch (err) {
      console.error(err);
    } finally {
      setLoading(false);
    }
  };

  const scanTemporaryStorageObjects = async () => {
    setScanningTemporaryObjects(true);
    try {
      const result = await callStorageMutation({ action: "storage-artifacts-diagnostic" });
      if (!Array.isArray(result.artifacts)) throw new Error("Réponse de diagnostic invalide.");
      setTemporaryObjects(result.artifacts as TemporaryStorageObject[]);
      toast.success(`${result.artifacts.length} objet(s) temporaire(s) diagnostiqué(s). Aucune modification effectuée.`);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Impossible de diagnostiquer les fichiers temporaires.");
    } finally {
      setScanningTemporaryObjects(false);
    }
  };

  const setStatus = (path: string, status: FileStatus) => {
    setFileStatuses((prev) => ({ ...prev, [path]: status }));
  };

  const extractNativeText = async (arrayBuffer: ArrayBuffer): Promise<string> => {
    const pdf = await pdfjsLib.getDocument({ data: new Uint8Array(arrayBuffer.slice(0)) }).promise;
    const pages: string[] = [];
    for (let i = 1; i <= pdf.numPages; i++) {
      const page = await pdf.getPage(i);
      const content = await page.getTextContent();
      pages.push(content.items.map((item: any) => item.str).join(" "));
    }
    return pages.join("\n").trim();
  };

  // Nettoie l'image rendue pour l'OCR : niveaux de gris puis étirement de
  // contraste (fonds gris de fax), ou binarisation par seuil d'Otsu.
  const enhanceCanvas = (
    ctx: CanvasRenderingContext2D,
    width: number,
    height: number,
    binarize: boolean
  ) => {
    const img = ctx.getImageData(0, 0, width, height);
    const d = img.data;
    const total = width * height;
    const hist = new Array(256).fill(0);
    for (let i = 0; i < d.length; i += 4) {
      const g = (d[i] * 0.299 + d[i + 1] * 0.587 + d[i + 2] * 0.114) | 0;
      d[i] = d[i + 1] = d[i + 2] = g;
      hist[g]++;
    }
    if (binarize) {
      let sum = 0;
      for (let v = 0; v < 256; v++) sum += v * hist[v];
      let sumB = 0;
      let wB = 0;
      let best = -1;
      let threshold = 128;
      for (let v = 0; v < 256; v++) {
        wB += hist[v];
        if (wB === 0) continue;
        const wF = total - wB;
        if (wF === 0) break;
        sumB += v * hist[v];
        const mB = sumB / wB;
        const mF = (sum - sumB) / wF;
        const between = wB * wF * (mB - mF) * (mB - mF);
        if (between > best) { best = between; threshold = v; }
      }
      for (let i = 0; i < d.length; i += 4) {
        d[i] = d[i + 1] = d[i + 2] = d[i] <= threshold ? 0 : 255;
      }
    } else {
      let lo = 0;
      let hi = 255;
      let acc = 0;
      for (let v = 0; v < 256; v++) { acc += hist[v]; if (acc >= total * 0.02) { lo = v; break; } }
      acc = 0;
      for (let v = 0; v < 256; v++) { acc += hist[v]; if (acc >= total * 0.98) { hi = v; break; } }
      const range = Math.max(1, hi - lo);
      for (let i = 0; i < d.length; i += 4) {
        const g = Math.max(0, Math.min(255, ((d[i] - lo) * 255) / range));
        d[i] = d[i + 1] = d[i + 2] = g;
      }
    }
    ctx.putImageData(img, 0, 0);
  };

  // Rend la page en visant ~2400 px de large (≈ 290 DPI pour un A4) au lieu
  // d'un agrandissement fixe x2, nettoie l'image, puis la pivote si besoin
  // (les scans insérés de côté ou à l'envers sont ainsi reconnus).
  const ocrPage = async (
    worker: Awaited<ReturnType<typeof createWorker>>,
    page: pdfjsLib.PDFPageProxy,
    cfg: OcrConfig
  ): Promise<string> => {
    const base = page.getViewport({ scale: 1 });
    const scale = Math.min(4, Math.max(2, 2400 / base.width));
    const viewport = page.getViewport({ scale });
    const src = document.createElement("canvas");
    src.width = viewport.width;
    src.height = viewport.height;
    const sctx = src.getContext("2d")!;
    await page.render({ canvasContext: sctx as any, viewport }).promise;
    enhanceCanvas(sctx, src.width, src.height, cfg.binarize);
    let canvas = src;
    if (cfg.deg) {
      const rotated = document.createElement("canvas");
      rotated.width = cfg.deg % 180 === 0 ? src.width : src.height;
      rotated.height = cfg.deg % 180 === 0 ? src.height : src.width;
      const rctx = rotated.getContext("2d")!;
      rctx.translate(rotated.width / 2, rotated.height / 2);
      rctx.rotate((cfg.deg * Math.PI) / 180);
      rctx.drawImage(src, -src.width / 2, -src.height / 2);
      canvas = rotated;
    }
    const { data } = await worker.recognize(canvas);
    return data.text;
  };

  const extractText = async (
    arrayBuffer: ArrayBuffer,
    onProgress: (msg: string) => void
  ): Promise<{ text: string; usedOcr: boolean }> => {
    onProgress("Extraction du texte...");
    const native = await extractNativeText(arrayBuffer);
    const density = letterDensity(native);
    console.log(`[PDF] texte natif extrait : ${native.length} caractères, densité de lettres ${(density * 100).toFixed(0)} %`);
    if (native.length >= 100 && density >= 0.5) return { text: native, usedOcr: false };

    if (native.length >= 100) {
      onProgress(`Texte natif illisible (${(density * 100).toFixed(0)} % de lettres) — passage à l'OCR...`);
    } else {
      onProgress("PDF scanné — chargement de l'OCR...");
    }
    const pdf = await pdfjsLib.getDocument({ data: new Uint8Array(arrayBuffer.slice(0)) }).promise;

    let worker: Awaited<ReturnType<typeof createWorker>> | null = null;
    try {
      worker = await createWorker("fra", 1, {
        logger: (m: any) => {
          if (m.status === "recognizing text" && m.progress) {
            onProgress(`OCR en cours... ${Math.round(m.progress * 100)}%`);
          }
        },
      });

      // Calibrage sur la première page : on teste 4 orientations x 2
      // traitements d'image et on garde la combinaison qui produit le texte
      // le plus vraisemblable. Sortie immédiate si la lecture est nette.
      const configs: OcrConfig[] = [
        { deg: 0, binarize: false },
        { deg: 0, binarize: true },
        { deg: 90, binarize: false },
        { deg: 90, binarize: true },
        { deg: 180, binarize: false },
        { deg: 180, binarize: true },
        { deg: 270, binarize: false },
        { deg: 270, binarize: true },
      ];
      const score = (t: string): number => frenchHits(t) * Math.log10(Math.max(10, t.length));
      let best = configs[0];
      let bestScore = -1;
      const page1 = await pdf.getPage(1);
      for (let c = 0; c < configs.length; c++) {
        const cfg = configs[c];
        onProgress(`Calibrage OCR ${c + 1}/${configs.length} (orientation ${cfg.deg}°${cfg.binarize ? ", binaire" : ""})...`);
        const sample = await ocrPage(worker, page1, cfg);
        const s = score(sample);
        if (s > bestScore) { bestScore = s; best = cfg; }
        if (c === 0 && frenchHits(sample) >= 15 && sample.length >= 300) break;
      }
      console.log(`[OCR] calibrage retenu : orientation ${best.deg}°, binarisation=${best.binarize}, score=${bestScore.toFixed(1)}`);

      const texts: string[] = [];
      for (let i = 1; i <= pdf.numPages; i++) {
        onProgress(`OCR page ${i}/${pdf.numPages}...`);
        const page = await pdf.getPage(i);
        texts.push(await ocrPage(worker, page, best));
      }

      const text = texts.join("\n").trim();
      const ocrDensity = letterDensity(text);
      const hits = frenchHits(text);
      console.log(`[OCR] texte extrait : ${text.length} caractères, densité de lettres ${(ocrDensity * 100).toFixed(0)} %, mots-outils reconnus ${hits}`);
      if (text.length < 50) throw new Error(`OCR échoué — seulement ${text.length} caractères reconnus`);
      if (ocrDensity < 0.3 || hits < 6) {
        throw new Error("OCR illisible — le document est probablement une image de trop mauvaise qualité pour être indexé. Rescannez-le en 300 DPI ou fournissez un PDF contenant déjà le texte.");
      }
      return { text, usedOcr: true };
    } finally {
      await worker?.terminate();
    }
  };

  const uploadAndIndex = async (file: File) => {
    const storagePath = selectedType === "CSE"
      ? `${selectedType}/${selectedYear}/${sanitizeStorageKey(file.name)}`
      : `${selectedType}/${sanitizeStorageKey(file.name)}`;
    const displayName = file.name;
    const slash = storagePath.lastIndexOf("/");
    const parentPath = slash >= 0 ? storagePath.slice(0, slash) : "";
    const targetName = slash >= 0 ? storagePath.slice(slash + 1) : storagePath;
    const operationId = crypto.randomUUID();
    const stagingPath = `${parentPath ? parentPath + "/" : ""}.${targetName}.upload-${operationId}`;
    const backupPath = `${parentPath ? parentPath + "/" : ""}.${targetName}.backup-${operationId}`;
    let stagingUploaded = false;
    let oldFileExists = false;
    let targetStateKnown = false;
    let oldFileBackedUp = false;
    let indexCommitted = false;
    let indexOutcomeUnknown = false;
    let lockAttempted = false;
    let lockAcquired = false;
    const lockToken = crypto.randomUUID();

    setStatus(storagePath, { path: storagePath, status: "uploading", message: "Préparation du remplacement sécurisé..." });

    try {
      const authHeader = await getAuthHeader();
      await uploadPdfToStaging(file, storagePath, stagingPath);
      stagingUploaded = true;

      setStatus(storagePath, { path: storagePath, status: "indexing", message: "Extraction du texte..." });
      const arrayBuffer = await file.arrayBuffer();
      const { text, usedOcr } = await extractText(arrayBuffer, (msg) =>
        setStatus(storagePath, { path: storagePath, status: "indexing", message: msg })
      );

      // Acquire the distributed lock only after extraction/OCR, which can take
      // a long time. Re-check the target while holding the lock before any move.
      // Mark the attempt before sending: the server may acquire the lock
      // even if the response is lost. Releasing with our token is safe/no-op
      // if acquisition never committed or another token owns the lock.
      lockAttempted = true;
      const lockResponse = await fetch(EDGE_FUNCTION_URL, {
        method: "POST",
        headers: { ...authHeader, "Content-Type": "application/json" },
        body: JSON.stringify({ action: "lock-acquire", filename: storagePath, token: lockToken }),
      });
      const lockResult = await lockResponse.json().catch(() => ({}));
      if (!lockResponse.ok) {
        // A definitive HTTP rejection means this request did not acquire the lock.
        // Keep the flag set only for transport failures where acquisition is uncertain.
        lockAttempted = false;
        throw new Error(lockResult.error ?? "Impossible de verrouiller ce PDF.");
      }
      lockAcquired = true;

      const { data: siblings, error: listError } = await supabase.storage
        .from("pv-documents")
        .list(parentPath, { search: targetName, limit: 100 });
      if (listError) throw listError;
      oldFileExists = (siblings ?? []).some((item) => item.name === targetName && !!item.metadata);
      targetStateKnown = true;

      if (oldFileExists) {
        await movePdfOnServer(storagePath, storagePath, backupPath, lockToken, authHeader);
        oldFileBackedUp = true;
      }

      await movePdfOnServer(storagePath, stagingPath, storagePath, lockToken, authHeader);

      setStatus(storagePath, { path: storagePath, status: "indexing", message: "Indexation atomique..." });
      indexOutcomeUnknown = true;
      const resp = await fetch(EDGE_FUNCTION_URL, {
        method: "POST",
        headers: { ...authHeader, "Content-Type": "application/json" },
        body: JSON.stringify({ text, filename: storagePath, original_filename: displayName, lockToken }),
      });
      if (!resp.ok) {
        // A 4xx validation response occurs before the RPC; 5xx/gateway errors
        // may happen after commit, so preserve the new PDF and backup.
        if (resp.status >= 400 && resp.status < 500) indexOutcomeUnknown = false;
        const result = await resp.json().catch(() => ({}));
        throw new Error(result.error ?? "Erreur serveur");
      }
      const result = await resp.json();
      if (!Number.isInteger(result.chunks_indexed) || result.chunks_indexed <= 0) {
        // A 2xx response with an invalid payload may follow a committed RPC.
        // Keep the backup and new PDF; do not perform a destructive rollback.
        throw new Error("Réponse d'indexation invalide : résultat à vérifier avant toute nouvelle tentative.");
      }
      indexOutcomeUnknown = false;
      indexCommitted = true;

      if (oldFileBackedUp) {
        try {
          await removePdfOnServer(storagePath, backupPath, lockToken, authHeader);
        } catch {
          toast.error("Le nouveau PDF est indexé, mais la sauvegarde de l'ancien fichier n'a pas pu être supprimée. Signalez-le à l'administrateur.");
        }
      }

      setStatus(storagePath, {
        path: storagePath,
        status: "done",
        message: `${result.chunks_indexed} sections indexées${usedOcr ? " (via OCR)" : ""}`,
      });
      await loadFiles();
    } catch (err) {
      const rollbackErrors: string[] = [];
      if (!lockAcquired && stagingUploaded) {
        // A server-side remove requires the document lock. Acquire it only for
        // cleanup; if another operation owns the document, leave staging intact.
        try {
          const cleanupLock = await callStorageMutation({
            action: "lock-acquire", filename: storagePath, token: lockToken,
          });
          void cleanupLock;
          lockAcquired = true;
          await removePdfOnServer(storagePath, stagingPath, lockToken);
        } catch (cleanupError) {
          rollbackErrors.push(`fichier temporaire conservé (nettoyage serveur impossible) : ${cleanupError instanceof Error ? cleanupError.message : "erreur inconnue"}`);
        }
      }
      if (lockAcquired && !indexCommitted && !indexOutcomeUnknown) {
        // Reconcile actual Storage state: a move may complete even if its response is lost.
        const { data: currentObjects, error: reconcileError } = await supabase.storage
          .from("pv-documents")
          .list(parentPath, { search: targetName, limit: 100 });
        if (reconcileError) {
          rollbackErrors.push(`état Storage impossible à vérifier : ${reconcileError.message}; aucun fichier n'a été supprimé`);
        } else {
          const names = new Set((currentObjects ?? []).filter((item) => !!item.metadata).map((item) => item.name));
          const targetExists = names.has(targetName);
          const stagingExists = names.has(`.${targetName}.upload-${operationId}`);
          const backupExists = names.has(`.${targetName}.backup-${operationId}`);
          if (backupExists && targetExists) {
            try {
              await removePdfOnServer(storagePath, storagePath, lockToken);
              await movePdfOnServer(storagePath, backupPath, storagePath, lockToken);
            } catch (rollbackError) {
              rollbackErrors.push(`restauration/remplacement : ${rollbackError instanceof Error ? rollbackError.message : "erreur inconnue"}; sauvegarde conservée si elle existe`);
            }
          } else if (backupExists && !targetExists) {
            try {
              await movePdfOnServer(storagePath, backupPath, storagePath, lockToken);
            } catch (restoreError) {
              rollbackErrors.push(`restauration de l'ancien PDF : ${restoreError instanceof Error ? restoreError.message : "erreur inconnue"}`);
            }
          } else if (!backupExists && targetExists && targetStateKnown && !oldFileExists) {
            try {
              await removePdfOnServer(storagePath, storagePath, lockToken);
            } catch (removeError) {
              rollbackErrors.push(`suppression du nouveau PDF : ${removeError instanceof Error ? removeError.message : "erreur inconnue"}`);
            }
          }
          if (stagingExists) {
            try {
              await removePdfOnServer(storagePath, stagingPath, lockToken);
            } catch (removeError) {
              rollbackErrors.push(`suppression du fichier temporaire : ${removeError instanceof Error ? removeError.message : "erreur inconnue"}`);
            }
          }
          if (backupExists && targetExists && rollbackErrors.length) {
            rollbackErrors.push("la sauvegarde de l'ancien PDF est conservée; intervention manuelle requise si la restauration n'a pas abouti");
          }
        }
      }

      const baseMessage = err instanceof Error ? err.message : "Erreur inconnue";
      const uncertainMessage = indexOutcomeUnknown
        ? " Réponse d'indexation incertaine : le nouveau PDF et la sauvegarde éventuelle sont conservés pour éviter de perdre une version. Vérifiez l'index avant toute nouvelle tentative."
        : "";
      setStatus(storagePath, {
        path: storagePath,
        status: "error",
        message: rollbackErrors.length
          ? `${baseMessage}. Attention : restauration incomplète (${rollbackErrors.join("; ")}).`
          : baseMessage + uncertainMessage,
      });
      await loadFiles();
    } finally {
      // En cas d'issue d'indexation incertaine, conserver le verrou jusqu'à expiration
      // évite qu'un second remplacement aggrave un état Storage/index incohérent.
      if (lockAcquired && !indexOutcomeUnknown) {
        try {
          const authHeader = await getAuthHeader();
          const releaseResponse = await fetch(EDGE_FUNCTION_URL, {
            method: "POST",
            headers: { ...authHeader, "Content-Type": "application/json" },
            body: JSON.stringify({ action: "lock-release", filename: storagePath, token: lockToken }),
          });
          if (!releaseResponse.ok) {
            toast.error("Le verrou du PDF n'a pas pu être libéré immédiatement ; il expirera automatiquement.");
          }
        } catch {
          toast.error("La libération du verrou est incertaine ; il expirera automatiquement.");
        }
      }
    }
  };

  const handleDrop = useCallback(
    async (e: React.DragEvent) => {
      e.preventDefault();
      setDragging(false);
      const pdfs = Array.from(e.dataTransfer.files).filter((f) => f.name.endsWith(".pdf"));
      for (const file of pdfs) await uploadAndIndex(file);
    },
    [selectedType, selectedYear]
  );

  const handleFileInput = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const pdfs = Array.from(e.target.files ?? []).filter((f) => f.name.endsWith(".pdf"));
    for (const file of pdfs) await uploadAndIndex(file);
    e.target.value = "";
  };

  const reindex = async (filePath: string) => {
    const lockToken = crypto.randomUUID();
    setStatus(filePath, { path: filePath, status: "indexing", message: "Verrouillage du document..." });
    try {
      const authHeader = await getAuthHeader();
      const result = await reindexDocument({
        filename: filePath,
        token: lockToken,
        acquireLock: async (filename, token) => {
          const response = await fetch(EDGE_FUNCTION_URL, {
            method: "POST",
            headers: { ...authHeader, "Content-Type": "application/json" },
            body: JSON.stringify({ action: "lock-acquire", filename, token }),
          });
          return { ok: response.ok, status: response.status, body: await response.json().catch(() => ({})) };
        },
        download: async (filename) => {
          setStatus(filename, { path: filename, status: "indexing", message: "Téléchargement..." });
          const { data, error } = await supabase.storage.from("pv-documents").download(filename);
          if (error || !data) throw new Error("Impossible de télécharger le fichier");
          return data;
        },
        extractText: async (file) => {
          const arrayBuffer = await file.arrayBuffer();
          setStatus(filePath, { path: filePath, status: "indexing", message: "Extraction du texte..." });
          const extracted = await extractText(arrayBuffer, (msg) =>
            setStatus(filePath, { path: filePath, status: "indexing", message: msg })
          );
          console.log(`[REINDEX] path=${filePath} text.length=${extracted.text?.length} usedOcr=${extracted.usedOcr}`);
          return extracted;
        },
        renewLock: async (filename, token) => {
          setStatus(filename, { path: filename, status: "indexing", message: "Renouvellement du verrou..." });
          const response = await fetch(EDGE_FUNCTION_URL, {
            method: "POST",
            headers: { ...authHeader, "Content-Type": "application/json" },
            body: JSON.stringify({ action: "lock-acquire", filename, token }),
          });
          return { ok: response.ok, status: response.status, body: await response.json().catch(() => ({})) };
        },
        index: async ({ filename, token, text }) => {
          setStatus(filename, { path: filename, status: "indexing", message: "Indexation..." });
          const response = await fetch(EDGE_FUNCTION_URL, {
            method: "POST",
            headers: { ...authHeader, "Content-Type": "application/json" },
            body: JSON.stringify({
              text,
              filename,
              original_filename: filename.split("/").pop(),
              lockToken: token,
            }),
          });
          return { ok: response.ok, status: response.status, body: await response.json().catch(() => ({})) };
        },
        releaseLock: async (filename, token) => {
          const response = await fetch(EDGE_FUNCTION_URL, {
            method: "POST",
            headers: { ...authHeader, "Content-Type": "application/json" },
            body: JSON.stringify({ action: "lock-release", filename, token }),
          });
          if (!response.ok) throw new Error(`HTTP ${response.status}`);
        },
        onReleaseError: () => {
          toast.error("La libération du verrou est incertaine ; il expirera automatiquement.");
        },
      });

      setStatus(filePath, {
        path: filePath,
        status: "done",
        message: `${result.chunksIndexed} sections indexées${result.usedOcr ? " (via OCR)" : ""}`,
      });
      await loadFiles();
    } catch (err) {
      const outcomeUnknown = err instanceof Error &&
        "outcomeUnknown" in err && err.outcomeUnknown === true;
      setStatus(filePath, {
        path: filePath,
        status: "error",
        message: (err instanceof Error ? err.message : "Erreur") +
          (outcomeUnknown ? " Réponse d'indexation incertaine : le verrou est conservé jusqu'à son expiration." : ""),
      });
    }
  };

  const cleanOrphanedEntries = async () => {
    setCleaningOrphans(true);
    try {
      const storagePaths = new Set<string>();
      const rootItems = await listAllStorageObjects("", { column: "name", order: "asc" });
      for (const item of rootItems ?? []) {
        if (item.name === ".emptyFolderPlaceholder") continue;
        if (!item.metadata) {
          const yearItems = await listAllStorageObjects(item.name);
          for (const yearItem of yearItems ?? []) {
            if (yearItem.name === ".emptyFolderPlaceholder") continue;
            if (!yearItem.metadata) {
              const prefix = `${item.name}/${yearItem.name}`;
              const pdfItems = await listAllStorageObjects(prefix);
              for (const pdf of pdfItems ?? []) {
                if (pdf.name !== ".emptyFolderPlaceholder") storagePaths.add(`${prefix}/${pdf.name}`);
              }
            } else storagePaths.add(`${item.name}/${yearItem.name}`);
          }
        } else storagePaths.add(item.name);
      }

      const indexedMap = await fetchIndexedMap();
      const orphans = Object.keys(indexedMap).filter((f) => !storagePaths.has(f));
      if (orphans.length === 0) {
        toast.success("Aucune entrée orpheline trouvée — tout est cohérent.");
        return;
      }

      const authHeader = await getAuthHeader();
      const results = await mapWithConcurrency(orphans, 5, async (filename) => {
        const token = crypto.randomUUID();
        let acquired = false;
        let outcomeUnknown = false;
        try {
          const response = await fetch(EDGE_FUNCTION_URL, {
            method: "POST",
            headers: { ...authHeader, "Content-Type": "application/json" },
            body: JSON.stringify({ action: "lock-acquire", filename, token }),
          });
          if (!response.ok) return { ok: false, skipped: response.status === 409 };
          acquired = true;
          const slash = filename.lastIndexOf("/");
          const parentPath = slash >= 0 ? filename.slice(0, slash) : "";
          const targetName = slash >= 0 ? filename.slice(slash + 1) : filename;
          const { data: currentObjects, error: listError } = await supabase.storage
            .from("pv-documents").list(parentPath, { search: targetName, limit: 100 });
          if (listError) throw listError;
          // The initial orphan scan is only a candidate list. Re-check under
          // the lock so a concurrent upload cannot have made the file live.
          if ((currentObjects ?? []).some((item) => item.name === targetName && !!item.metadata)) {
            return { ok: false, skipped: true };
          }
          outcomeUnknown = true;
          const deleteResponse = await fetch(EDGE_FUNCTION_URL, {
            method: "POST",
            headers: { ...authHeader, "Content-Type": "application/json" },
            body: JSON.stringify({ action: "delete-index", filename, token }),
          });
          if (!deleteResponse.ok) throw new Error("Suppression de l'index refusée par le serveur");
          outcomeUnknown = false;
          return { ok: true, skipped: false };
        } catch {
          return { ok: false, skipped: false };
        } finally {
          if (acquired && !outcomeUnknown) {
            try {
              const releaseResponse = await fetch(EDGE_FUNCTION_URL, {
                method: "POST",
                headers: { ...authHeader, "Content-Type": "application/json" },
                body: JSON.stringify({ action: "lock-release", filename, token }),
              });
              if (!releaseResponse.ok) {
                console.warn(`[PV] Échec de libération du verrou pour ${filename} : HTTP ${releaseResponse.status}`);
              }
            } catch {
              // Le verrou expirera automatiquement si sa libération échoue.
            }
          }
        }
      });
      const deleted = results.filter((r) => r.ok).length;
      const skipped = results.filter((r) => r.skipped).length;
      const failed = results.length - deleted - skipped;
      if (failed || skipped) {
        toast.warning(`${deleted} entrée(s) supprimée(s), ${skipped} verrou(s) occupé(s), ${failed} échec(s). Rechargez puis réessayez.`);
      } else toast.success(`${deleted} entrée(s) orpheline(s) supprimée(s) de l'index.`);
      await loadFiles();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Erreur lors du nettoyage");
    } finally {
      setCleaningOrphans(false);
    }
  };

  const purgeRootDuplicates = async () => {
    // A canonical filename match is only a heuristic, not proof that two
    // PDFs have identical bytes. Keep the destructive purge disabled until
    // server-side SHA-256 comparison is implemented and tested.
    toast.warning("Purge automatique suspendue : l'identité des PDF doit être vérifiée par empreinte de contenu.");
    return;
    if (rootDuplicates.length === 0) {
      toast.info("Aucun doublon racine détecté — rien à purger.");
      return;
    }
    setPurgingDuplicates(true);
    try {
      const candidates = rootDuplicates.map((duplicate) => ({ filename: duplicate.path, twin: duplicate.twin }));
      const authHeader = await getAuthHeader();
      const results = await mapWithConcurrency(candidates, 5, async ({ filename, twin }) => {
        const token = crypto.randomUUID();
        let acquired = false;
        let outcomeUnknown = false;
        try {
          const response = await fetch(EDGE_FUNCTION_URL, {
            method: "POST",
            headers: { ...authHeader, "Content-Type": "application/json" },
            body: JSON.stringify({ action: "lock-acquire", filename, token }),
          });
          if (!response.ok) return { ok: false, skipped: response.status === 409 };
          acquired = true;

          // Revalidate both copies while holding the root-file lock. The initial
          // duplicate list may be stale if either file changed during confirmation.
          const twinSlash = twin.lastIndexOf("/");
          const twinParent = twinSlash >= 0 ? twin.slice(0, twinSlash) : "";
          const twinName = twinSlash >= 0 ? twin.slice(twinSlash + 1) : twin;
          const { data: rootNow, error: rootCheckError } = await supabase.storage
            .from("pv-documents").list("", { search: filename, limit: 100 });
          if (rootCheckError) throw rootCheckError;
          const { data: twinNow, error: twinCheckError } = await supabase.storage
            .from("pv-documents").list(twinParent, { search: twinName, limit: 100 });
          if (twinCheckError) throw twinCheckError;
          const rootStillExists = (rootNow ?? []).some((item) => item.name === filename && !!item.metadata);
          const twinStillExists = (twinNow ?? []).some((item) => item.name === twinName && !!item.metadata);
          if (!rootStillExists || !twinStillExists) return { ok: false, skipped: true };

          // Retire d'abord la référence DB : aucun objet encore indexé
          // ne doit être supprimé du Storage. Si Storage échoue ensuite,
          // le PDF reste présent mais non indexé, donc récupérable.
          outcomeUnknown = true;
          const deleteResponse = await fetch(EDGE_FUNCTION_URL, {
            method: "POST",
            headers: { ...authHeader, "Content-Type": "application/json" },
            body: JSON.stringify({ action: "delete-index", filename, token }),
          });
          if (!deleteResponse.ok) throw new Error("Suppression de l'index refusée par le serveur");
          await removePdfOnServer(filename, filename, token, authHeader);
          outcomeUnknown = false;
          return { ok: true, skipped: false };
        } catch {
          return { ok: false, skipped: false };
        } finally {
          if (acquired && !outcomeUnknown) {
            try {
              const releaseResponse = await fetch(EDGE_FUNCTION_URL, {
                method: "POST",
                headers: { ...authHeader, "Content-Type": "application/json" },
                body: JSON.stringify({ action: "lock-release", filename, token }),
              });
              if (!releaseResponse.ok) {
                console.warn(`[PV] Échec de libération du verrou pour ${filename} : HTTP ${releaseResponse.status}`);
              }
            } catch {
              // Le verrou expirera automatiquement si sa libération échoue.
            }
          }
        }
      });
      const deleted = results.filter((r) => r.ok).length;
      const skipped = results.filter((r) => r.skipped).length;
      const failed = results.length - deleted - skipped;
      if (failed || skipped) {
        toast.error(`${deleted} doublon(s) supprimé(s), ${skipped} verrou(s) occupé(s), ${failed} échec(s). Les opérations incertaines conservent leur verrou.`);
      } else toast.success(`${deleted} doublon(s) racine supprimé(s) — fichiers et index nettoyés.`);
      await loadFiles();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Erreur pendant la purge des doublons");
    } finally {
      setPurgingDuplicates(false);
    }
  };

  // Mise à jour du code d'accès partagé à la recherche (sans compte).
  // Le code est vérifié et haché côté serveur : il ne transite jamais en
  // clair dans la base et n'est jamais relu par l'interface.
  const updateAccessCode = async () => {
    const code = accessCodeDraft.trim();
    if (code.length < 4) {
      toast.error("Le code doit contenir au moins 4 caractères.");
      return;
    }
    setSavingAccessCode(true);
    try {
      const authHeader = await getAuthHeader();
      const resp = await fetch(`${EDGE_FUNCTION_URL}/set-code`, {
        method: "POST",
        headers: { ...authHeader, "Content-Type": "application/json" },
        body: JSON.stringify({ code }),
      });
      const result = await resp.json();
      if (!resp.ok) throw new Error(result.error ?? "Erreur serveur");
      setAccessCodeDraft("");
      toast.success("Code d'accès mis à jour — actif immédiatement pour les nouvelles recherches.");
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Erreur lors de la mise à jour du code");
    } finally {
      setSavingAccessCode(false);
    }
  };

  const deleteFile = async (filePath: string) => {
    const lockToken = crypto.randomUUID();
    let lockAcquired = false;
    let deletionOutcomeUnknown = false;
    try {
      const authHeader = await getAuthHeader();
      const lockResponse = await fetch(EDGE_FUNCTION_URL, {
        method: "POST",
        headers: { ...authHeader, "Content-Type": "application/json" },
        body: JSON.stringify({ action: "lock-acquire", filename: filePath, token: lockToken }),
      });
      const lockResult = await lockResponse.json().catch(() => ({}));
      if (!lockResponse.ok) throw new Error(lockResult.error ?? "Impossible de verrouiller ce PDF.");
      lockAcquired = true;

      // Retire d'abord l'index sous verrou. Le Storage n'est supprimé
      // qu'après confirmation de cette première mutation.
      deletionOutcomeUnknown = true;
      const deleteIndexResponse = await fetch(EDGE_FUNCTION_URL, {
        method: "POST",
        headers: { ...authHeader, "Content-Type": "application/json" },
        body: JSON.stringify({ action: "delete-index", filename: filePath, token: lockToken }),
      });
      if (!deleteIndexResponse.ok) {
        throw new Error("L'index du PDF n'a pas pu être supprimé ; le fichier Storage est conservé.");
      }
      await removePdfOnServer(filePath, filePath, lockToken, authHeader);

      deletionOutcomeUnknown = false;
      setFileStatuses((prev) => {
        const next = { ...prev };
        delete next[filePath];
        return next;
      });
      setFileToDelete(null);
      toast.success("PDF et index supprimés.");
      await loadFiles();
    } catch (err) {
      toast.error((err instanceof Error ? err.message : "Erreur lors de la suppression du PDF.") +
        (deletionOutcomeUnknown ? " L'état de suppression peut être partiel : le verrou est conservé jusqu'à son expiration." : ""));
      await loadFiles();
    } finally {
      if (lockAcquired && !deletionOutcomeUnknown) {
        try {
          const authHeader = await getAuthHeader();
          const releaseResponse = await fetch(EDGE_FUNCTION_URL, {
            method: "POST",
            headers: { ...authHeader, "Content-Type": "application/json" },
            body: JSON.stringify({ action: "lock-release", filename: filePath, token: lockToken }),
          });
          if (!releaseResponse.ok) {
            toast.error("Le verrou du PDF n'a pas pu être libéré immédiatement ; il expirera automatiquement.");
          }
        } catch {
          toast.error("La libération du verrou est incertaine ; il expirera automatiquement.");
        }
      }
    }
  };

  const formatSize = (bytes: number) => {
    if (bytes < 1024) return `${bytes} o`;
    if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(0)} Ko`;
    return `${(bytes / 1024 / 1024).toFixed(1)} Mo`;
  };

  // Groupement par type/année
  const grouped: Record<string, Record<string, StoredFile[]>> = {};
  for (const f of files) {
    const parts = f.path.split("/");
    const type = parts.length >= 3 ? parts[0] : "Racine";
    const year = parts.length >= 3 ? parts[1] : "";
    if (!grouped[type]) grouped[type] = {};
    if (!grouped[type][year]) grouped[type][year] = [];
    grouped[type][year].push(f);
  }

  const nonIndexed = files.filter((f) => !f.indexed);

  // Doublons racine recalculés à chaque chargement (plus de liste figée en dur).
  const rootDuplicates = findRootDuplicates(files);

  return (
    <div className="p-6 max-w-5xl mx-auto space-y-6">
      <ConfirmDialog
        open={confirmCleanOrphans}
        onOpenChange={setConfirmCleanOrphans}
        title="Nettoyer les entrées orphelines ?"
        description="Supprimer de l'index tous les documents dont le fichier n'existe plus dans le stockage ?"
        confirmLabel="Nettoyer"
        onConfirm={() => void cleanOrphanedEntries()}
      />
      <ConfirmDialog
        open={confirmPurgeDuplicates}
        onOpenChange={setConfirmPurgeDuplicates}
        title={`Purger ${rootDuplicates.length} doublon(s) racine ?`}
        description={`Une copie identique existe déjà dans les dossiers typés. Fichiers et index seront supprimés : ${rootDuplicates.map((d) => d.path).join(", ")}`}
        confirmLabel="Purger"
        onConfirm={() => void purgeRootDuplicates()}
      />
      <ConfirmDialog
        open={Boolean(fileToDelete)}
        onOpenChange={(open) => { if (!open) setFileToDelete(null); }}
        title="Supprimer ce fichier ?"
        description="Supprimer ce fichier et ses données d'indexation ?"
        confirmLabel="Supprimer"
        onConfirm={() => { if (fileToDelete) void deleteFile(fileToDelete); }}
      />
      <div>
        <h1 className="text-2xl font-bold text-slate-900">Dépôt des PV du CSE</h1>
        <p className="text-slate-500 mt-1">
          Déposez vos PDF ici pour les indexer et les rendre consultables via la recherche.
        </p>
      </div>

      {/* Sélecteur dossier */}
      <div className="flex items-center gap-3 p-4 bg-slate-50 rounded-lg border border-slate-200">
        <Folder className="w-5 h-5 text-slate-400 shrink-0" />
        <span className="text-sm font-medium text-slate-700">Dossier de destination :</span>
        <select
          value={selectedType}
          onChange={(e) => setSelectedType(e.target.value)}
          className="text-sm border border-slate-300 rounded px-2 py-1 bg-white focus:outline-none focus:ring-2 focus:ring-blue-300"
        >
          {TYPES.map((t) => <option key={t} value={t}>{t}</option>)}
        </select>
        {selectedType === "CSE" && (
          <>
            <ChevronRight className="w-4 h-4 text-slate-400" />
            <select
              value={selectedYear}
              onChange={(e) => setSelectedYear(e.target.value)}
              className="text-sm border border-slate-300 rounded px-2 py-1 bg-white focus:outline-none focus:ring-2 focus:ring-blue-300"
            >
              {YEARS.map((y) => <option key={y} value={y}>{y}</option>)}
            </select>
          </>
        )}
        <span className="text-xs text-slate-400 ml-1">
          → {selectedType === "CSE" ? `CSE/${selectedYear}/` : `${selectedType}/`}
        </span>
      </div>

      {/* Zone de dépôt */}
      <div
        onDragOver={(e) => { e.preventDefault(); setDragging(true); }}
        onDragLeave={() => setDragging(false)}
        onDrop={handleDrop}
        className={`border-2 border-dashed rounded-xl p-10 text-center transition-colors ${
          dragging
            ? "border-blue-500 bg-blue-50"
            : "border-slate-300 hover:border-slate-400 bg-slate-50"
        }`}
      >
        <CloudUpload className="w-10 h-10 text-slate-400 mx-auto mb-3" />
        <p className="text-base font-medium text-slate-700 mb-1">
          Glissez-déposez vos PDF ici
        </p>
        <p className="text-xs text-slate-500 mb-3">
          Seront déposés dans <span className="font-mono bg-white border border-slate-200 rounded px-1">{selectedType === "CSE" ? `CSE/${selectedYear}/` : `${selectedType}/`}</span>
        </p>
        <label>
          <Button variant="outline" className="cursor-pointer" asChild>
            <span>
              <Upload className="w-4 h-4 mr-2" />
              Parcourir les fichiers
            </span>
          </Button>
          <input
            type="file"
            accept=".pdf"
            multiple
            className="hidden"
            onChange={handleFileInput}
          />
        </label>
        <p className="text-xs text-slate-400 mt-3">PDF uniquement · 25 Mo max par fichier</p>
      </div>

      {/* Statuts en cours */}
      {Object.values(fileStatuses).length > 0 && (
        <div className="space-y-2">
          {Object.values(fileStatuses).map((s) => (
            <Alert
              key={s.path}
              variant={s.status === "error" ? "destructive" : "default"}
            >
              {s.status === "uploading" || s.status === "indexing" ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : s.status === "done" ? (
                <CheckCircle2 className="h-4 w-4 text-green-600" />
              ) : (
                <AlertCircle className="h-4 w-4" />
              )}
              <AlertDescription>
                <span className="font-medium">{s.path}</span> — {s.message}
              </AlertDescription>
            </Alert>
          ))}
        </div>
      )}

      {/* Code d'accès partagé à la recherche */}
      <Card>
        <CardHeader className="pb-2">
          <CardTitle className="flex items-center gap-2 text-base">
            <KeyRound className="w-4 h-4" />
            Code d'accès partagé (recherche sans compte)
          </CardTitle>
        </CardHeader>
        <CardContent>
          <p className="text-xs text-slate-500 mb-3">
            Code commun à diffuser aux collègues pour utiliser la recherche sans compte.
            La modification est immédiate ; les navigateurs ayant mémorisé l'ancien code
            devront saisir le nouveau.
          </p>
          <div className="flex flex-wrap items-center gap-2">
            <input
              type="text"
              autoComplete="new-password"
              value={accessCodeDraft}
              onChange={(e) => setAccessCodeDraft(e.target.value)}
              placeholder="Nouveau code (4 caractères minimum)"
              className="flex-1 min-w-[12rem] max-w-xs text-sm border border-slate-300 rounded px-3 py-2 bg-white focus:outline-none focus:ring-2 focus:ring-blue-300"
            />
            <Button
              onClick={updateAccessCode}
              disabled={savingAccessCode || accessCodeDraft.trim().length < 4}
            >
              {savingAccessCode ? <Loader2 className="w-4 h-4 mr-2 animate-spin" /> : null}
              Mettre à jour le code
            </Button>
          </div>
        </CardContent>
      </Card>

      {/* Inventaire non destructif des fichiers temporaires */}
      <Card>
        <CardHeader className="flex flex-row items-center justify-between pb-2">
          <CardTitle className="text-base">Fichiers temporaires de sécurité</CardTitle>
          <Button
            variant="outline"
            size="sm"
            onClick={() => void scanTemporaryStorageObjects()}
            disabled={scanningTemporaryObjects || loading}
          >
            {scanningTemporaryObjects ? <Loader2 className="w-3 h-3 mr-1 animate-spin" /> : <RefreshCw className="w-3 h-3 mr-1" />}
            Inventorier
          </Button>
        </CardHeader>
        <CardContent>
          <p className="text-xs text-slate-500 mb-3">
            Inventaire en lecture seule des objets staging et backup. Aucun fichier n'est modifié ou supprimé.
          </p>
          {temporaryObjects.length === 0 ? (
            <p className="text-sm text-slate-400">Aucun inventaire effectué ou aucun objet temporaire détecté.</p>
          ) : (
            <div className="space-y-2">
              <p className="text-xs text-slate-500">{temporaryObjects.length} objet(s) détecté(s)</p>
              {temporaryObjects.map((item) => (
                <div key={item.path} className="rounded border border-slate-200 p-2 text-xs">
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-medium">{item.kind === "staging" ? "Staging" : "Backup"}</span>
                    <span className="text-slate-500">{formatSize(item.size)}</span>
                  </div>
                  <p className="font-mono break-all text-slate-700">{item.path}</p>
                  <p className="text-slate-500">{item.created_at ? new Date(item.created_at).toLocaleString("fr-FR") : "Date inconnue"}</p>
                  <p className="text-slate-600">PDF final : {item.final_exists === null ? "inconnu" : item.final_exists ? "présent" : "absent"} · Index : {item.indexed_chunks === null ? "inconnu" : `${item.indexed_chunks} section(s)`} · Verrou : {item.lock_active === null ? "inconnu" : item.lock_active ? "actif" : "inactif"}</p>
                </div>
              ))}
            </div>
          )}
        </CardContent>
      </Card>

      {/* Liste des fichiers groupés */}
      <Card>
        <CardHeader className="flex flex-row items-center justify-between pb-2">
          <CardTitle className="flex items-center gap-2 text-base">
            <FileText className="w-4 h-4" />
            Fichiers déposés ({files.length})
          </CardTitle>
          <div className="flex items-center gap-2">
            {nonIndexed.length > 0 && (
              <Button
                variant="outline"
                size="sm"
                onClick={async () => {
                  for (const f of nonIndexed) await reindex(f.path);
                }}
                className="text-xs"
              >
                <RefreshCw className="w-3 h-3 mr-1" />
                {`Tout ré-indexer (${nonIndexed.length})`}
              </Button>
            )}
            <Button
              variant="outline"
              size="sm"
              onClick={() => {
                if (rootDuplicates.length === 0) {
                  toast.info("Aucun doublon racine détecté — rien à purger.");
                  return;
                }
                setConfirmPurgeDuplicates(true);
              }}
              disabled={purgingDuplicates || loading || rootDuplicates.length === 0}
              className="text-xs text-red-700 border-red-300 hover:bg-red-50"
              title="Supprime les fichiers de la racine du bucket dont une copie identique existe déjà dans les dossiers typés (détection automatique par nom normalisé)"
            >
              {purgingDuplicates ? <Loader2 className="w-3 h-3 mr-1 animate-spin" /> : <Trash2 className="w-3 h-3 mr-1" />}
              {`Purger les doublons racine (${rootDuplicates.length})`}
            </Button>
            <Button
              variant="outline"
              size="sm"
              onClick={() => setConfirmCleanOrphans(true)}
              disabled={cleaningOrphans || loading}
              className="text-xs text-amber-700 border-amber-300 hover:bg-amber-50"
              title="Supprimer les entrées d'index dont le fichier n'existe plus dans le stockage"
            >
              {cleaningOrphans ? <Loader2 className="w-3 h-3 mr-1 animate-spin" /> : <ShieldCheck className="w-3 h-3 mr-1" />}
              Nettoyer les orphelins
            </Button>
            <Button variant="ghost" size="sm" onClick={loadFiles} disabled={loading}>
              <RefreshCw className={`w-4 h-4 ${loading ? "animate-spin" : ""}`} />
            </Button>
          </div>
        </CardHeader>
        <CardContent>
          {loading ? (
            <div className="flex items-center gap-2 text-slate-500 py-4">
              <Loader2 className="w-4 h-4 animate-spin" />
              <span>Chargement...</span>
            </div>
          ) : files.length === 0 ? (
            <p className="text-slate-400 text-sm py-4 text-center">
              Aucun fichier déposé pour l'instant
            </p>
          ) : (
            <div className="space-y-4">
              {Object.entries(grouped).map(([type, years]) => (
                <div key={type}>
                  <div className="flex items-center gap-2 mb-2">
                    <Folder className="w-4 h-4 text-blue-500" />
                    <span className="font-semibold text-slate-700 text-sm">{type}</span>
                  </div>
                  <div className="ml-4 space-y-3">
                    {Object.entries(years).sort(([a], [b]) => b.localeCompare(a)).map(([year, yearFiles]) => (
                      <div key={year}>
                        {year && (
                          <div className="flex items-center gap-1 mb-1">
                            <Folder className="w-3.5 h-3.5 text-slate-400" />
                            <span className="text-xs font-medium text-slate-500">{year}</span>
                          </div>
                        )}
                        <ul className="ml-4 divide-y border rounded-lg">
                          {yearFiles.map((file) => {
                            const status = fileStatuses[file.path];
                            const isProcessing = status?.status === "uploading" || status?.status === "indexing";
                            return (
                              <li key={file.path} className="flex items-center justify-between px-3 py-2.5 gap-4">
                                <div className="flex items-center gap-2 min-w-0">
                                  <FileText className="w-4 h-4 text-slate-400 shrink-0" />
                                  <div className="min-w-0">
                                    <p className="text-sm font-medium text-slate-800 truncate">{file.name}</p>
                                    <p className="text-xs text-slate-400">
                                      {formatSize(file.size)} · {new Date(file.created_at).toLocaleDateString("fr-FR")}
                                    </p>
                                  </div>
                                </div>
                                <div className="flex items-center gap-2 shrink-0">
                                  {isProcessing ? (
                                    <Badge variant="secondary" className="gap-1 text-xs">
                                      <Loader2 className="w-3 h-3 animate-spin" />
                                      {status?.status === "uploading" ? "Envoi..." : "Indexation..."}
                                    </Badge>
                                  ) : file.indexed ? (
                                    <Badge className="bg-green-100 text-green-800 hover:bg-green-100 gap-1 text-xs">
                                      <CheckCircle2 className="w-3 h-3" />
                                      {file.chunk_count} sections
                                    </Badge>
                                  ) : (
                                    <Badge variant="outline" className="text-orange-600 border-orange-300 text-xs">
                                      Non indexé
                                    </Badge>
                                  )}
                                  <Button
                                    variant="ghost"
                                    size="icon"
                                    onClick={() => reindex(file.path)}
                                    disabled={isProcessing}
                                    title="Re-indexer"
                                    className="h-7 w-7"
                                  >
                                    <RefreshCw className="w-3.5 h-3.5" />
                                  </Button>
                                  <Button
                                    variant="ghost"
                                    size="icon"
                                    onClick={() => setFileToDelete(file.path)}
                                    disabled={isProcessing}
                                    title="Supprimer"
                                    className="h-7 w-7 text-red-500 hover:text-red-700 hover:bg-red-50"
                                  >
                                    <Trash2 className="w-3.5 h-3.5" />
                                  </Button>
                                </div>
                              </li>
                            );
                          })}
                        </ul>
                      </div>
                    ))}
                  </div>
                </div>
              ))}
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  );
}

export default function AdminPVDepot() {
  return (
    <AdminAuthGuard allowedRoles={["admin", "representant", "gestionnaire_documents"]}>
      <AdminPVDepotContent />
    </AdminAuthGuard>
  );
}
