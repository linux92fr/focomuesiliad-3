// deno-lint-ignore-file no-import-prefix
// The Supabase dashboard editor deploys index.ts without the repository deno.json.
import {
  PDFDocument,
  PDFRef,
  StandardFonts,
  rgb,
} from "npm:pdf-lib@1.17.1";

import {
  buildCorsHeaders,
  createSlidingWindowLimiter,
  decodeAndValidatePngSignature,
  extractClientIp,
  isOriginAllowed,
  MAX_OFFICIAL_PDF_BYTES,
  normalizeAllowedOrigins,
  readBoundedJsonObject,
  resolveSafeOfficialPdfUrl,
  sanitizeHeaderLine,
} from "./security.ts";

const CONTACT_EMAIL = "contact@focomues-iliad.fr";
const ALLOWED_ORIGINS = normalizeAllowedOrigins(
  Deno.env.get("ALLOWED_ORIGINS") ?? Deno.env.get("ALLOWED_ORIGIN"),
);

// Rate limiters en mémoire (doublés par rate_limits Supabase si configuré)
const pdfIpLimiter = createSlidingWindowLimiter({ maxRequests: 15, windowMs: 15 * 60 * 1000 });
const emailIpLimiter = createSlidingWindowLimiter({ maxRequests: 3, windowMs: 15 * 60 * 1000 });
const emailTargetLimiter = createSlidingWindowLimiter({ maxRequests: 2, windowMs: 60 * 60 * 1000 });

async function checkPersistentRateLimit(
  key: string,
  endpoint: string,
  maxRequests: number,
  windowMs: number,
): Promise<{ ok: boolean; allowed: boolean; retryAfterSeconds: number }> {
  const supabaseUrl = (Deno.env.get("SUPABASE_URL") ?? "").replace(/\/+$/, "");
  const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? "";
  if (!supabaseUrl || !serviceKey) {
    return { ok: true, allowed: true, retryAfterSeconds: 0 };
  }
  const restHeaders = {
    Authorization: `Bearer ${serviceKey}`,
    apikey: serviceKey,
    "Content-Type": "application/json",
  };
  const now = new Date();
  const readRes = await fetch(
    `${supabaseUrl}/rest/v1/rate_limits?ip_address=eq.${encodeURIComponent(key)}&endpoint=eq.${encodeURIComponent(endpoint)}&select=id,request_count,window_start&limit=1`,
    { headers: restHeaders, signal: AbortSignal.timeout(8_000) },
  );
  if (!readRes.ok) return { ok: false, allowed: false, retryAfterSeconds: 0 };
  const rows = await readRes.json().catch(() => null);
  if (!Array.isArray(rows)) return { ok: false, allowed: false, retryAfterSeconds: 0 };
  const limit = rows[0] as { id: string; request_count: number; window_start: string } | undefined;

  const expired = !limit || now.getTime() - new Date(limit.window_start).getTime() > windowMs;
  if (expired) {
    const upsertRes = await fetch(
      `${supabaseUrl}/rest/v1/rate_limits?on_conflict=ip_address,endpoint`,
      {
        method: "POST",
        headers: { ...restHeaders, Prefer: "resolution=merge-duplicates,return=minimal" },
        body: JSON.stringify({
          ip_address: key,
          endpoint,
          request_count: 1,
          window_start: now.toISOString(),
          updated_at: now.toISOString(),
        }),
        signal: AbortSignal.timeout(8_000),
      },
    );
    return { ok: upsertRes.ok, allowed: upsertRes.ok, retryAfterSeconds: 0 };
  }

  if (limit.request_count >= maxRequests) {
    const elapsed = now.getTime() - new Date(limit.window_start).getTime();
    return {
      ok: true,
      allowed: false,
      retryAfterSeconds: Math.max(1, Math.ceil((windowMs - elapsed) / 1000)),
    };
  }

  const updRes = await fetch(
    `${supabaseUrl}/rest/v1/rate_limits?id=eq.${encodeURIComponent(limit.id)}`,
    {
      method: "PATCH",
      headers: { ...restHeaders, Prefer: "return=minimal" },
      body: JSON.stringify({
        request_count: limit.request_count + 1,
        updated_at: now.toISOString(),
      }),
      signal: AbortSignal.timeout(8_000),
    },
  );
  return { ok: updRes.ok, allowed: updRes.ok, retryAfterSeconds: 0 };
}

