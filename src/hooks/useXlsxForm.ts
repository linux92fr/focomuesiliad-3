import { useEffect, useState } from "react";
import { useAuth } from "@/hooks/useAuth";
import { supabase } from "@/integrations/supabase/client";

// Accès aux formulaires de saisie Excel (edge function documents-xlsx-form).
// Identité : membre connecté OU invité avec code d'accès nominatif
// (même clé locale que l'espace documents : les deux accès sont partagés).

const GUEST_STORAGE_KEY = "espace-documents-guest";
const RESOURCE_RETRY_DELAYS_MS = [3000, 6000];

export type FormGuest = { code: string; name: string };

export function readStoredGuest(): FormGuest | null {
  if (typeof window === "undefined") return null;
  try {
    const raw = window.localStorage.getItem(GUEST_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as { code?: string; name?: string };
    if (parsed?.code && parsed?.name) {
      return { code: String(parsed.code), name: String(parsed.name) };
    }
  } catch {
    /* stockage illisible */
  }
  window.localStorage.removeItem(GUEST_STORAGE_KEY);
  return null;
}

export function storeGuest(guest: FormGuest | null) {
  if (guest) window.localStorage.setItem(GUEST_STORAGE_KEY, JSON.stringify(guest));
  else window.localStorage.removeItem(GUEST_STORAGE_KEY);
}

const sleep = (ms: number) => new Promise((resolve) => window.setTimeout(resolve, ms));

type FormResult = { ok?: boolean; error?: string; code?: string; message?: string };

// Appelle l'edge function avec relance automatique si l'isolat est momentanément
// saturé (546 WORKER_RESOURCE_LIMIT : le classeur Suivi_EP_FO.xlsx est volumineux).
export async function callXlsxForm<T>(
  action: string,
  guest: FormGuest | null,
  body: Record<string, unknown>,
): Promise<T> {
  const payload: Record<string, unknown> = guest
    ? { ...body, code: guest.code, name: guest.name }
    : { ...body };
  let attempt = 0;
  for (;;) {
    const { data, error } = await supabase.functions.invoke(
      "documents-xlsx-form?action=" + action,
      { body: payload },
    );
    if (error) {
      const context = (error as { context?: Response }).context;
      let status = 0;
      let message = "La saisie a échoué. Réessayez dans quelques instants.";
      if (context) {
        status = context.status;
        try {
          const parsed = (await context.json()) as FormResult;
          if (parsed.code === "WORKER_RESOURCE_LIMIT") {
            message = "Le serveur de saisie est momentanément saturé, nouvel essai en cours…";
          } else {
            message = parsed.error || parsed.message || message;
          }
        } catch {
          /* réponse non JSON */
        }
      }
      if (status === 546 && attempt < RESOURCE_RETRY_DELAYS_MS.length) {
        await sleep(RESOURCE_RETRY_DELAYS_MS[attempt]);
        attempt += 1;
        continue;
      }
      throw new Error(message);
    }
    const result = (data ?? {}) as FormResult;
    if (result.ok === false) throw new Error(result.error || "La saisie a échoué.");
    return data as T;
  }
}

// Identité partagée par les formulaires : membre connecté ou invité (code + nom).
export function useXlsxFormIdentity() {
  const { user, loading: authLoading } = useAuth();
  const [guest, setGuestState] = useState<FormGuest | null>(() => readStoredGuest());

  useEffect(() => {
    if (authLoading || user) return;
    let cancelled = false;
    void Promise.resolve().then(() => {
      if (cancelled) return;
      const stored = readStoredGuest();
      setGuestState((current) =>
        current?.code === stored?.code ? current : stored,
      );
    });
    return () => {
      cancelled = true;
    };
  }, [authLoading, user]);

  const setGuest = (next: FormGuest | null) => {
    storeGuest(next);
    setGuestState(next);
  };

  return {
    user,
    authLoading,
    guest,
    setGuest,
    identified: Boolean(user) || Boolean(guest),
  };
}

/* ------------------------------ Types des réponses ------------------------------ */

export type EpInfo = {
  ok: true;
  years: string[];
  lists: {
    entite: string[];
    entiteFutures: string[];
    elu: string[];
    dsrs: string[];
    zone: string[];
    modalite: string[];
    statut: string[];
    cr: string[];
    conclusion: string[];
    transport: string[];
  };
  identity: { kind: string; name: string };
};

export type SondageResponse = {
  statut: string;
  mode: string;
  suppleant: string;
  modeSuppleant: string;
} | null;

export type SondageInfo = {
  ok: true;
  meetings: { sheet: string; date: string | null; modality: string }[];
  titulaires: string[];
  suppleants: string[];
  modes: string[];
  me: {
    titulaire: string | null;
    isAdmin: boolean;
    responses: Record<string, SondageResponse>;
  };
};

export type SondageRecapRow = {
  titulaire: string;
  statut: string;
  mode: string;
  suppleant: string;
  modeSuppleant: string;
};

export type SondageRecap = {
  ok: true;
  meetings: { sheet: string; date: string | null; modality: string }[];
  titulaires: string[];
  suppleants: string[];
  modes: string[];
  recap: Record<string, SondageRecapRow[]>;
};

export type SondageSubmitResult = {
  ok: true;
  meeting: string;
  titulaire: string;
  statut: string;
  mode: string | null;
  suppleant: string | null;
  modeSuppleant: string | null;
  size: number | null;
  dryRun?: boolean;
};
