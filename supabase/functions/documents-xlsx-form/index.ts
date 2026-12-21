import { createClient } from "@supabase/supabase-js";
import ExcelJS from "exceljs";

// Formulaires de saisie vers les fichiers Excel du bucket "documents" :
//  - Suivi_EP_FO.xlsx                -> ajout d'une ligne dans "Suivi des EP <année>"
//  - Sondage_Reunion_FO_CSE2027.xlsx -> mise à jour de la ligne du titulaire pour une réunion
// Accès : membres connectés (JWT) OU invités avec code d'accès nominatif.
// verify_jwt est désactivé : l'authentification est faite ci-dessous.

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "POST, GET, OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type, Authorization, apikey, x-client-info",
};

const EP_FILE_NAME = "Suivi_EP_FO.xlsx";
const SONDAGE_FILE_NAME = "Sondage_Reunion_FO_CSE2027.xlsx";
const MEETING_SHEET_RE = /^\d{2}-\d{2}-\d{4}$/;

class HttpError extends Error {
  status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, "Content-Type": "application/json" },
  });
}

function readDefaultApiKey(dictionaryName: "SUPABASE_PUBLISHABLE_KEYS" | "SUPABASE_SECRET_KEYS"): string | null {
  const raw = Deno.env.get(dictionaryName);
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw) as Record<string, unknown>;
    const value = parsed.default;
    return typeof value === "string" && value.length > 0 ? value : null;
  } catch {
    console.error(`[documents-xlsx-form] Invalid ${dictionaryName} JSON`);
    return null;
  }
}