function json(
  data: unknown,
  status: number,
  headers: Record<string, string>,
  extraHeaders?: Record<string, string>,
) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { ...headers, "Content-Type": "application/json", ...extraHeaders },
  });
}

function clean(value: unknown, maxLength = 200) {
  return typeof value === "string" ? value.trim().slice(0, maxLength) : "";
}

function escapeHtml(value: string) {
  return value
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#039;");
}

function isValidEmail(value: string) {
  return value.length <= 254 && /^[a-z0-9._%+-]{1,64}@[a-z0-9-]{1,63}(?:\.[a-z0-9-]{1,63})+$/i.test(value);
}

function postalCode(value: unknown) {
  return clean(value, 16).replace(/\s/g, "").slice(0, 5);
}

function formatDateFr(value: unknown) {
  const raw = clean(value, 40);
  if (!raw) return "";
  const date = new Date(raw);
  if (Number.isNaN(date.getTime())) return raw;
  return date.toLocaleDateString("fr-FR");
}

function fullName(payload: Record<string, unknown>) {
  return [clean(payload.prenom, 80), clean(payload.nom, 80)].filter(Boolean).join(" ");
}

function fileSafeName(payload: Record<string, unknown>) {
  const name = [clean(payload.nom, 60), clean(payload.prenom, 60)]
    .filter(Boolean)
    .join("-")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-zA-Z0-9_-]/g, "-")
    .replace(/-+/g, "-")
    .replace(/^-|-$/g, "")
    .toLowerCase();
  return name || "adherent";
}

function uint8ToBase64(bytes: Uint8Array) {
  const chunkSize = 0x8000;
  let binary = "";
  for (let i = 0; i < bytes.length; i += chunkSize) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunkSize));
  }
  return btoa(binary);
}

async function fetchOfficialPdf() {
  const pdfUrl = resolveSafeOfficialPdfUrl(
    Deno.env.get("ADHESION_PDF_URL"),
    Deno.env.get("PUBLIC_SITE_URL") ?? Deno.env.get("SITE_URL"),
  );
  const response = await fetch(pdfUrl, {
    headers: { "cache-control": "max-age=3600" },
    redirect: "error",
    signal: AbortSignal.timeout(15_000),
  });

  if (!response.ok) {
    console.error("[generate-adhesion-pdf] official PDF fetch failed:", response.status);
    throw new Error("Bulletin officiel temporairement indisponible.");
  }

  const bytes = new Uint8Array(await response.arrayBuffer());
  if (bytes.byteLength === 0 || bytes.byteLength > MAX_OFFICIAL_PDF_BYTES) {
    throw new Error("Bulletin officiel invalide.");
  }
  return bytes;
}

function setFirstAvailableTextField(
  form: ReturnType<PDFDocument["getForm"]>,
  names: string[],
  value: string,
  options: { combed?: boolean } = {},
) {
  if (!value) return false;
  for (const name of names) {
    try {
      const field = form.getTextField(name);
      if (options.combed && !field.isCombed()) field.enableCombing();
      field.setText(value);
      return true;
    } catch {
      // champ absent dans le PDF officiel
    }
  }
  return false;
}

function checkFirstAvailableBox(
  form: ReturnType<PDFDocument["getForm"]>,
  names: string[],
) {
  for (const name of names) {
    try {
      form.getCheckBox(name).check();
      return name;
    } catch {
      // champ absent dans le PDF officiel
    }
  }
  return null;
}

type CheckBoxMark = {
  pageIndex: number;
  x: number;
  y: number;
  width: number;
  height: number;
};

