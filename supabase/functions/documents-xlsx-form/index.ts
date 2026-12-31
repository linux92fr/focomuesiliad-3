import { createClient } from "@supabase/supabase-js";
import ExcelJS from "exceljs";
import {
  buildCorsHeaders,
  clampLockSeconds,
  createGuestRateLimiter,
  DEFAULT_LOCK_SECONDS,
  ELEVATED_DOCUMENT_ROLES,
  EP_LONG_FIELDS,
  extractClientIp,
  firstEmptyRowSafe,
  GUEST_CODE_REGEX,
  isOriginAllowed,
  isSafeStoragePath,
  matchTitulaireStrict,
  MAX_EP_DATA_ROWS,
  MAX_EP_LONG_FIELD_LENGTH,
  MAX_EP_SHORT_FIELD_LENGTH,
  MAX_WORKBOOK_BYTES,
  norm,
  normalizeAllowedOrigins,
  parseDateInputStrict,
  readBoundedJsonObject,
  resolveProfileFullName,
  sanitizeExcelCellValue,
  sanitizeGuestName,
  UUID_REGEX,
} from "./security.ts";

// Formulaires de saisie vers les fichiers Excel du bucket "documents" :
//  - Suivi_EP_FO.xlsx                -> ajout d'une ligne dans "Suivi des EP <année>"
//  - Sondage_Reunion_FO_CSE2027.xlsx -> mise à jour de la ligne du titulaire pour une réunion
// Accès : membres connectés (JWT) OU invités avec code d'accès nominatif.
// verify_jwt est désactivé : l'authentification est faite ci-dessous.

const EP_FILE_NAME = "Suivi_EP_FO.xlsx";
const SONDAGE_FILE_NAME = "Sondage_Reunion_FO_CSE2027.xlsx";
const MEETING_SHEET_RE = /^\d{2}-\d{2}-\d{4}$/;

const guestRateLimiter = createGuestRateLimiter();

class HttpError extends Error {
  status: number;
  retryAfterSeconds?: number;
  constructor(status: number, message: string, retryAfterSeconds?: number) {
    super(message);
    this.status = status;
    this.retryAfterSeconds = retryAfterSeconds;
  }
}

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

function anonClient() {
  return createClient(
    getEnv("SUPABASE_URL"),
    getEnv("SUPABASE_ANON_KEY"),
    { auth: { persistSession: false, autoRefreshToken: false } },
  );
}

/* ------------------------------ Identité ------------------------------ */

async function getMember(authHeader: string) {
  if (!authHeader || !authHeader.startsWith("Bearer ")) return null;
  const token = authHeader.slice(7).trim();
  if (!token) return null;
  try {
    const { data, error } = await anonClient().auth.getUser(token);
    if (error || !data?.user?.id) return null;
    return data.user;
  } catch {
    return null;
  }
}

// SEC-C05 : Lecture exclusive depuis `public.profiles` (jamais `user.user_metadata`,
// qui est modifiable par l'utilisateur lui-même via supabase.auth.updateUser).
async function memberNameFromProfile(userId: string): Promise<string> {
  const { data, error } = await serviceClient()
    .from("profiles")
    .select("first_name,last_name")
    .eq("id", userId)
    .maybeSingle();
  if (error || !data) return "";
  return resolveProfileFullName(data as { first_name?: string | null; last_name?: string | null });
}

async function getUserRoles(userId: string): Promise<string[]> {
  const { data, error } = await serviceClient()
    .from("user_roles")
    .select("role")
    .eq("user_id", userId);
  if (error || !Array.isArray(data)) return [];
  return data
    .map((r: { role: unknown }) => r.role)
    .filter((role): role is string => typeof role === "string");
}

async function isAdminUser(userId: string): Promise<boolean> {
  const roles = await getUserRoles(userId);
  return roles.includes("admin");
}

