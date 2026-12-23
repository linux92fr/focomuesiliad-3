export interface ReindexHttpResult {
  ok: boolean;
  status: number;
  body?: Record<string, unknown>;
}

export interface ReindexDocumentDependencies<T> {
  filename: string;
  token: string;
  acquireLock: (filename: string, token: string) => Promise<ReindexHttpResult>;
  download: (filename: string) => Promise<T>;
  extractText: (file: T) => Promise<{ text: string; usedOcr: boolean }>;
  renewLock: (filename: string, token: string) => Promise<ReindexHttpResult>;
  index: (args: { filename: string; token: string; text: string }) => Promise<ReindexHttpResult>;
  releaseLock: (filename: string, token: string) => Promise<void>;
  onReleaseError?: (error: unknown) => void;
}

export interface ReindexDocumentResult {
  chunksIndexed: number;
  usedOcr: boolean;
}

export class ReindexDocumentError extends Error {
  constructor(message: string, readonly outcomeUnknown = false) {
    super(message);
    this.name = "ReindexDocumentError";
  }
}

function responseError(result: ReindexHttpResult, fallback: string): string {
  const message = result.body?.error;
  return typeof message === "string" && message.length > 0 ? message : fallback;
}

export async function reindexDocument<T>(
  deps: ReindexDocumentDependencies<T>,
): Promise<ReindexDocumentResult> {
  let lockAttempted = false;
  let indexOutcomeUnknown = false;

  try {
    // Set before the request: a transport failure can hide a successful acquisition.
    lockAttempted = true;
    const acquired = await deps.acquireLock(deps.filename, deps.token);
    if (!acquired.ok) {
      lockAttempted = false;
      throw new ReindexDocumentError(
        responseError(acquired, "Impossible de verrouiller ce PDF."),
      );
    }

    // The source PDF must be read only after the lock is held.
    const file = await deps.download(deps.filename);
    const extracted = await deps.extractText(file);

    // Re-acquiring with the same token renews the two-hour lease immediately
    // before the potentially mutating index request.
    const renewed = await deps.renewLock(deps.filename, deps.token);
    if (!renewed.ok) {
      // Release is scoped to filename + token on the server. If another
      // holder owns the lease, this release is a safe no-op (HTTP 409).
      throw new ReindexDocumentError(
        responseError(renewed, "Le verrou du PDF a expiré ou a été perdu."),
      );
    }

    indexOutcomeUnknown = true;
    const indexed = await deps.index({
      filename: deps.filename,
      token: deps.token,
      text: extracted.text,
    });

    // The Edge Function validates input and returns 4xx before calling the
    // atomic SQL replacement RPC. 5xx and transport failures remain uncertain.
    if (!indexed.ok) {
      if (indexed.status >= 400 && indexed.status < 500) {
        indexOutcomeUnknown = false;
      }
      throw new ReindexDocumentError(
        responseError(indexed, "Erreur serveur pendant l'indexation."),
        indexOutcomeUnknown,
      );
    }

    const count = indexed.body?.chunks_indexed;
    if (typeof count !== "number" || !Number.isInteger(count) || count <= 0) {
      throw new ReindexDocumentError(
        "Réponse d'indexation invalide : résultat à vérifier avant toute nouvelle tentative.",
        true,
      );
    }

    indexOutcomeUnknown = false;
    return { chunksIndexed: count, usedOcr: extracted.usedOcr };
  } catch (error) {
    if (error instanceof ReindexDocumentError) throw error;
    throw new ReindexDocumentError(
      error instanceof Error ? error.message : "Erreur inattendue pendant la réindexation.",
      indexOutcomeUnknown,
    );
  } finally {
    if (lockAttempted && !indexOutcomeUnknown) {
      try {
        await deps.releaseLock(deps.filename, deps.token);
      } catch (error) {
        deps.onReleaseError?.(error);
      }
    }
  }
}