function collectCheckBoxMarks(
  pdfDoc: PDFDocument,
  form: ReturnType<PDFDocument["getForm"]>,
  fieldNames: string[],
) {
  const pages = pdfDoc.getPages();
  const marks: CheckBoxMark[] = [];

  for (const fieldName of fieldNames) {
    for (const widget of form.getCheckBox(fieldName).acroField.getWidgets()) {
      const pageIndex = pages.findIndex((page) => {
        const annotations = page.node.Annots();
        if (!annotations) return false;

        for (let index = 0; index < annotations.size(); index++) {
          const value = annotations.get(index);
          const annotation =
            value instanceof PDFRef ? pdfDoc.context.lookup(value) : value;
          if (annotation === widget.dict) return true;
        }
        return false;
      });
      const rect = widget.getRectangle();
      if (pageIndex >= 0) {
        marks.push({
          pageIndex,
          x: rect.x,
          y: rect.y,
          width: rect.width,
          height: rect.height,
        });
      }
    }
  }

  return marks;
}

function drawCheckBoxMarks(pdfDoc: PDFDocument, marks: CheckBoxMark[]) {
  const pages = pdfDoc.getPages();

  // The official PDF uses embedded symbol fonts that some viewers omit.
  // Vector marks keep checked boxes visible in every PDF renderer.
  for (const mark of marks) {
    const page = pages[mark.pageIndex];
    const thickness = Math.max(
      1,
      Math.min(mark.width, mark.height) * 0.13,
    );
    const start = {
      x: mark.x + mark.width * 0.18,
      y: mark.y + mark.height * 0.48,
    };
    const elbow = {
      x: mark.x + mark.width * 0.42,
      y: mark.y + mark.height * 0.18,
    };
    const end = {
      x: mark.x + mark.width * 0.82,
      y: mark.y + mark.height * 0.82,
    };

    page.drawLine({
      start,
      end: elbow,
      thickness,
      color: rgb(0, 0, 0),
    });
    page.drawLine({
      start: elbow,
      end,
      thickness,
      color: rgb(0, 0, 0),
    });
  }
}