function serviceClient() {
  const url = Deno.env.get("SUPABASE_URL");
  const key = readDefaultApiKey("SUPABASE_SECRET_KEYS") ?? Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  if (!url || !key) throw new Error("Configuration Supabase serveur indisponible");
  return createClient(url, key, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
}

function anonClient() {
  const url = Deno.env.get("SUPABASE_URL");
  const key = readDefaultApiKey("SUPABASE_PUBLISHABLE_KEYS") ?? Deno.env.get("SUPABASE_ANON_KEY");
  if (!url || !key) throw new Error("Configuration Supabase Auth indisponible");
  return createClient(url, key, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
}

/* ------------------------------ Identité ------------------------------ */

async function getMember(authHeader: string) {
  if (!authHeader || !authHeader.toLowerCase().startsWith("bearer ")) return null;
  try {
    const { data: { user } } = await anonClient().auth.getUser(authHeader.slice(7).trim());
    return user ?? null;
  } catch {
    return null;
  }
}

async function memberName(userId: string, user: Record<string, unknown>): Promise<string> {
  const meta = (user?.user_metadata ?? {}) as Record<string, string>;
  let name = String(meta.full_name || meta.name || meta.display_name || "").trim();
  if (!name) {
    const { data } = await serviceClient()
      .from("profiles")
      .select("first_name,last_name")
      .eq("id", userId)
      .maybeSingle();
    if (data) name = ((data.first_name ?? "") + " " + (data.last_name ?? "")).trim();
  }
  return name || "Membre";
}

async function isAdminUser(userId: string): Promise<boolean> {
  const { data } = await serviceClient()
    .from("user_roles")
    .select("role")
    .eq("user_id", userId);
  return (data ?? []).some((r: { role: string }) => r.role === "admin");
}

function norm(value: unknown): string {
  return String(value ?? "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[\u2019\u2018']/g, "'")
    .replace(/[\u2013\u2014\u2212-]/g, "-")
    .toLowerCase()
    .trim();
}

async function resolveGuest(rawCode: unknown, rawName: unknown) {
  const code = String(rawCode ?? "").trim().toUpperCase();
  const name = String(rawName ?? "").trim();
  if (!code || !name) throw new HttpError(400, "Code d'accès et nom requis.");
  const admin = serviceClient();
  const { data: row, error } = await admin
    .from("document_access_codes")
    .select("id,code,full_name,revoked_at")
    .eq("code", code)
    .maybeSingle();
  if (error || !row) throw new HttpError(404, "Code d'accès invalide.");
  if (row.revoked_at) throw new HttpError(403, "Ce code d'accès a été révoqué.");
  if (row.full_name && norm(row.full_name) !== norm(name)) {
    throw new HttpError(403, "Ce code est nominatif : le nom saisi ne correspond pas.");
  }
  const patch: Record<string, string> = { last_used_at: new Date().toISOString() };
  if (!row.full_name) patch.full_name = name; // fige le nom à la première utilisation
  await admin.from("document_access_codes").update(patch).eq("id", row.id);
  return { codeId: row.id as string, name: row.full_name || name };
}

type Identity = {
  kind: "member" | "guest";
  userId: string | null;
  name: string;
  isAdmin: boolean;
};

async function resolveIdentity(authHeader: string, body: Record<string, unknown>): Promise<Identity> {
  const member = await getMember(authHeader);
  if (member) {
    const name = await memberName(member.id, member as unknown as Record<string, unknown>);
    const isAdmin = await isAdminUser(member.id);
    return { kind: "member", userId: member.id, name, isAdmin };
  }
  if (body?.code || body?.name) {
    const guest = await resolveGuest(body.code, body.name);
    return { kind: "guest", userId: null, name: guest.name, isAdmin: false };
  }
  throw new HttpError(401, "Connexion requise (membre connecté ou code d'accès invité).");
}

/* --------------------------- Documents / bucket --------------------------- */

type DocumentRow = {
  id: string;
  file_name: string;
  file_path: string;
  file_size: number | null;
  updated_at: string | null;
};

async function resolveDoc(fileName: string): Promise<DocumentRow> {
  const { data, error } = await serviceClient()
    .from("documents")
    .select("id,file_name,file_path,file_size,updated_at,storage_provider,is_archived")
    .eq("file_name", fileName)
    .eq("storage_provider", "supabase")
    .eq("is_archived", false)
    .order("updated_at", { ascending: false })
    .limit(1)
    .maybeSingle();
  if (error || !data) throw new HttpError(404, "Document « " + (fileName) + " » introuvable.");
  return data as DocumentRow;
}

async function loadWorkbook(doc: DocumentRow): Promise<ExcelJS.Workbook> {
  const { data: blob, error } = await serviceClient()
    .storage
    .from("documents")
    .download(doc.file_path);
  if (error || !blob) throw new HttpError(502, "Impossible de télécharger le fichier.");
  const buffer = await blob.arrayBuffer();
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.load(buffer);
  return wb;
}

async function saveWorkbook(doc: DocumentRow, wb: ExcelJS.Workbook): Promise<number> {
  const buffer = await wb.xlsx.writeBuffer();
  const bytes = new Uint8Array(buffer as ArrayBuffer);
  const { error: uploadError } = await serviceClient()
    .storage
    .from("documents")
    .upload(doc.file_path, bytes, {
      upsert: true,
      contentType: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
    });
  if (uploadError) throw new HttpError(500, "Échec de l'enregistrement du fichier.");
  const { error: rowError } = await serviceClient()
    .from("documents")
    .update({ file_size: bytes.byteLength, updated_at: new Date().toISOString() })
    .eq("id", doc.id);
  if (rowError) console.error("documents update error", rowError);
  return bytes.byteLength;
}

async function acquireLock(docId: string): Promise<boolean> {
  const { data } = await serviceClient().rpc("try_xlsx_lock", {
    p_document_id: docId,
    p_seconds: 45,
  });
  return data === true;
}

async function releaseLock(docId: string) {
  try {
    await serviceClient().rpc("release_xlsx_lock", { p_document_id: docId });
  } catch {
    /* le verrou expire de lui-même */
  }
}

async function logSubmission(
  kind: string,
  docId: string,
  identity: Identity,
  payload: Record<string, unknown>,
) {
  try {
    await serviceClient().from("xlsx_form_submissions").insert({
      kind,
      document_id: docId,
      payload,
      submitted_by: identity.userId,
      submitter_name: identity.name,
    });
  } catch (err) {
    console.error("log insert error", err);
  }
}

/* ------------------------------ Utilitaires Excel ------------------------------ */

function cellText(value: unknown): string {
  if (value == null) return "";
  if (typeof value === "object") {
    if (value instanceof Date) return value.toISOString();
    const v = value as Record<string, unknown>;
    if (Array.isArray(v.richText)) {
      return (v.richText as { text: string }[]).map((t) => t.text).join("");
    }
    if ("result" in v) return cellText(v.result);
    if ("text" in v) return String(v.text);
    if ("error" in v) return "";
  }
  return String(value);
}

function findHeaderRow(sheet: ExcelJS.Worksheet, anchor: string, maxRow = 40): number {
  const limit = Math.min(maxRow, Math.max(sheet.rowCount ?? 0, maxRow));
  for (let r = 1; r <= limit; r++) {
    if (norm(cellText(sheet.getCell(r, 1).value)) === norm(anchor)) return r;
  }
  throw new HttpError(500, "Ligne d'en-tête « " + (anchor) + " » introuvable.");
}

function headerColumns(sheet: ExcelJS.Worksheet, headerRow: number, maxCol = 45): Map<string, number> {
  const map = new Map<string, number>();
  for (let c = 1; c <= maxCol; c++) {
    const key = norm(cellText(sheet.getCell(headerRow, c).value));
    if (key && !map.has(key)) map.set(key, c);
  }
  return map;
}

function firstEmptyRow(sheet: ExcelJS.Worksheet, col: number, fromRow: number, scan = 250): number {
  for (let r = fromRow; r < fromRow + scan; r++) {
    if (!cellText(sheet.getCell(r, col).value)) return r;
  }
  return fromRow;
}

function countDataRows(sheet: ExcelJS.Worksheet, col: number, headerRow: number): number {
  let count = 0;
  for (let r = headerRow + 1; r <= (sheet.rowCount ?? 0); r++) {
    if (cellText(sheet.getCell(r, col).value)) count++;
  }
  return count;
}

function parseDateInput(raw: unknown): Date | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(raw ?? "").trim());
  if (!m) return null;
  return new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]), 12, 0, 0));
}

