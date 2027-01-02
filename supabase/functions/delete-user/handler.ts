const UUID_REGEX =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export const USER_OWNED_BUCKETS = [
  "avatars",
  "user-documents",
  "reclamations",
] as const;

export interface StorageListEntry {
  name: string;
  id: string | null;
}

export type DeleteAuthUserResult =
  | { status: "deleted" }
  | { status: "already_deleted" }
  | { status: "failed"; error: string }
  | { status: "timeout_unknown"; error: string };

export interface ReserveDeletionResult {
  ok: boolean;
  reservationToken?: string;
  reconcileRequired?: boolean;
  status?: number;
  error?: string;
}

export interface DeleteUserDeps {
  getCaller: (token: string) => Promise<{ id: string } | null>;
  getUserRoles: (userId: string) => Promise<string[] | null>;
  countOtherAdmins: (excludeUserId: string) => Promise<number | null>;
  hasBlockingReferences: (userId: string) => Promise<string | null>;
  listStorageFolderPage: (
    bucket: string,
    folder: string,
    offset: number,
    limit: number,
  ) => Promise<{ entries: StorageListEntry[]; error?: string }>;
  removeBucketPaths: (
    bucket: string,
    paths: string[],
  ) => Promise<{ error?: string }>;
  reserveUserDeletion: (
    callerId: string,
    targetUserId: string,
  ) => Promise<ReserveDeletionResult>;
  markAuthCallStarted: (
    targetUserId: string,
    reservationToken: string,
  ) => Promise<{ ok: boolean; error?: string }>;
  markOutcomeUnknown: (
    targetUserId: string,
    reservationToken: string,
  ) => Promise<void>;
  finalizeUserDeletion: (
    targetUserId: string,
    reservationToken: string,
  ) => Promise<{ ok: boolean; error?: string }>;
  releaseUserDeletion: (
    targetUserId: string,
    reservationToken: string,
  ) => Promise<void>;
  reconcileUserDeletion: (
    callerId: string,
    targetUserId: string,
    authStillExists: boolean,
  ) => Promise<{ ok: boolean; outcome?: string; error?: string }>;
  deleteAuthUser: (userId: string) => Promise<DeleteAuthUserResult>;
  checkAuthUserExists: (userId: string) => Promise<boolean | null>;
  allowedOrigins: string[];
}

export function isAuthUserNotFoundError(error: {
  status?: number;
  code?: string;
  message?: string;
}): boolean {
  if (error.code === "user_not_found") return true;
  if (
    error.status === 404 &&
    typeof error.message === "string" &&
    /\buser\s+not\s+found\b/i.test(error.message)
  ) {
    return true;
  }
  return false;
}

export async function collectUserBucketPaths(
  bucket: string,
  userId: string,
  listPage: DeleteUserDeps["listStorageFolderPage"],
): Promise<{ paths: string[]; error?: string }> {
  const pageSize = 1000;
  const queue: string[] = [userId];
  const visitedFolders = new Set<string>();
  const collected = new Set<string>();
  const safePrefix = `${userId.toLowerCase()}/`;

  while (queue.length > 0) {
    const folder = queue.shift()!;
    if (visitedFolders.has(folder)) continue;
    visitedFolders.add(folder);

    let offset = 0;
    while (true) {
      const page = await listPage(bucket, folder, offset, pageSize);
      if (page.error) {
        return { paths: [], error: page.error };
      }

      for (const entry of page.entries) {
        const rawName = (entry.name ?? "").replace(/^\/+|\/+$/g, "");
        if (!rawName || rawName === "." || rawName === "..") continue;
        const fullPath = `${folder}/${rawName}`;
        if (
          !fullPath.toLowerCase().startsWith(safePrefix) ||
          fullPath.includes("..")
        ) {
          continue;
        }
        if (entry.id === null) {
          queue.push(fullPath);
        } else {
          collected.add(fullPath);
        }
      }

      if (page.entries.length < pageSize) break;
      offset += pageSize;
    }
  }

  return { paths: Array.from(collected) };
}

function buildCorsHeaders(
  origin: string | null,
  allowedOrigins: string[],
): Record<string, string> {
  const headers: Record<string, string> = {
    "Access-Control-Allow-Methods": "POST, OPTIONS",
    "Access-Control-Allow-Headers":
      "Content-Type, Authorization, apikey, x-client-info",
    Vary: "Origin",
  };
  if (origin) {
    try {
      const parsed = new URL(origin).origin;
      if (allowedOrigins.includes(parsed)) {
        headers["Access-Control-Allow-Origin"] = parsed;
      }
    } catch {
      // ignore invalid origin
    }
  }
  return headers;
}