function tryFillPdfForm(pdfDoc: PDFDocument, payload: Record<string, unknown>) {
  const form = pdfDoc.getForm();
  const fields = form.getFields();
  if (fields.length === 0) {
    return { filled: false, fields: [] as string[], checkedBoxes: [] as string[] };
  }

  const fieldNames = fields.map((field) => field.getName());
  const civ = clean(payload.civilite).toLowerCase();
  const statut = clean(payload.statut).toLowerCase();
  const categorie = clean(payload.categorie).toLowerCase();
  const prelevement = clean(payload.prelevement).toLowerCase();
  const tempPartiel = clean(payload.tempPartiel);
  const checkedBoxes: string[] = [];

  setFirstAvailableTextField(form, ["nom", "Nom", "NOM", "last_name", "lastname"], clean(payload.nom));
  setFirstAvailableTextField(form, ["prenom", "Prénom", "Prenom", "PRENOM", "first_name", "firstname"], clean(payload.prenom));
  setFirstAvailableTextField(form, ["nom_prenom", "NomPrénom", "Nom et prénom", "adherent", "Adhérent"], fullName(payload));
  setFirstAvailableTextField(form, ["entreprise", "Entreprise", "etablissement", "Établissement", "Etablissement"], clean(payload.entreprise));
  setFirstAvailableTextField(form, ["nss", "NSS", "securite_sociale", "Sécurité sociale", "N° sécurité sociale"], clean(payload.nss));
  setFirstAvailableTextField(form, ["text_8kqdx", "classe", "Classe"], clean(payload.classe));
  setFirstAvailableTextField(form, ["text_9vfss", "niveau", "Niveau"], clean(payload.niveau));
  setFirstAvailableTextField(form, ["profession", "Profession"], clean(payload.profession));
  setFirstAvailableTextField(form, ["adresse_pers", "Adresse personnelle", "adresse", "Adresse"], clean(payload.adresse_pers));
  setFirstAvailableTextField(form, ["adresse_pers2", "Adresse personnelle 2", "adresse2", "Adresse 2"], clean(payload.adresse_pers2));
  setFirstAvailableTextField(
    form,
    ["cp_pers", "Code postal", "CP", "code_postal"],
    postalCode(payload.cp_pers),
    { combed: true },
  );
  setFirstAvailableTextField(form, ["commune_pers", "Commune", "ville", "Ville"], clean(payload.commune_pers));
  setFirstAvailableTextField(form, ["tel_fixe", "Téléphone fixe", "Telephone fixe", "telephone"], clean(payload.tel_fixe));
  setFirstAvailableTextField(form, ["portable", "Mobile", "mobile", "tel_mobile", "Téléphone portable"], clean(payload.portable));
  setFirstAvailableTextField(form, ["mail_pers", "Email", "email", "mail", "Courriel"], clean(payload.mail_pers));
  setFirstAvailableTextField(form, ["adresse_pro", "Adresse professionnelle", "adresse professionnelle"], clean(payload.adresse_pro));
  setFirstAvailableTextField(
    form,
    ["cp_pro", "CP professionnel", "Code postal professionnel"],
    postalCode(payload.cp_pro),
    { combed: true },
  );
  setFirstAvailableTextField(form, ["commune_pro", "Commune professionnelle", "Ville professionnelle"], clean(payload.commune_pro));
  setFirstAvailableTextField(form, ["tel_bureau", "Téléphone bureau", "Telephone bureau"], clean(payload.tel_bureau));
  setFirstAvailableTextField(form, ["mail_pro", "Email professionnel", "email professionnel"], clean(payload.mail_pro));
  setFirstAvailableTextField(form, ["date_debut", "Date début", "Date d'adhésion"], formatDateFr(payload.date_debut));
  setFirstAvailableTextField(form, ["lieu_debut", "Lieu", "Fait à", "fait_a"], clean(payload.lieu_debut));
  setFirstAvailableTextField(form, ["date_sign", "Date signature", "Fait le", "fait_le"], formatDateFr(payload.date_sign));

  const checkBox = (names: string[]) => {
    const checkedName = checkFirstAvailableBox(form, names);
    if (checkedName) checkedBoxes.push(checkedName);
  };

  if (civ === "mme") checkBox(["mme", "Mme", "Madame", "civilite_mme"]);
  if (civ === "mr") checkBox(["mr", "M", "Monsieur", "civilite_mr"]);
  if (statut) checkBox([statut, `statut_${statut}`]);
  if (categorie) checkBox([categorie, `categorie_${categorie}`]);
  if (tempPartiel) checkBox([tempPartiel]);
  if (prelevement === "oui") checkBox(["prelevement_oui", "prelevement oui", "oui"]);
  if (prelevement === "non") checkBox(["prelevement_non", "prelevement non", "non"]);

  if (payload.sepa) {
    setFirstAvailableTextField(form, ["sepa_nom", "Nom débiteur", "debiteur_nom"], clean(payload.sepa_nom) || fullName(payload));
    setFirstAvailableTextField(form, ["sepa_adresse", "Adresse débiteur", "debiteur_adresse"], clean(payload.sepa_adresse));
    setFirstAvailableTextField(form, ["sepa_cp", "CP débiteur", "debiteur_cp"], clean(payload.sepa_cp));
    setFirstAvailableTextField(form, ["sepa_ville", "Ville débiteur", "debiteur_ville"], clean(payload.sepa_ville));
    setFirstAvailableTextField(form, ["sepa_pays", "Pays débiteur", "debiteur_pays"], clean(payload.sepa_pays));
    setFirstAvailableTextField(form, ["sepa_iban", "IBAN", "iban"], clean(payload.sepa_iban));
    setFirstAvailableTextField(form, ["sepa_bic", "BIC", "bic"], clean(payload.sepa_bic));
    setFirstAvailableTextField(form, ["sepa_a", "Banque", "banque"], clean(payload.sepa_a));
    setFirstAvailableTextField(form, ["sepa_le", "Date mandat", "date_mandat"], formatDateFr(payload.sepa_le));
  }

  return { filled: true, fields: fieldNames, checkedBoxes };
}

