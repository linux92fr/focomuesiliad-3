export const USER_ROLES = [
  "admin",
  "representant",
  "adherent",
  "public",
  "redacteur",
  "tresorier",
  "secretaire",
  "visio",
  "gestionnaire_documents",
  "utilisateur_ia",
  "gestionnaire_formation",
] as const;

export type UserRole = typeof USER_ROLES[number];

export const ADMIN_ROLES = [
  "admin",
  "secretaire",
  "representant",
  "redacteur",
  "tresorier",
  "gestionnaire_documents",
] as const;

export type AdminRole = typeof ADMIN_ROLES[number];

export const EDITORIAL_ROLES: readonly UserRole[] = [
  "admin",
  "redacteur",
  "representant",
];

export const CONTACT_MESSAGE_ROLES: readonly AdminRole[] = [
  "admin",
  "secretaire",
  "representant",
  "redacteur",
  "tresorier",
];

const USER_ROLE_SET = new Set<string>(USER_ROLES);

export function normalizeUserRoles(rawRoles: readonly unknown[] | null | undefined): UserRole[] {
  if (!Array.isArray(rawRoles) || rawRoles.length === 0) return [];
  const unique = new Set<UserRole>();
  for (const role of rawRoles) {
    if (typeof role === "string" && USER_ROLE_SET.has(role)) {
      unique.add(role as UserRole);
    }
  }
  return USER_ROLES.filter((role) => unique.has(role));
}

export function resolveAdminRoles(rawRoles: readonly unknown[] | null | undefined): AdminRole[] {
  const normalized = new Set<string>(normalizeUserRoles(rawRoles));
  return ADMIN_ROLES.filter((role) => normalized.has(role));
}

export function hasAnyAllowedRole<T extends string>(
  userRoles: readonly string[] | null | undefined,
  allowedRoles: readonly T[] | null | undefined,
): boolean {
  if (!Array.isArray(userRoles) || userRoles.length === 0) return false;
  if (!Array.isArray(allowedRoles) || allowedRoles.length === 0) return false;
  const assigned = new Set(userRoles);
  return allowedRoles.some((role) => assigned.has(role));
}

const DEFAULT_ADMIN_LANDING_ROUTES: ReadonlyArray<{
  subPath: string;
  roles: readonly AdminRole[];
}> = [
  { subPath: "", roles: ["admin"] },
  { subPath: "/actualites", roles: ["admin", "redacteur", "representant"] },
  { subPath: "/documents", roles: ["admin", "representant", "gestionnaire_documents"] },
  { subPath: "/reclamations", roles: ["admin", "secretaire", "representant"] },
  { subPath: "/permanences", roles: ["admin", "secretaire", "representant", "redacteur", "tresorier"] },
  { subPath: "/messages", roles: ["admin", "secretaire", "representant", "redacteur", "tresorier"] },
];

/**
 * Retourne la première sous-route admin autorisée pour les rôles d'un utilisateur,
 * évitant la boucle de redirection vers le tableau de bord (réservé `admin`).
 * Retourne `null` si aucun rôle admin n'est présent (fail-closed).
 */
export function getDefaultAdminSubPath(
  roles: readonly AdminRole[] | null | undefined,
): string | null {
  if (!Array.isArray(roles) || roles.length === 0) return null;
  for (const route of DEFAULT_ADMIN_LANDING_ROUTES) {
    if (hasAnyAllowedRole(roles, route.roles)) {
      return route.subPath;
    }
  }
  return null;
}

export const RASTER_IMAGE_MIME_EXTENSIONS: Readonly<Record<string, string>> = {
  "image/jpeg": "jpg",
  "image/png": "png",
  "image/gif": "gif",
  "image/webp": "webp",
};

export const AVATAR_IMAGE_MIME_EXTENSIONS: Readonly<Record<string, string>> = {
  "image/jpeg": "jpg",
  "image/png": "png",
  "image/webp": "webp",
};

export interface ImageValidationResult {
  ok: boolean;
  extension?: string;
  error?: string;
}

export function validateRasterImageFile(
  file: { type: string; size: number },
  options: {
    allowedMimeMap?: Readonly<Record<string, string>>;
    maxBytes?: number;
  } = {},
): ImageValidationResult {
  const allowedMap = options.allowedMimeMap ?? RASTER_IMAGE_MIME_EXTENSIONS;
  const maxBytes = options.maxBytes ?? 10 * 1024 * 1024;
  const normalizedType = (file.type || "").toLowerCase().trim();

  if (!normalizedType || !(normalizedType in allowedMap)) {
    return {
      ok: false,
      error: "Format d'image non autorisé (formats acceptés : JPG, PNG, WebP ou GIF, hors SVG).",
    };
  }
  if (!Number.isFinite(file.size) || file.size <= 0) {
    return { ok: false, error: "Le fichier image est vide." };
  }
  if (file.size > maxBytes) {
    const maxMb = Math.round((maxBytes / (1024 * 1024)) * 10) / 10;
    return { ok: false, error: `L'image ne doit pas dépasser ${maxMb} Mo.` };
  }

  return { ok: true, extension: allowedMap[normalizedType] };
}