export async function handleDeleteUser(
  req: Request,
  deps: DeleteUserDeps,
): Promise<Response> {
  const origin = req.headers.get("Origin");
  const corsHeaders = buildCorsHeaders(origin, deps.allowedOrigins);
  const originAllowed = !origin ||
    Boolean(corsHeaders["Access-Control-Allow-Origin"]);

  const json = (body: unknown, status = 200) =>
    new Response(JSON.stringify(body), {
      status,
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });

  if (req.method === "OPTIONS") {
    return originAllowed
      ? new Response("ok", { status: 200, headers: corsHeaders })
      : new Response("Forbidden", { status: 403, headers: corsHeaders });
  }
  if (req.method !== "POST") {
    return json({ error: "Méthode non autorisée" }, 405);
  }
  if (!originAllowed) {
    return json({ error: "Origine non autorisée" }, 403);
  }

  const authHeader = req.headers.get("Authorization") ?? "";
  if (!authHeader.startsWith("Bearer ")) {
    return json({ error: "Authentification requise" }, 401);
  }
  const token = authHeader.slice(7).trim();
  if (!token) {
    return json({ error: "Authentification requise" }, 401);
  }

  const caller = await deps.getCaller(token);
  if (!caller) {
    return json({ error: "Session invalide ou expirée" }, 401);
  }

  const callerRoles = await deps.getUserRoles(caller.id);
  if (!callerRoles) {
    return json({ error: "Vérification des droits indisponible" }, 503);
  }
  if (!callerRoles.includes("admin")) {
    return json({ error: "Accès réservé aux administrateurs" }, 403);
  }

  let body: { userId?: unknown };
  try {
    body = await req.json();
  } catch {
    return json({ error: "Corps JSON invalide" }, 400);
  }

  const userId = typeof body?.userId === "string" ? body.userId.trim() : "";
  if (!UUID_REGEX.test(userId)) {
    return json({ error: "Identifiant utilisateur invalide" }, 400);
  }

  if (userId.toLowerCase() === caller.id.toLowerCase()) {
    return json(
      { error: "Vous ne pouvez pas supprimer votre propre compte." },
      400,
    );
  }

  const targetRoles = await deps.getUserRoles(userId);
  if (targetRoles === null) {
    return json({ error: "Vérification du compte cible indisponible" }, 503);
  }
  if (targetRoles.includes("admin")) {
    const otherAdmins = await deps.countOtherAdmins(userId);
    if (otherAdmins === null) {
      return json(
        { error: "Vérification des administrateurs indisponible" },
        503,
      );
    }
    if (otherAdmins < 1) {
      return json(
        { error: "Impossible de supprimer le dernier administrateur." },
        409,
      );
    }
  }

  const blockingRef = await deps.hasBlockingReferences(userId);
  if (blockingRef) {
    return json({ error: blockingRef }, 409);
  }

  const reserved = await deps.reserveUserDeletion(caller.id, userId);

  if (!reserved.ok && reserved.reconcileRequired) {
    const exists = await deps.checkAuthUserExists(userId);
    if (exists === null) {
      return json(
        {
          error:
            "Une suppression précédente a un état Auth indéterminé ; réessayez ultérieurement.",
        },
        504,
      );
    }
    const reconciled = await deps.reconcileUserDeletion(
      caller.id,
      userId,
      exists,
    );
    if (!reconciled.ok) {
      return json(
        { error: reconciled.error ?? "Réconciliation impossible." },
        409,
      );
    }
    if (!exists && reconciled.outcome === "completed") {
      return json({ success: true, userId });
    }
    // AG-113 : si le compte existe encore lors de la sonde, ne pas libérer la réservation
    return json(
      {
        error:
          "Une suppression précédente reste en attente de confirmation Auth (outcome_unknown) ; le compte demeure protégé.",
      },
      409,
    );
  }

  if (!reserved.ok || !reserved.reservationToken) {
    return json(
      { error: reserved.error ?? "Suppression refusée." },
      reserved.status ?? 409,
    );
  }
  const reservationToken = reserved.reservationToken;

  for (const bucket of USER_OWNED_BUCKETS) {
    const listed = await collectUserBucketPaths(
      bucket,
      userId,
      deps.listStorageFolderPage,
    );
    if (listed.error) {
      await deps.releaseUserDeletion(userId, reservationToken);
      return json(
        { error: `Impossible de lister les fichiers Storage (${bucket}).` },
        502,
      );
    }
    for (let i = 0; i < listed.paths.length; i += 1000) {
      const chunk = listed.paths.slice(i, i + 1000);
      const removed = await deps.removeBucketPaths(bucket, chunk);
      if (removed.error) {
        await deps.releaseUserDeletion(userId, reservationToken);
        return json(
          { error: `Échec du nettoyage Storage (${bucket}).` },
          502,
        );
      }
    }
  }

  // Transition obligatoire vers auth_call_started avant tout appel GoTrue
  // (protège contre la purge par TTL même si GoTrue dépasse 120s)
  const started = await deps.markAuthCallStarted(userId, reservationToken);
  if (!started.ok) {
    return json(
      { error: started.error ?? "Réservation expirée avant l'appel Auth." },
      409,
    );
  }

  const authResult = await deps.deleteAuthUser(userId);

  if (
    authResult.status === "deleted" ||
    authResult.status === "already_deleted"
  ) {
    const finalized = await deps.finalizeUserDeletion(userId, reservationToken);
    if (!finalized.ok) {
      return json(
        { error: "Finalisation de la suppression impossible." },
        500,
      );
    }
    return json({ success: true, userId });
  }

  if (authResult.status === "failed") {
    await deps.releaseUserDeletion(userId, reservationToken);
    return json({ error: "Suppression du compte impossible." }, 500);
  }

  // Timeout / résultat ambigu : ne JAMAIS libérer sur la seule base d'un timeout ou d'une sonde positive
  const stillExists = await deps.checkAuthUserExists(userId);
  if (stillExists === false) {
    const finalized = await deps.finalizeUserDeletion(userId, reservationToken);
    if (!finalized.ok) {
      return json(
        { error: "Finalisation de la suppression impossible." },
        500,
      );
    }
    return json({ success: true, userId });
  }

  await deps.markOutcomeUnknown(userId, reservationToken);
  return json(
    {
      error:
        "Délai dépassé lors de la suppression du compte ; la réservation est conservée en outcome_unknown pour protéger les rôles.",
    },
    504,
  );
}