function readColumnList(sheet: ExcelJS.Worksheet, col: number, headerRow: number): string[] {
  const out: string[] = [];
  for (let r = headerRow + 1; r <= (sheet.rowCount ?? 0); r++) {
    const t = cellText(sheet.getCell(r, col).value).trim();
    if (!t) break;
    out.push(t);
  }
  return out;
}

function matchTitulaire(name: string, titulaires: string[]): string | null {
  const n = norm(name);
  const exact = titulaires.find((t) => norm(t) === n);
  if (exact) return exact;
  const first = n.split(/\s+/)[0] ?? "";
  if (first) {
    const byFirst = titulaires.find((t) => norm(t) === first);
    if (byFirst) return byFirst;
  }
  return null;
}

function excelDateToIso(value: unknown): string | null {
  if (value == null) return null;
  if (value instanceof Date) return value.toISOString().slice(0, 10);
  if (typeof value === "number") {
    const ms = Date.UTC(1899, 11, 30) + value * 86400000;
    return new Date(ms).toISOString().slice(0, 10);
  }
  if (typeof value === "object") {
    const v = value as Record<string, unknown>;
    if ("result" in v) return excelDateToIso(v.result);
  }
  return String(value).slice(0, 10);
}

/* ------------------------------ Suivi EP ------------------------------ */

