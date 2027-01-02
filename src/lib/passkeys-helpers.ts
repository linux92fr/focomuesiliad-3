export const LEGACY_PASSKEY_NOTICE =
  "Votre ancienne clé d'accès doit être réenregistrée pour utiliser le nouveau système de connexion sécurisé. Vous pouvez ajouter une nouvelle clé d'accès depuis votre profil.";

export const LEGACY_PASSKEY_UNKNOWN_NOTICE =
  "La vérification d'éventuelles anciennes clés d'accès n'a pas pu être effectuée. Vous pouvez néanmoins enregistrer une nouvelle clé d'accès.";

export const MAX_PASSKEY_FRIENDLY_NAME_LENGTH = 120;

export type LegacyPasskeyStatus = "present" | "none" | "unknown";

export interface NativePasskeyItem {
  id: string;
  friendly_name?: string;
  created_at: string;
  last_used_at?: string;
}

export interface RegisterPasskeyResult<T = unknown> {
  credential: T;
  renamed: boolean;
  renameWarning?: string;
}

export interface PasskeyAuthClient {
  signInWithPasskey: () => Promise<{
    data: { user: unknown; session?: unknown } | null;
    error: unknown;
  }>;
  registerPasskey: () => Promise<{
    data: { id?: unknown } | null;
    error: unknown;
  }>;
  passkey: {
    list: () => Promise<{ data: unknown[] | null; error: unknown }>;
    update: (params: {
      passkeyId: string;
      friendlyName: string;
    }) => Promise<{ error: unknown }>;
    delete: (params: { passkeyId: string }) => Promise<{ error: unknown }>;
  };
}

export function isWebAuthnSupported(): boolean {
  return (
    typeof window !== "undefined" &&
    typeof window.PublicKeyCredential !== "undefined"
  );
}

export function isPasskeyCancellation(err: unknown): boolean {
  if (!err || typeof err !== "object") return false;
  const name = (err as { name?: unknown }).name;
  return name === "NotAllowedError" || name === "AbortError";
}

export function formatPasskeyError(err: unknown, fallback: string): string {
  if (err && typeof err === "object") {
    const e = err as { code?: unknown; name?: unknown; message?: unknown };
    if (e.code === "webauthn_challenge_expired") {
      return "La session de vérification a expiré. Veuillez réessayer.";
    }
    if (e.name === "TimeoutError") {
      return "La demande de clé d'accès a expiré. Veuillez réessayer.";
    }
    if (typeof e.message === "string" && e.message.trim().length > 0) {
      const lower = e.message.toLowerCase();
      if (
        lower.includes("failed to fetch") ||
        lower.includes("networkerror") ||
        lower.includes("network request failed")
      ) {
        return "Erreur réseau lors de la communication avec le service d'authentification.";
      }
      return e.message;
    }
  }
  return fallback;
}

export function normalizePasskeyId(passkeyId: string): string {
  const trimmed = typeof passkeyId === "string" ? passkeyId.trim() : "";
  if (!trimmed) {
    throw new Error("Identifiant de clé d'accès manquant.");
  }
  return trimmed;
}

export function normalizeFriendlyName(friendlyName: string): string {
  const trimmed = typeof friendlyName === "string" ? friendlyName.trim() : "";
  if (!trimmed) {
    throw new Error("Le nom de la clé d'accès ne peut pas être vide.");
  }
  if (trimmed.length > MAX_PASSKEY_FRIENDLY_NAME_LENGTH) {
    throw new Error(
      `Le nom de la clé d'accès ne peut pas dépasser ${MAX_PASSKEY_FRIENDLY_NAME_LENGTH} caractères.`,
    );
  }
  return trimmed;
}

export interface LegacyPasskeyQueryClient {
  from: (table: "passkey_credentials") => {
    select: (
      columns: string,
      opts: { count: "exact"; head: true },
    ) => {
      eq: (
        col: string,
        val: string,
      ) => Promise<{ count: number | null; error: unknown }>;
    };
  };
}

export async function checkLegacyPasskeysWithClient(
  client: LegacyPasskeyQueryClient,
  userId: string,
): Promise<LegacyPasskeyStatus> {
  if (!userId) return "unknown";
  try {
    const { count, error } = await client
      .from("passkey_credentials")
      .select("id", { count: "exact", head: true })
      .eq("user_id", userId);
    if (error || count === null) return "unknown";
    return count > 0 ? "present" : "none";
  } catch {
    return "unknown";
  }
}

export async function signInWithNativePasskeyWithClient(
  authClient: Pick<PasskeyAuthClient, "signInWithPasskey">,
  supported = isWebAuthnSupported(),
) {
  if (!supported) {
    throw new Error("Ce navigateur ne prend pas en charge les clés d'accès (WebAuthn).");
  }
  const { data, error } = await authClient.signInWithPasskey();
  if (error || !data?.user) {
    throw error ?? new Error("Connexion par clé d'accès impossible.");
  }
  return data;
}

export async function listNativePasskeysWithClient(
  authClient: Pick<PasskeyAuthClient, "passkey">,
): Promise<NativePasskeyItem[]> {
  const { data, error } = await authClient.passkey.list();
  if (error) throw error;
  return (data ?? []) as NativePasskeyItem[];
}

export async function registerNativePasskeyWithClient(
  authClient: Pick<PasskeyAuthClient, "registerPasskey" | "passkey">,
  friendlyName?: string,
  supported = isWebAuthnSupported(),
): Promise<RegisterPasskeyResult> {
  if (!supported) {
    throw new Error("Ce navigateur ne prend pas en charge les clés d'accès (WebAuthn).");
  }
  const { data, error } = await authClient.registerPasskey();
  if (error) throw error;

  const trimmed = typeof friendlyName === "string" ? friendlyName.trim() : "";
  if (!trimmed) {
    return { credential: data, renamed: false };
  }

  if (!data || typeof data.id !== "string" || !data.id.trim()) {
    return {
      credential: data,
      renamed: false,
      renameWarning:
        "Clé d'accès enregistrée, mais son nom personnalisé n'a pas pu être appliqué.",
    };
  }

  const safeName = trimmed.slice(0, MAX_PASSKEY_FRIENDLY_NAME_LENGTH);
  try {
    const { error: updateError } = await authClient.passkey.update({
      passkeyId: data.id,
      friendlyName: safeName,
    });
    if (updateError) {
      return {
        credential: data,
        renamed: false,
        renameWarning:
          "Clé d'accès enregistrée, mais le renommage a échoué. Vous pouvez la renommer depuis la liste.",
      };
    }
    return { credential: data, renamed: true };
  } catch {
    return {
      credential: data,
      renamed: false,
      renameWarning:
        "Clé d'accès enregistrée, mais le renommage a échoué. Vous pouvez la renommer depuis la liste.",
    };
  }
}

export async function renameNativePasskeyWithClient(
  authClient: Pick<PasskeyAuthClient, "passkey">,
  passkeyId: string,
  friendlyName: string,
) {
  const id = normalizePasskeyId(passkeyId);
  const name = normalizeFriendlyName(friendlyName);
  const { error } = await authClient.passkey.update({
    passkeyId: id,
    friendlyName: name,
  });
  if (error) throw error;
}

export async function deleteNativePasskeyWithClient(
  authClient: Pick<PasskeyAuthClient, "passkey">,
  passkeyId: string,
) {
  const id = normalizePasskeyId(passkeyId);
  const { error } = await authClient.passkey.delete({ passkeyId: id });
  if (error) throw error;
}
