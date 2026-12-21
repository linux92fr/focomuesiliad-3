import { createClient } from '@supabase/supabase-js';
import type { Database } from './types';

const PLACEHOLDER_VALUES = new Set([
  '',
  'your_supabase_project_url',
  'your_supabase_anon_key',
  'your_supabase_publishable_key',
]);

function cleanEnvValue(value: string | undefined): string {
  return (value || '').trim().replace(/^['"]|['"]$/g, '');
}

function isValidHttpUrl(value: string): boolean {
  try {
    const url = new URL(value);
    return url.protocol === 'http:' || url.protocol === 'https:';
  } catch {
    return false;
  }
}

function matchesExpectedProject(urlValue: string, expectedProjectRef: string): boolean {
  if (!expectedProjectRef) return true;

  try {
    const url = new URL(urlValue);
    return url.hostname === `${expectedProjectRef}.supabase.co`;
  } catch {
    return false;
  }
}

const rawSupabaseUrl = cleanEnvValue(import.meta.env.VITE_SUPABASE_URL);
const rawSupabaseKey = cleanEnvValue(
  import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY ||
  import.meta.env.VITE_SUPABASE_ANON_KEY,
);
const expectedProjectRef = cleanEnvValue(import.meta.env.VITE_SUPABASE_EXPECTED_PROJECT_REF);

const hasValidUrl =
  !PLACEHOLDER_VALUES.has(rawSupabaseUrl) && isValidHttpUrl(rawSupabaseUrl);
const hasValidKey = !PLACEHOLDER_VALUES.has(rawSupabaseKey);
const projectMatches = hasValidUrl && matchesExpectedProject(rawSupabaseUrl, expectedProjectRef);

export const isSupabaseConfigured = hasValidUrl && hasValidKey && projectMatches;

// Missing or inconsistent preview configuration must never silently fall back to
// the production project. The local URL is used only with offlineFetch below.
const SUPABASE_URL = isSupabaseConfigured
  ? rawSupabaseUrl
  : 'http://127.0.0.1:54321';
const SUPABASE_KEY = isSupabaseConfigured ? rawSupabaseKey : 'unconfigured-preview-anon-key';

if (!isSupabaseConfigured) {
  console.warn(
    '[FO COM] Supabase is not configured or its project reference does not match; using the offline stub.',
  );
}

const offlineFetch: typeof fetch = async () =>
  new Response(JSON.stringify({ message: 'Supabase is not configured in this environment.' }), {
    status: 503,
    headers: { 'Content-Type': 'application/json' },
  });

// Verrou en mémoire (par onglet) pour sérialiser les opérations d'auth de supabase-js
// (getSession / refreshSession). navigator.locks provoquait un AbortError intermittent
// dans certains environnements (webview, onglets multiples avec acquireTimeout), d'où
// sa désactivation précédente — mais sans verrou du tout, deux rafraîchissements de
// session concurrents peuvent se marcher dessus et laisser une requête (ex: publication
// d'article) bloquée indéfiniment en attente d'une session qui ne se résout jamais.
// Ce mutex maison évite ce problème sans dépendre de l'API navigator.locks.
const AUTH_LOCK_WATCHDOG_MS = 10_000;

// Watchdog : si une opération entrée dans la file ne rend jamais la main (fetch de
// refreshSession perdu après une mise en veille, réseau coupé, onglet en
// arrière-plan), on avance la file après AUTH_LOCK_WATCHDOG_MS. Sans cela, TOUTES
// les opérations suivantes (chaque requête Supabase appelle getSession, donc passe
// par le verrou) restent bloquées pendant toute la vie de l'onglet : spinners
// d'authentification infinis, site figé, seul un refresh du navigateur répare.
// L'appelant d'origine reçoit toujours le résultat réel de son opération ; seule la
// file d'attente est libérée après le délai.
function createAuthMutex(watchdogMs = AUTH_LOCK_WATCHDOG_MS) {
  let queue: Promise<unknown> = Promise.resolve();
  return function withLock<R>(fn: () => Promise<R>): Promise<R> {
    const result = queue.then(fn, fn);
    const settled = result.then(
      () => undefined,
      () => undefined,
    );
    let timer: ReturnType<typeof setTimeout> | undefined;
    queue = Promise.race([
      settled,
      new Promise<void>((resolve) => {
        timer = setTimeout(() => {
          console.warn(
            "[FO COM auth] Opération d'authentification bloquée depuis plus de " +
              Math.round(watchdogMs / 1000) +
              " s : la file d'attente est libérée pour ne pas figer le site.",
          );
          resolve();
        }, watchdogMs);
      }),
    ]).finally(() => {
      if (timer !== undefined) clearTimeout(timer);
    });
    return result;
  };
}

const authMutex = createAuthMutex();

export const supabase = createClient<Database>(SUPABASE_URL, SUPABASE_KEY, {
  auth: {
    storage: localStorage,
    experimental: { passkey: true },
    persistSession: true,
    autoRefreshToken: isSupabaseConfigured,
    lock: async (_name, _acquireTimeout, fn) => authMutex(fn),
  },
  ...(!isSupabaseConfigured ? { global: { fetch: offlineFetch } } : {}),
});

// Valeurs résolues, réutilisables pour un upload direct (XHR) plus robuste sur mobile
// que le fetch multipart de supabase-js (voir uploadFileViaXHR dans MesDocuments).
export const SUPABASE_PROJECT_URL = SUPABASE_URL;
export const SUPABASE_ANON_KEY = isSupabaseConfigured ? SUPABASE_KEY : '';