const EP_FIELDS: [string, string][] = [
  ["numero", "Numéro EP"],
  ["dateReception", "Date De Réception"],
  ["entite", "Entité"],
  ["dsrs", "DS/RS ayant reçu le ticket"],
  ["statut", "Statut"],
  ["elu", "Élu Attribué"],
  ["datePriseEnCharge", "Date De Prise En Charge"],
  ["zone", "Zone Géo de l'EP"],
  ["sujet", "Sujet De L'EP"],
  ["dateEp", "Date De L'EP"],
  ["modalite", "Modalité"],
  ["lieu", "Lieu de l'EP"],
  ["cr", "CR"],
  ["commentaire", "Commentaire et/ou Prochaine action"],
  ["conclusion", "Conclusion De L'EP"],
  ["transport", "Transport"],
];

function epSheet(wb: ExcelJS.Workbook, year: number): ExcelJS.Worksheet {
  const name = "Suivi des EP " + (year);
  const sheet = wb.getWorksheet(name);
  if (!sheet) throw new HttpError(400, "Feuille « " + (name) + " » introuvable dans " + (EP_FILE_NAME) + ".");
  return sheet;
}

async function epInfo() {
  const doc = await resolveDoc(EP_FILE_NAME);
  const wb = await loadWorkbook(doc);
  const years = wb.worksheets
    .map((w) => /^Suivi des EP (\d{4})$/.exec(w.name)?.[1])
    .filter((y): y is string => Boolean(y))
    .sort();
  const lists = epParamLists(wb);
  return { ok: true, years, lists };
}

function epParamLists(wb: ExcelJS.Workbook) {
  const param = wb.getWorksheet("Paramètres");
  if (!param) return {};
  let headerRow = 0;
  for (let r = 1; r <= 20; r++) {
    if (norm(cellText(param.getCell(r, 1).value)).startsWith("entites")) {
      headerRow = r;
      break;
    }
  }
  if (!headerRow) return {};
  const cols = headerColumns(param, headerRow, 14);
  const list = (header: string): string[] => {
    const col = cols.get(norm(header));
    return col ? readColumnList(param, col, headerRow) : [];
  };
  return {
    entite: list("Entités (2026)"),
    entiteFutures: list("Entités (2027–2030)"),
    elu: list("Élus"),
    dsrs: list("DS / RS"),
    zone: list("Zones"),
    modalite: list("Modalités"),
    statut: list("Statuts"),
    cr: list("CR"),
    conclusion: list("Conclusion EP"),
    transport: [...list("Transport présentiel"), ...list("Transport non applicable")],
  };
}