async function resolveGuest(rawCode: unknown, rawName: unknown, clientIp: string) {
  const limit = guestRateLimiter.check(clientIp);
  if (!limit.allowed) {
    throw new HttpError(
      429,
      "Trop de tentatives de code d'accès. Réessayez plus tard.",
      limit.retryAfterSeconds,
    );
  }

  const code = String(rawCode ?? "").trim().toUpperCase();
  const safeName = sanitizeGuestName(rawName);
  if (!GUEST_CODE_REGEX.test(code) || !safeName) {
    guestRateLimiter.recordFailure(clientIp);
    throw new HttpError(400, "Code d'accès et nom complet valides requis.");
  }

  const admin = serviceClient();
  const { data: row, error } = await admin
    .from("document_access_codes")
    .select("id,code,full_name,revoked_at")
    .eq("code", code)
    .maybeSingle();

  // Message 403 uniforme (anti-énumération) pour code inexistant, révoqué ou nom discordant
  const genericDenied = "Code d'accès invalide, révoqué ou nom non correspondant.";
  if (error || !row || row.revoked_at) {
    guestRateLimiter.recordFailure(clientIp);
    throw new HttpError(403, genericDenied);
  }

  const nowIso = new Date().toISOString();
  if (row.full_name) {
    if (norm(row.full_name) !== norm(safeName)) {
      guestRateLimiter.recordFailure(clientIp);
      throw new HttpError(403, genericDenied);
    }
    await admin
      .from("document_access_codes")
      .update({ last_used_at: nowIso })
      .eq("id", row.id);
    guestRateLimiter.recordSuccess(clientIp);
    return { codeId: row.id as string, name: String(row.full_name) };
  }

  // Fixation atomique conditionnelle à la première utilisation (évite la course TOCTOU)
  const { data: boundRows, error: bindError } = await admin
    .from("document_access_codes")
    .update({ full_name: safeName, last_used_at: nowIso })
    .eq("id", row.id)
    .is("full_name", null)
    .select("id,full_name");

  if (bindError) {
    throw new HttpError(500, "Impossible d'enregistrer le code d'accès.");
  }

  if (Array.isArray(boundRows) && boundRows.length === 1) {
    guestRateLimiter.recordSuccess(clientIp);
    return { codeId: row.id as string, name: String(boundRows[0].full_name) };
  }

  // Un autre appel concurrent a figé full_name entre-temps : revérification fail-closed
  const { data: refreshed } = await admin
    .from("document_access_codes")
    .select("full_name,revoked_at")
    .eq("id", row.id)
    .maybeSingle();
  if (!refreshed || refreshed.revoked_at || norm(refreshed.full_name) !== norm(safeName)) {
    guestRateLimiter.recordFailure(clientIp);
    throw new HttpError(403, genericDenied);
  }
  guestRateLimiter.recordSuccess(clientIp);
  return { codeId: row.id as string, name: String(refreshed.full_name) };
}

type Identity = {
  kind: "member" | "guest";
  userId: string | null;
  name: string;
  isAdmin: boolean;
};

