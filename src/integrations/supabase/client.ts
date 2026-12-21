import { createClient } from '@supabase/supabase-js';
import type { Database } from './types';

const PROJECT_SUPABASE_URL = 'https://qinekdmyycyujsrcsfbe.supabase.co';
const PLACEHOLDER_VALUES = new Set([
  '',
  'your_supabase_project_url',
  'your_supabase_anon_key',
]);

function cleanEnvValue(value: string | undefined): string {
  return (value || '').trim().replace(/^['\"]|['\"]$/g, '');
}

function isValidHttpUrl(value: string): boolean {
  try {
    const url = new URL(value);
    return url.protocol === 'http:' || url.protocol === 'https:';
  } catch {
    return false;
  }
}

const rawSupabaseUrl = cleanEnvValue(import.meta.env.VITE_SUPABASE_URL);
// Prefer the modern publishable key. Keep the legacy variable as a temporary
// fallback so existing Kinsta environments continue to work during migration.
const rawPublishableKey = cleanEnvValue(import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY);
const rawLegacyAnonKey = cleanEnvValue(import.meta.env.VITE_SUPABASE_ANON_KEY);
const rawSupabaseKey = rawPublishableKey || rawLegacyAnonKey;

const SUPABASE_URL = !PLACEHOLDER_VALUES.has(rawSupabaseUrl) && isValidHttpUrl(rawSupabaseUrl)
  ? rawSupabaseUrl
  : PROJECT_SUPABASE_URL;

const SUPABASE_KEY = !PLACEHOLDER_VALUES.has(rawSupabaseKey)
  ? rawSupabaseKey
  : '';

export const isSupabaseConfigured = Boolean(SUPABASE_KEY);

if (!isSupabaseConfigured) {
  console.warn(
    '[FO COM] VITE_SUPABASE_PUBLISHABLE_KEY (or legacy VITE_SUPABASE_ANON_KEY) is not set — running with offline Supabase stub so the preview can boot.'
  );
}

const OFFLINE_SUPABASE_KEY = SUPABASE_KEY || 'unconfigured-preview-anon-key';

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
// L'appelant d'origine reçoit toujours le résultat réel de son opération ; seule
// la file d'attente est libérée après le délai.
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

export const supabase = createClient<Database>(SUPABASE_URL, OFFLINE_SUPABASE_KEY, {
  auth: {
    storage: localStorage,
    experimental: { passkey: true },
    persistSession: true,
    autoRefreshToken: isSupabaseConfigured,
    lock: async (_name, _acquireTimeout, fn) => authMutex(fn),
  },
  ...(isSupabaseConfigured ? {} : { global: { fetch: offlineFetch } }),
});

// Legacy export name retained to avoid breaking existing direct-XHR callers.
// The value may now be either the publishable key or the legacy anon key.
export const SUPABASE_PROJECT_URL = SUPABASE_URL;
export const SUPABASE_ANON_KEY = SUPABASE_KEY;