async function epSubmit(identity: Identity, body: Record<string, unknown>) {
  const year = Number(body.year);
  if (!Number.isInteger(year) || year < 2000 || year > 2100) {
    throw new HttpError(400, "Année invalide.");
  }
  const ep = (body.ep ?? {}) as Record<string, unknown>;
  for (const key of ["numero", "dateReception", "entite", "sujet"]) {
    if (!String(ep[key] ?? "").trim()) {
      throw new HttpError(400, "Numéro EP, date de réception, entité et sujet sont requis.");
    }
  }
  const doc = await resolveDoc(EP_FILE_NAME);
  const locked = await acquireLock(doc.id);
  if (!locked) {
    throw new HttpError(429, "Une autre saisie est en cours sur ce fichier, réessayez dans quelques secondes.");
  }
  try {
    const wb = await loadWorkbook(doc);
    const sheet = epSheet(wb, year);
    const headerRow = findHeaderRow(sheet, "Numéro EP");
    const cols = headerColumns(sheet, headerRow);
    const numeroCol = cols.get(norm("Numéro EP")) ?? 1;
    const rowNumber = firstEmptyRow(sheet, numeroCol, headerRow + 1);
    const written: Record<string, unknown> = {};
    for (const [key, header] of EP_FIELDS) {
      const col = cols.get(norm(header));
      if (!col) continue;
      const raw = ep[key];
      const text = String(raw ?? "").trim();
      if (!text) continue;
      let value: string | Date;
      if (key === "dateReception" || key === "datePriseEnCharge" || key === "dateEp") {
        value = parseDateInput(text);
        if (!value) throw new HttpError(400, "Date invalide pour « " + (header) + " » (format attendu AAAA-MM-JJ).");
      } else {
        value = text;
      }
      const cell = sheet.getCell(rowNumber, col);
      cell.value = value;
      if (value instanceof Date && !cell.numFmt) cell.numFmt = "dd/mm/yyyy";
      written[key] = text;
    }
    if (body.dryRun === true) {
      return { ok: true, dryRun: true, sheet: sheet.name, row: rowNumber, written };
    }
    // Compteur « Nombre d'EP enregistrés » : mis à jour seulement s'il n'est pas une formule.
    const total = countDataRows(sheet, numeroCol, headerRow);
    for (let r = 1; r < headerRow; r++) {
      if (norm(cellText(sheet.getCell(r, 1).value)).startsWith("nombre d'ep enregistr")) {
        const counterCell = sheet.getCell(r, 2);
        const v = counterCell.value;
        const isFormula = typeof v === "object" && v !== null && "formula" in (v as Record<string, unknown>);
        if (!isFormula) counterCell.value = total;
        break;
      }
    }
    const size = await saveWorkbook(doc, wb);
    await logSubmission("ep", doc.id, identity, { year, sheet: sheet.name, row: rowNumber, ep: written });
    return { ok: true, sheet: sheet.name, row: rowNumber, size };
  } finally {
    await releaseLock(doc.id);
  }
}

/* ------------------------------ Sondage CSE ------------------------------ */

function paramHeaderRow(param: ExcelJS.Worksheet): number {
  for (let r = 1; r <= 20; r++) {
    if (norm(cellText(param.getCell(r, 1).value)) === norm("Titulaires")) return r;
  }
  throw new HttpError(500, "Feuille « Paramètres » du sondage introuvable ou modifiée.");
}

function sondageParamLists(wb: ExcelJS.Workbook) {
  const param = wb.getWorksheet("Paramètres");
  if (!param) throw new HttpError(500, "Feuille « Paramètres » introuvable dans le fichier de sondage.");
  const headerRow = paramHeaderRow(param);
  return {
    titulaires: readColumnList(param, 1, headerRow),
    suppleants: readColumnList(param, 2, headerRow),
    statuts: readColumnList(param, 3, headerRow),
    modes: readColumnList(param, 5, headerRow),
  };
}

function meetingSheets(wb: ExcelJS.Worksheet[]) {
  return wb.filter((w) => MEETING_SHEET_RE.test(w.name));
}

function meetingsOf(wb: ExcelJS.Workbook) {
  return meetingSheets(wb.worksheets)
    .map((sheet) => ({
      sheet: sheet.name,
      date: excelDateToIso(sheet.getCell("B2").value),
      modality: cellText(sheet.getCell("E2").value).trim(),
    }))
    .sort((a, b) => String(a.date ?? "").localeCompare(String(b.date ?? "")));
}

function readTitulaireRow(sheet: ExcelJS.Worksheet, titulaire: string) {
  const headerRow = findHeaderRow(sheet, "Titulaire");
  const cols = headerColumns(sheet, headerRow, 8);
  const cStatut = cols.get(norm("Statut du titulaire"));
  const cMode = cols.get(norm("Mode de participation du titulaire"));
  const cSupp = cols.get(norm("Suppléant remplaçant"));
  const cModeSupp = cols.get(norm("Mode de participation du suppléant"));
  if (!cStatut || !cMode || !cSupp || !cModeSupp) {
    throw new HttpError(500, "En-têtes introuvables dans la feuille « " + (sheet.name) + " ».");
  }
  for (let r = headerRow + 1; r <= headerRow + 40; r++) {
    if (norm(cellText(sheet.getCell(r, 1).value)) === norm(titulaire)) {
      const text = (col: number) => cellText(sheet.getCell(r, col).value).trim();
      return {
        row: r,
        response: {
          statut: text(cStatut),
          mode: text(cMode),
          suppleant: text(cSupp),
          modeSuppleant: text(cModeSupp),
        },
      };
    }
  }
  return null;
}