async function drawFallback(pdfDoc: PDFDocument, payload: Record<string, unknown>) {
  const page = pdfDoc.getPages()[0];
  const font = await pdfDoc.embedFont(StandardFonts.Helvetica);
  const bold = await pdfDoc.embedFont(StandardFonts.HelveticaBold);
  const { height } = page.getSize();
  const color = rgb(0.04, 0.13, 0.32);

  page.drawText("Bulletin d'adhésion FO COM - données saisies en ligne", {
    x: 45,
    y: height - 55,
    size: 11,
    font: bold,
    color,
  });

  const rows = [
    ["Civilité", clean(payload.civilite)],
    ["Nom", clean(payload.nom)],
    ["Prénom", clean(payload.prenom)],
    ["Entreprise", clean(payload.entreprise)],
    ["N° sécurité sociale", clean(payload.nss)],
    ["Statut", clean(payload.statut)],
    ["Catégorie", clean(payload.categorie)],
    ["Classe / niveau", [clean(payload.classe), clean(payload.niveau)].filter(Boolean).join(" / ")],
    ["Profession", clean(payload.profession)],
    ["Adresse personnelle", [clean(payload.adresse_pers), clean(payload.adresse_pers2)].filter(Boolean).join(" ")],
    ["CP / Commune", [clean(payload.cp_pers), clean(payload.commune_pers)].filter(Boolean).join(" ")],
    ["Téléphone", [clean(payload.tel_fixe), clean(payload.portable)].filter(Boolean).join(" / ")],
    ["Email personnel", clean(payload.mail_pers)],
    ["Email pro", clean(payload.mail_pro)],
    ["Adhésion à partir du", formatDateFr(payload.date_debut)],
    ["Fait à / le", [clean(payload.lieu_debut), formatDateFr(payload.date_sign)].filter(Boolean).join(" le ")],
    ["Prélèvement", clean(payload.prelevement)],
  ];

  let y = height - 80;
  for (const [label, value] of rows) {
    if (!value) continue;
    page.drawText(`${label} :`, { x: 45, y, size: 8.5, font: bold, color });
    page.drawText(String(value).slice(0, 90), { x: 150, y, size: 8.5, font, color });
    y -= 14;
  }
}

async function addSignature(pdfDoc: PDFDocument, signatureBase64: string | undefined) {
  if (!signatureBase64) return;
  const page = pdfDoc.getPages()[0];
  const imageBytes = decodeAndValidatePngSignature(signatureBase64);
  const png = await pdfDoc.embedPng(imageBytes);
  page.drawImage(png, {
    x: 95,
    y: 42,
    width: 170,
    height: 50,
  });
}

