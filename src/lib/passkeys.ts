import { supabase } from "@/integrations/supabase/client";
import {
  LEGACY_PASSKEY_NOTICE,
  LEGACY_PASSKEY_UNKNOWN_NOTICE,
  type LegacyPasskeyStatus,
  MAX_PASSKEY_FRIENDLY_NAME_LENGTH,
  type NativePasskeyItem,
  type RegisterPasskeyResult,
  checkLegacyPasskeysWithClient,
  deleteNativePasskeyWithClient,
  formatPasskeyError,
  isPasskeyCancellation,
  isWebAuthnSupported,
  listNativePasskeysWithClient,
  registerNativePasskeyWithClient,
  renameNativePasskeyWithClient,
  signInWithNativePasskeyWithClient,
} from "@/lib/passkeys-helpers";

export {
  LEGACY_PASSKEY_NOTICE,
  LEGACY_PASSKEY_UNKNOWN_NOTICE,
  type LegacyPasskeyStatus,
  MAX_PASSKEY_FRIENDLY_NAME_LENGTH,
  type NativePasskeyItem,
  type RegisterPasskeyResult,
  formatPasskeyError,
  isPasskeyCancellation,
  isWebAuthnSupported,
};

export async function checkLegacyPasskeys(
  userId: string,
): Promise<LegacyPasskeyStatus> {
  return checkLegacyPasskeysWithClient(supabase, userId);
}

export async function signInWithNativePasskey() {
  return signInWithNativePasskeyWithClient(supabase.auth);
}

export async function listNativePasskeys(): Promise<NativePasskeyItem[]> {
  return listNativePasskeysWithClient(supabase.auth);
}

export async function registerNativePasskey(
  friendlyName?: string,
): Promise<RegisterPasskeyResult> {
  return registerNativePasskeyWithClient(supabase.auth, friendlyName);
}

export async function renameNativePasskey(
  passkeyId: string,
  friendlyName: string,
) {
  return renameNativePasskeyWithClient(supabase.auth, passkeyId, friendlyName);
}

export async function deleteNativePasskey(passkeyId: string) {
  return deleteNativePasskeyWithClient(supabase.auth, passkeyId);
}