async function sondageInfo(identity: Identity) {
  const doc = await resolveDoc(SONDAGE_FILE_NAME);
  const wb = await loadWorkbook(doc);
  const lists = sondageParamLists(wb);
  const meetings = meetingsOf(wb);
  const myTitulaire = matchTitulaire(identity.name, lists.titulaires);
  const responses: Record<string, { statut: string; mode: string; suppleant: string; modeSuppleant: string } | null> = {};
  if (myTitulaire) {
    for (const sheet of meetingSheets(wb.worksheets)) {
      const found = readTitulaireRow(sheet, myTitulaire);
      responses[sheet.name] = found ? found.response : null;
    }
  }
  return {
    ok: true,
    meetings,
    titulaires: lists.titulaires,
    suppleants: lists.suppleants,
    modes: lists.modes,
    me: {
      titulaire: myTitulaire,
      isAdmin: identity.isAdmin,
      responses,
    },
  };
}

// Récapitulatif des réponses de tous les titulaires, pour toutes les réunions.
// Même visibilité que le fichier lui-même : membres et invités avec code.
async function sondageRecap() {
  const doc = await resolveDoc(SONDAGE_FILE_NAME);
  const wb = await loadWorkbook(doc);
  const lists = sondageParamLists(wb);
  const meetings = meetingsOf(wb);
  const recap: Record<string, unknown[]> = {};
  for (const meeting of meetings) {
    const sheet = wb.getWorksheet(meeting.sheet);
    if (!sheet) continue;
    const rows: Record<string, string>[] = [];
    for (const titulaire of lists.titulaires) {
      const found = readTitulaireRow(sheet, titulaire);
      rows.push({
        titulaire,
        statut: found?.response.statut ?? "",
        mode: found?.response.mode ?? "",
        suppleant: found?.response.suppleant ?? "",
        modeSuppleant: found?.response.modeSuppleant ?? "",
      });
    }
    recap[meeting.sheet] = rows;
  }
  return {
    ok: true,
    meetings,
    titulaires: lists.titulaires,
    suppleants: lists.suppleants,
    modes: lists.modes,
    recap,
  };
}