async function sendEmail({
  to,
  subject,
  html,
  replyTo,
  filename,
  pdfBase64,
}: {
  to: string;
  subject: string;
  html: string;
  replyTo: string;
  filename: string;
  pdfBase64: string;
}) {
  const resendKey = Deno.env.get("RESEND_API_KEY");
  const fromEmail = sanitizeHeaderLine(Deno.env.get("ADHESION_FROM_EMAIL") || CONTACT_EMAIL, 160);
  if (!resendKey) throw new Error("Configuration e-mail indisponible.");

  const response = await fetch("https://api.resend.com/emails", {
    method: "POST",
    headers: {
      Authorization: `Bearer ${resendKey}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      from: fromEmail.includes("<") ? fromEmail : `FO COM UES ILIAD <${fromEmail}>`,
      to: [to],
      reply_to: sanitizeHeaderLine(replyTo, 254),
      subject: sanitizeHeaderLine(subject, 160),
      html,
      attachments: [{
        filename: sanitizeHeaderLine(filename, 120),
        content: pdfBase64,
      }],
    }),
    signal: AbortSignal.timeout(20_000),
  });

  if (!response.ok) {
    console.error("Adhesion email delivery failed", response.status);
    throw new Error("L'e-mail n'a pas pu être envoyé.");
  }
}

Deno.serve(async (req) => {
  const origin = req.headers.get("origin");
  const headers = buildCorsHeaders(origin, ALLOWED_ORIGINS);

  if (req.method === "OPTIONS") {
    if (!isOriginAllowed(origin, ALLOWED_ORIGINS)) {
      return new Response("Forbidden", { status: 403, headers });
    }
    return new Response("ok", { status: 200, headers });
  }
  if (req.method !== "POST") return json({ error: "Méthode non autorisée" }, 405, headers);
  if (!isOriginAllowed(origin, ALLOWED_ORIGINS)) {
    return json({ error: "Origine non autorisée" }, 403, headers);
  }

  try {
    const clientIp = extractClientIp(req);
    const ipPdfLimit = pdfIpLimiter.consume(clientIp);
    if (!ipPdfLimit.allowed) {
      return json(
        { error: "Trop de requêtes. Réessayez plus tard." },
        429,
        headers,
        { "Retry-After": String(ipPdfLimit.retryAfterSeconds) },
      );
    }

    const parsed = await readBoundedJsonObject(req);
    if (!parsed.ok) return json({ error: parsed.error }, parsed.status, headers);
    const payload = parsed.data;

    const deliveryMode = clean(payload.delivery_mode, 20) || "download";
    if (deliveryMode !== "download" && deliveryMode !== "email") {
      return json({ error: "Mode de livraison invalide" }, 400, headers);
    }
    const memberEmail = clean(payload.mail_pers, 254).toLowerCase();
    const sendMemberCopy = payload.send_copy_to_member === true;

    if (deliveryMode === "email") {
      if (payload.email_consent !== true) {
        return json({ error: "Consentement e-mail requis" }, 400, headers);
      }
      if (!isValidEmail(memberEmail)) {
        return json({ error: "Adresse e-mail adhérent invalide" }, 400, headers);
      }

      // SEC-C09 : Double rate-limit (mémoire + persistant) par IP et par email cible
      const memIpEmail = emailIpLimiter.consume(clientIp);
      if (!memIpEmail.allowed) {
        return json(
          { error: "Trop d'envois de bulletins depuis cette adresse. Réessayez plus tard." },
          429,
          headers,
          { "Retry-After": String(memIpEmail.retryAfterSeconds) },
        );
      }
      const memTarget = emailTargetLimiter.consume(memberEmail);
      if (!memTarget.allowed) {
        return json(
          { error: "Un bulletin a déjà été envoyé récemment pour cette adresse e-mail." },
          429,
          headers,
          { "Retry-After": String(memTarget.retryAfterSeconds) },
        );
      }
      const [persistIp, persistTarget] = await Promise.all([
        checkPersistentRateLimit(`ip:${clientIp}`, "generate-adhesion-email-ip", 3, 15 * 60 * 1000),
        checkPersistentRateLimit(`email:${memberEmail}`, "generate-adhesion-email-target", 2, 60 * 60 * 1000),
      ]);
      if (!persistIp.ok || !persistTarget.ok) {
        return json({ error: "Service d'envoi temporairement indisponible" }, 503, headers);
      }
      if (!persistIp.allowed || !persistTarget.allowed) {
        const retryAfter = Math.max(persistIp.retryAfterSeconds, persistTarget.retryAfterSeconds, 60);
        return json(
          { error: "Trop d'envois de bulletins. Réessayez plus tard." },
          429,
          headers,
          { "Retry-After": String(retryAfter) },
        );
      }
    }

    const pdfPayload = deliveryMode === "email"
      ? { ...payload, sepa: false }
      : payload;
    const officialPdfBytes = await fetchOfficialPdf();
    const pdfDoc = await PDFDocument.load(officialPdfBytes, { ignoreEncryption: true, updateMetadata: false });

    const formResult = tryFillPdfForm(pdfDoc, pdfPayload);
    const checkedBoxMarks = formResult.filled
      ? collectCheckBoxMarks(pdfDoc, pdfDoc.getForm(), formResult.checkedBoxes)
      : [];
    if (!formResult.filled) {
      await drawFallback(pdfDoc, pdfPayload);
    }

    try {
      pdfDoc.getForm().updateFieldAppearances();
    } catch (error) {
      console.warn("Mise a jour des apparences PDF partielle", error);
    }
    drawCheckBoxMarks(pdfDoc, checkedBoxMarks);
    const rawSignature = typeof pdfPayload.signature_base64 === "string"
      ? pdfPayload.signature_base64.trim()
      : "";
    if (rawSignature) {
      try {
        await addSignature(pdfDoc, rawSignature);
      } catch {
        return json({ error: "Signature PNG invalide ou trop volumineuse" }, 400, headers);
      }
    }

    if (formResult.filled) {
      // Flattening this QuarkXPress form corrupts cross-reference entries
      // with pdf-lib. Read-only fields keep the document stable instead.
      for (const field of pdfDoc.getForm().getFields()) {
        field.enableReadOnly();
      }
    }

    const pdfBytes = await pdfDoc.save({ useObjectStreams: true, addDefaultPage: false });
    const base64 = uint8ToBase64(pdfBytes);
    const filename = `bulletin-adhesion-focom-${fileSafeName(payload)}.pdf`;

    if (deliveryMode === "email") {
      const rawMemberName = sanitizeHeaderLine(fullName(payload) || "Un adhérent", 100);
      const memberNameHtml = escapeHtml(rawMemberName);
      const memberEmailHtml = escapeHtml(memberEmail);
      const contactHtml = `
        <div style="font-family:Arial,sans-serif;line-height:1.6;color:#0f172a;max-width:640px;margin:0 auto;padding:24px;">
          <div style="text-align:center;margin-bottom:18px;"><img src="https://focomues-iliad.fr/logo-focom.png" width="84" height="84" alt="FO COM UES ILIAD" style="width:84px;height:84px;border-radius:12px;" /></div>
          <h2 style="color:#dc2626;margin:0 0 16px;">Nouveau bulletin d'adhésion</h2>
          <p><strong>${memberNameHtml}</strong> vous a transmis son bulletin d'adhésion.</p>
          <p><strong>Adresse de réponse :</strong> ${memberEmailHtml}</p>
          <p>Le bulletin joint ne contient pas les éventuelles coordonnées bancaires SEPA. Le mandat bancaire doit être transmis séparément par un canal sécurisé.</p>
        </div>
      `;
      await sendEmail({
        to: CONTACT_EMAIL,
        subject: `Adhésion FO COM - ${rawMemberName}`,
        html: contactHtml,
        replyTo: memberEmail,
        filename,
        pdfBase64: base64,
      });

      let memberCopySent = false;
      let memberCopyError = false;
      if (sendMemberCopy) {
        const copyHtml = `
          <div style="font-family:Arial,sans-serif;line-height:1.6;color:#0f172a;max-width:640px;margin:0 auto;padding:24px;">
            <div style="text-align:center;margin-bottom:18px;"><img src="https://focomues-iliad.fr/logo-focom.png" width="84" height="84" alt="FO COM UES ILIAD" style="width:84px;height:84px;border-radius:12px;" /></div>
            <h2 style="color:#dc2626;margin:0 0 16px;">Votre bulletin d'adhésion</h2>
            <p>Bonjour ${memberNameHtml},</p>
            <p>Voici une copie de votre bulletin d'adhésion, transmis à FO COM UES ILIAD.</p>
            <p>Les éventuelles coordonnées bancaires SEPA ne sont pas incluses dans cet e-mail et doivent être transmises par un canal sécurisé.</p>
          </div>
        `;
        try {
          await sendEmail({
            to: memberEmail,
            subject: "Copie de votre bulletin d'adhésion FO COM",
            html: copyHtml,
            replyTo: CONTACT_EMAIL,
            filename,
            pdfBase64: base64,
          });
          memberCopySent = true;
        } catch (error) {
          memberCopyError = true;
          console.error("Adhesion member copy delivery failed", error);
        }
      }

      return json({
        email_sent: true,
        member_copy_sent: memberCopySent,
        member_copy_error: memberCopyError,
        filename,
        filled_form_fields: formResult.filled,
      }, 200, headers);
    }

    return json({
      pdf: base64,
      filename,
      filled_form_fields: formResult.filled,
      fields_detected: formResult.fields,
    }, 200, headers);
  } catch (error) {
    console.error("generate-adhesion-pdf error", error);
    return json({ error: "Erreur lors de la génération ou de l'envoi du PDF" }, 500, headers);
  }
});