async function resolveIdentity(
  authHeader: string,
  body: Record<string, unknown>,
  clientIp: string,
): Promise<Identity> {
  const member = await getMember(authHeader);
  if (member) {
    const [name, isAdmin] = await Promise.all([
      memberNameFromProfile(member.id),
      isAdminUser(member.id),
    ]);
    return { kind: "member", userId: member.id, name: name || "Membre", isAdmin };
  }
  if (body?.code || body?.name) {
    const guest = await resolveGuest(body.code, body.name, clientIp);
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
  uploaded_by?: string | null;
};

async function resolveDoc(fileName: string, pinnedEnvName: string): Promise<DocumentRow> {
  const admin = serviceClient();
  const pinnedId = getEnv(pinnedEnvName);

  let query = admin
    .from("documents")
    .select("id,file_name,file_path,file_size,updated_at,storage_provider,is_archived,uploaded_by")
    .eq("storage_provider", "supabase")
    .eq("is_archived", false);

  if (pinnedId && UUID_REGEX.test(pinnedId)) {
    query = query.eq("id", pinnedId);
  } else {
    query = query.eq("file_name", fileName).order("updated_at", { ascending: false }).limit(1);
  }

  const { data, error } = await query.maybeSingle();
  if (error || !data) {
    throw new HttpError(404, `Document « ${fileName} » introuvable.`);
  }
  if (!isSafeStoragePath(data.file_path)) {
    throw new HttpError(500, "Chemin de stockage du classeur invalide.");
  }

  // Vérifie que le classeur officiel a bien été déposé par un rôle habilité si `uploaded_by` est renseigné.
  if (data.uploaded_by) {
    const uploaderRoles = await getUserRoles(String(data.uploaded_by));
    const trusted = uploaderRoles.some((r) =>
      (ELEVATED_DOCUMENT_ROLES as readonly string[]).includes(r)
    );
    if (!trusted) {
      throw new HttpError(403, "Le document cible n'est pas issu d'une source autorisée.");
    }
  }

  return data as DocumentRow;
}

async function loadWorkbook(doc: DocumentRow): Promise<ExcelJS.Workbook> {
  const { data: blob, error } = await serviceClient()
    .storage
    .from("documents")
    .download(doc.file_path);
  if (error || !blob) throw new HttpError(502, "Impossible de télécharger le fichier.");
  if (blob.size > MAX_WORKBOOK_BYTES) {
    throw new HttpError(413, "Le classeur dépasse la taille maximale autorisée.");
  }
  const buffer = await blob.arrayBuffer();
  if (buffer.byteLength > MAX_WORKBOOK_BYTES) {
    throw new HttpError(413, "Le classeur dépasse la taille maximale autorisée.");
  }
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.load(buffer);
  return wb;
}

async function saveWorkbook(doc: DocumentRow, wb: ExcelJS.Workbook): Promise<number> {
  const buffer = await wb.xlsx.writeBuffer();
  const bytes = new Uint8Array(buffer as ArrayBuffer);
  if (bytes.byteLength > MAX_WORKBOOK_BYTES) {
    throw new HttpError(413, "Le classeur généré dépasse la taille maximale autorisée.");
  }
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
  if (rowError) console.error("[documents-xlsx-form] documents update error:", rowError.message);
  return bytes.byteLength;
}

type LockHandle = {
  documentId: string;
  token: string;
  acquired: boolean;
};

async function acquireLock(docId: string, seconds = DEFAULT_LOCK_SECONDS): Promise<LockHandle> {
  const token = crypto.randomUUID();
  const safeSeconds = clampLockSeconds(seconds);
  const { data, error } = await serviceClient().rpc("try_xlsx_lock", {
    p_document_id: docId,
    p_seconds: safeSeconds,
  });
  if (error) {
    console.error("[documents-xlsx-form] try_xlsx_lock error:", error.message);
    throw new HttpError(503, "Service de verrouillage temporairement indisponible.");
  }
  return { documentId: docId, token, acquired: data === true };
}

async function releaseLock(handle: LockHandle) {
  // Ne jamais libérer un verrou qui n'a pas été acquis par cette requête.
  if (!handle.acquired) return;
  try {
    const { error } = await serviceClient().rpc("release_xlsx_lock", {
      p_document_id: handle.documentId,
    });
    if (error) {
      console.error("[documents-xlsx-form] release_xlsx_lock error:", error.message);
    }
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
    console.error("[documents-xlsx-form] log insert error:", err);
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
  throw new HttpError(500, `Ligne d'en-tête « ${anchor} » introuvable.`);
}

function headerColumns(sheet: ExcelJS.Worksheet, headerRow: number, maxCol = 45): Map<string, number> {
  const map = new Map<string, number>();
  for (let c = 1; c <= maxCol; c++) {
    const key = norm(cellText(sheet.getCell(headerRow, c).value));
    if (key && !map.has(key)) map.set(key, c);
  }
  return map;
}

function countDataRows(sheet: ExcelJS.Worksheet, col: number, headerRow: number): number {
  let count = 0;
  const maxRow = Math.min(sheet.rowCount ?? 0, headerRow + MAX_EP_DATA_ROWS);
  for (let r = headerRow + 1; r <= maxRow; r++) {
    if (cellText(sheet.getCell(r, col).value).trim()) count++;
  }
  return count;
}

function readColumnList(sheet: ExcelJS.Worksheet, col: number, headerRow: number): string[] {
  const out: string[] = [];
  const maxRow = Math.min(sheet.rowCount ?? 0, headerRow + 500);
  for (let r = headerRow + 1; r <= maxRow; r++) {
    const t = cellText(sheet.getCell(r, col).value).trim();
    if (!t) break;
    out.push(t);
  }
  return out;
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
  const name = `Suivi des EP ${year}`;
  const sheet = wb.getWorksheet(name);
  if (!sheet) throw new HttpError(400, `Feuille « ${name} » introuvable dans ${EP_FILE_NAME}.`);
  return sheet;
}

async function epInfo() {
  const doc = await resolveDoc(EP_FILE_NAME, "XLSX_EP_DOCUMENT_ID");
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
  if (!body.ep || typeof body.ep !== "object" || Array.isArray(body.ep)) {
    throw new HttpError(400, "Objet 'ep' requis.");
  }
  const ep = body.ep as Record<string, unknown>;
  for (const key of ["numero", "dateReception", "entite", "sujet"]) {
    if (!String(ep[key] ?? "").trim()) {
      throw new HttpError(400, "Numéro EP, date de réception, entité et sujet sont requis.");
    }
  }

  const doc = await resolveDoc(EP_FILE_NAME, "XLSX_EP_DOCUMENT_ID");
  const lock = await acquireLock(doc.id);
  if (!lock.acquired) {
    throw new HttpError(429, "Une autre saisie est en cours sur ce fichier, réessayez dans quelques secondes.");
  }
  try {
    const wb = await loadWorkbook(doc);
    const sheet = epSheet(wb, year);
    const headerRow = findHeaderRow(sheet, "Numéro EP");
    const cols = headerColumns(sheet, headerRow);
    const numeroCol = cols.get(norm("Numéro EP")) ?? 1;
    const rowNumber = firstEmptyRowSafe(sheet, numeroCol, headerRow + 1, cellText, MAX_EP_DATA_ROWS);
    if (rowNumber === null) {
      throw new HttpError(409, "Capacité maximale de la feuille atteinte. Contactez un administrateur.");
    }

    const written: Record<string, unknown> = {};
    for (const [key, header] of EP_FIELDS) {
      const col = cols.get(norm(header));
      if (!col) continue;
      const raw = ep[key];
      const maxLen = EP_LONG_FIELDS.has(key)
        ? MAX_EP_LONG_FIELD_LENGTH
        : MAX_EP_SHORT_FIELD_LENGTH;
      const sanitized = sanitizeExcelCellValue(raw, maxLen);
      if (!sanitized.ok) {
        throw new HttpError(400, `Champ « ${header} » invalide : ${sanitized.error}`);
      }
      if (!sanitized.value) continue;

      let value: string | Date;
      if (key === "dateReception" || key === "datePriseEnCharge" || key === "dateEp") {
        const parsedDate = parseDateInputStrict(String(raw ?? "").trim());
        if (!parsedDate) {
          throw new HttpError(400, `Date invalide pour « ${header} » (format attendu AAAA-MM-JJ).`);
        }
        value = parsedDate;
      } else {
        value = sanitized.value;
      }
      const cell = sheet.getCell(rowNumber, col);
      cell.value = value;
      if (value instanceof Date && !cell.numFmt) cell.numFmt = "dd/mm/yyyy";
      written[key] = value instanceof Date ? String(raw ?? "").trim() : sanitized.value;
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
    await releaseLock(lock);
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
    throw new HttpError(500, `En-têtes introuvables dans la feuille « ${sheet.name} ».`);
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
  const doc = await resolveDoc(SONDAGE_FILE_NAME, "XLSX_SONDAGE_DOCUMENT_ID");
  const wb = await loadWorkbook(doc);
  const lists = sondageParamLists(wb);
  const meetings = meetingsOf(wb);
  const myTitulaire = matchTitulaireStrict(identity.name, lists.titulaires);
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

async function sondageRecap() {
  const doc = await resolveDoc(SONDAGE_FILE_NAME, "XLSX_SONDAGE_DOCUMENT_ID");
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
  const doc = await resolveDoc(SONDAGE_FILE_NAME, "XLSX_SONDAGE_DOCUMENT_ID");
  const lock = await acquireLock(doc.id);
  if (!lock.acquired) {
    throw new HttpError(429, "Une autre saisie est en cours sur ce fichier, réessayez dans quelques secondes.");
  }
  try {
    const wb = await loadWorkbook(doc);
    const lists = sondageParamLists(wb);
    if (!titulaire) {
      const matched = matchTitulaireStrict(identity.name, lists.titulaires);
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
    if (!sheet) throw new HttpError(404, `Feuille « ${meeting} » introuvable.`);
    const headerRow = findHeaderRow(sheet, "Titulaire");
    const cols = headerColumns(sheet, headerRow, 8);
    const found = readTitulaireRow(sheet, titulaire);
    if (!found) throw new HttpError(404, `Ligne du titulaire « ${titulaire} » introuvable.`);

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
    await releaseLock(lock);
  }
}

/* ------------------------------ Diagnostic ------------------------------ */

async function diag() {
  const out: Record<string, unknown> = {};
  try {
    const doc = await resolveDoc(EP_FILE_NAME, "XLSX_EP_DOCUMENT_ID");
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
      firstEmptyRow: firstEmptyRowSafe(sheet, numeroCol, headerRow + 1, cellText, MAX_EP_DATA_ROWS),
      headers: [...cols.entries()].map(([k, c]) => `${k}=${c}`),
    };
  } catch (err) {
    out.suiviEp = { error: err instanceof HttpError ? err.message : "Diagnostic Suivi EP indisponible" };
  }
  try {
    const doc = await resolveDoc(SONDAGE_FILE_NAME, "XLSX_SONDAGE_DOCUMENT_ID");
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
    out.sondage = { error: err instanceof HttpError ? err.message : "Diagnostic Sondage indisponible" };
  }
  return out;
}

/* ------------------------------ Handler ------------------------------ */

Deno.serve(async (req) => {
  const allowedOrigins = normalizeAllowedOrigins(
    Deno.env.get("ALLOWED_ORIGINS") ?? Deno.env.get("ALLOWED_ORIGIN"),
  );
  const origin = req.headers.get("Origin");
  const corsHeaders = buildCorsHeaders(origin, allowedOrigins);

  const json = (body: unknown, status = 200, extraHeaders?: Record<string, string>) =>
    new Response(JSON.stringify(body), {
      status,
      headers: { ...corsHeaders, "Content-Type": "application/json", ...extraHeaders },
    });

  if (req.method === "OPTIONS") {
    if (origin && !isOriginAllowed(origin, allowedOrigins)) {
      return new Response("Forbidden", { status: 403, headers: corsHeaders });
    }
    return new Response("ok", { status: 200, headers: corsHeaders });
  }

  if (origin && !isOriginAllowed(origin, allowedOrigins)) {
    return json({ ok: false, error: "Origine non autorisée." }, 403);
  }

  const url = new URL(req.url);
  const action = url.searchParams.get("action") ?? "";
  const authHeader = req.headers.get("Authorization") ?? "";
  const clientIp = extractClientIp(req);

  try {
    if (req.method === "GET" && action === "diag") {
      const identity = await resolveIdentity(authHeader, {}, clientIp);
      if (identity.kind !== "member" || !identity.isAdmin) {
        throw new HttpError(403, "Accès réservé aux administrateurs.");
      }
      return json({ ok: true, ...(await diag()) });
    }
    if (req.method !== "POST") {
      return json({ ok: false, error: "Méthode non autorisée." }, 405);
    }

    const bodyRes = await readBoundedJsonObject(req);
    if (!bodyRes.ok) {
      return json({ ok: false, error: bodyRes.error }, bodyRes.status);
    }
    const body = bodyRes.data;

    if (action === "identity") {
      const identity = await resolveIdentity(authHeader, body, clientIp);
      return json({ ok: true, ...identity });
    }
    if (action === "ep-info") {
      const identity = await resolveIdentity(authHeader, body, clientIp);
      const info = await epInfo();
      return json({ ...info, identity: { kind: identity.kind, name: identity.name } });
    }
    if (action === "ep-submit") {
      const identity = await resolveIdentity(authHeader, body, clientIp);
      return json(await epSubmit(identity, body));
    }
    if (action === "sondage-info") {
      const identity = await resolveIdentity(authHeader, body, clientIp);
      return json(await sondageInfo(identity));
    }
    if (action === "sondage-recap") {
      await resolveIdentity(authHeader, body, clientIp);
      return json(await sondageRecap());
    }
    if (action === "sondage-submit") {
      const identity = await resolveIdentity(authHeader, body, clientIp);
      return json(await sondageSubmit(identity, body));
    }
    return json({ ok: false, error: "Action inconnue." }, 400);
  } catch (err) {
    if (err instanceof HttpError) {
      const extraHeaders = err.retryAfterSeconds
        ? { "Retry-After": String(err.retryAfterSeconds) }
        : undefined;
      return json({ ok: false, error: err.message }, err.status, extraHeaders);
    }
    console.error("[documents-xlsx-form] unexpected error:", err);
    return json({ ok: false, error: "Erreur interne du serveur." }, 500);
  }
});