async function sondageSubmit(identity: Identity, body: Record<string, unknown>) {
  const meeting = String(body.meeting ?? "").trim();
  if (!MEETING_SHEET_RE.test(meeting)) throw new HttpError(400, "Réunion invalide.");
  const statut = String(body.statut ?? "").trim();
  if (statut !== "Disponible" && statut !== "Indisponible") {
    throw new HttpError(400, "Statut invalide (Disponible ou Indisponible).");
  }
  let titulaire = String(body.titulaire ?? "").trim();
  if (titulaire && !identity.isAdmin) {
    throw new HttpError(403, "Seul un administrateur peut renseigner la ligne d'un autre titulaire.");
  }
  const doc = await resolveDoc(SONDAGE_FILE_NAME);
  const locked = await acquireLock(doc.id);
  if (!locked) {
    throw new HttpError(429, "Une autre saisie est en cours sur ce fichier, réessayez dans quelques secondes.");
  }
  try {
    const wb = await loadWorkbook(doc);
    const lists = sondageParamLists(wb);
    if (!titulaire) {
      const matched = matchTitulaire(identity.name, lists.titulaires);
      if (!matched) {
        throw new HttpError(403, "Ce formulaire est réservé aux titulaires du CSE figurant dans la liste.");
      }
      titulaire = matched;
    } else if (!lists.titulaires.includes(titulaire)) {
      throw new HttpError(400, "Titulaire inconnu.");
    }
    const mode = statut === "Disponible" ? String(body.mode ?? "").trim() : "";
    const suppleant = statut === "Indisponible" ? String(body.suppleant ?? "").trim() : "";
    const modeSuppleant = statut === "Indisponible" ? String(body.modeSuppleant ?? "").trim() : "";
    if (statut === "Disponible" && !lists.modes.includes(mode)) {
      throw new HttpError(400, "Mode de participation requis (Visio ou Présentiel).");
    }
    if (statut === "Indisponible") {
      if (suppleant && !lists.suppleants.includes(suppleant)) {
        throw new HttpError(400, "Suppléant remplaçant inconnu.");
      }
      if (!lists.modes.includes(modeSuppleant)) {
        throw new HttpError(400, "Mode de participation du suppléant requis.");
      }
    }
    const sheet = wb.getWorksheet(meeting);
    if (!sheet) throw new HttpError(404, "Feuille « " + (meeting) + " » introuvable.");
    const headerRow = findHeaderRow(sheet, "Titulaire");
    const cols = headerColumns(sheet, headerRow, 8);
    const found = readTitulaireRow(sheet, titulaire);
    if (!found) throw new HttpError(404, "Ligne du titulaire « " + (titulaire) + " » introuvable.");

    // Affectation automatique du suppléant (1er arrivé, 1er servi) : si le
    // titulaire indisponible n'en désigne pas un, on prend le premier suppléant
    // de la liste non déjà affecté à un autre titulaire sur cette réunion.
    // Les réponses arrivant plus tôt ont déjà pris les premiers suppléants.
    let suppleantFinal = suppleant;
    if (statut === "Indisponible" && !suppleantFinal) {
      const cSupp = cols.get(norm("Suppléant remplaçant"))!;
      const used = new Set<string>();
      for (let r = headerRow + 1; r <= headerRow + 40 && r <= (sheet.rowCount ?? 0); r++) {
        const name = norm(cellText(sheet.getCell(r, 1).value));
        if (!name || name === norm(titulaire)) continue;
        const taken = cellText(sheet.getCell(r, cSupp).value).trim();
        if (taken) used.add(norm(taken));
      }
      suppleantFinal = lists.suppleants.find((s) => !used.has(norm(s))) ?? "";
      if (!suppleantFinal) {
        throw new HttpError(
          409,
          "Tous les suppléants sont déjà affectés pour cette réunion. Désignez-en un manuellement ou contactez un administrateur.",
        );
      }
    }

    // Mode simulation : renvoie le résultat sans écrire dans le fichier.
    if (body.dryRun === true) {
      return {
        ok: true,
        dryRun: true,
        meeting,
        titulaire,
        statut,
        mode: mode || null,
        suppleant: statut === "Indisponible" ? suppleantFinal || null : null,
        modeSuppleant: modeSuppleant || null,
        size: null,
      };
    }
    sheet.getCell(found.row, cols.get(norm("Statut du titulaire"))!).value = statut;
    sheet.getCell(found.row, cols.get(norm("Mode de participation du titulaire"))!).value =
      statut === "Disponible" ? mode : null;
    sheet.getCell(found.row, cols.get(norm("Suppléant remplaçant"))!).value =
      statut === "Indisponible" ? suppleantFinal : null;
    sheet.getCell(found.row, cols.get(norm("Mode de participation du suppléant"))!).value =
      statut === "Indisponible" ? modeSuppleant : null;
    const size = await saveWorkbook(doc, wb);
    await logSubmission("sondage", doc.id, identity, {
      meeting,
      titulaire,
      statut,
      mode: mode || null,
      suppleant: statut === "Indisponible" ? suppleantFinal || null : null,
      modeSuppleant: modeSuppleant || null,
    });
    return {
      ok: true,
      meeting,
      titulaire,
      statut,
      mode: mode || null,
      suppleant: statut === "Indisponible" ? suppleantFinal || null : null,
      modeSuppleant: modeSuppleant || null,
      size,
    };
  } finally {
    await releaseLock(doc.id);
  }
}

/* ------------------------------ Diagnostic ------------------------------ */

async function diag() {
  const out: Record<string, unknown> = {};
  try {
    const doc = await resolveDoc(EP_FILE_NAME);
    const wb = await loadWorkbook(doc);
    const years = wb.worksheets.map((w) => w.name).filter((n) => /^Suivi des EP \d{4}$/.test(n));
    const sheet = epSheet(wb, Number(/(\d{4})/.exec(years[0] ?? "Suivi des EP 2026")?.[1] ?? 2026));
    const headerRow = findHeaderRow(sheet, "Numéro EP");
    const cols = headerColumns(sheet, headerRow);
    const numeroCol = cols.get(norm("Numéro EP")) ?? 1;
    out.suiviEp = {
      documentId: doc.id,
      sheets: wb.worksheets.map((w) => w.name),
      years,
      headerRow,
      firstEmptyRow: firstEmptyRow(sheet, numeroCol, headerRow + 1),
      headers: [...cols.entries()].map(([k, c]) => (k) + "=" + (c)),
    };
  } catch (err) {
    out.suiviEp = { error: err instanceof Error ? err.message : String(err) };
  }
  try {
    const doc = await resolveDoc(SONDAGE_FILE_NAME);
    const wb = await loadWorkbook(doc);
    const lists = sondageParamLists(wb);
    out.sondage = {
      documentId: doc.id,
      sheets: wb.worksheets.map((w) => w.name),
      meetings: meetingSheets(wb.worksheets).map((w) => w.name),
      titulaires: lists.titulaires,
      suppleants: lists.suppleants,
      modes: lists.modes,
    };
  } catch (err) {
    out.sondage = { error: err instanceof Error ? err.message : String(err) };
  }
  return out;
}

/* ------------------------------ Handler ------------------------------ */

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });

  const url = new URL(req.url);
  const action = url.searchParams.get("action") ?? "";
  const authHeader = req.headers.get("Authorization") ?? "";

  try {
    if (req.method === "GET" && action === "diag") {
      // Le diagnostic expose la structure et les identifiants des documents :
      // il est réservé aux administrateurs authentifiés.
      const identity = await resolveIdentity(authHeader, {});
      if (identity.kind !== "member" || !identity.isAdmin) {
        throw new HttpError(403, "Accès réservé aux administrateurs.");
      }
      return json({ ok: true, ...(await diag()) });
    }
    if (req.method !== "POST") return json({ ok: false, error: "Méthode non autorisée" }, 405);

    let body: Record<string, unknown> = {};
    try {
      body = await req.json();
    } catch {
      body = {};
    }

    if (action === "identity") {
      const identity = await resolveIdentity(authHeader, body);
      return json({ ok: true, ...identity });
    }
    if (action === "ep-info") {
      const identity = await resolveIdentity(authHeader, body);
      const info = await epInfo();
      return json({ ...info, identity: { kind: identity.kind, name: identity.name } });
    }
    if (action === "ep-submit") {
      const identity = await resolveIdentity(authHeader, body);
      return json(await epSubmit(identity, body));
    }
    if (action === "sondage-info") {
      const identity = await resolveIdentity(authHeader, body);
      return json(await sondageInfo(identity));
    }
    if (action === "sondage-recap") {
      await resolveIdentity(authHeader, body);
      return json(await sondageRecap());
    }
    if (action === "sondage-submit") {
      const identity = await resolveIdentity(authHeader, body);
      return json(await sondageSubmit(identity, body));
    }
    return json({ ok: false, error: "Action inconnue" }, 400);
  } catch (err) {
    if (err instanceof HttpError) {
      return json({ ok: false, error: err.message }, err.status);
    }
    console.error(err);
    return json({ ok: false, error: err instanceof Error ? err.message : "Erreur inconnue" }, 500);
  }
});
