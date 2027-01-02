import { createClient } from '@supabase/supabase-js';
import type { Database } from './types';

const PLACEHOLDER_VALUES = new Set([
  '',
  'your_supabase_project_url',
  'your_supabase_anon_key',
]);

const SUPABASE_HOST_REGEX = /^([a-z0-9-]+)\.supabase\.co$/i;
const PUBLISHABLE_KEY_REGEX = /^sb_publishable_[A-Za-z0-9_-]{16,}$/;
const OFFLINE_SUPABASE_URL = 'https://unconfigured.supabase.invalid';

function cleanEnvValue(value: string | undefined): string {
  return (value || '').trim().replace(/^['"]|['"]$/g, '');
}

function parseSupabaseUrl(value: string): { url: string; projectRef: string } | null {
  if (!value || PLACEHOLDER_VALUES.has(value)) return null;
  try {
    const parsed = new URL(value);
    if (parsed.protocol !== 'https:') return null;
    const match = SUPABASE_HOST_REGEX.exec(parsed.hostname);
    if (!match) return null;
    return {
      url: parsed.origin,
      projectRef: match[1].toLowerCase(),
    };
  } catch {
    return null;
  }
}

function decodeBase64Url(segment: string): string | null {
  try {
    const normalized = segment.replace(/-/g, '+').replace(/_/g, '/');
    const padLength = (4 - (normalized.length % 4)) % 4;
    const padded = normalized + '='.repeat(padLength);
    if (typeof atob === 'function') {
      return atob(padded);
    }
    return null;
  } catch {
    return null;
  }
}

type KeyValidationResult =
  | { valid: true; jwtProjectRef: string | null }
  | { valid: false; reason: string };

function validateSupabaseKey(key: string): KeyValidationResult {
  if (!key || PLACEHOLDER_VALUES.has(key)) {
    return { valid: false, reason: 'VITE_SUPABASE_ANON_KEY est absente ou placeholder.' };
  }

  if (PUBLISHABLE_KEY_REGEX.test(key)) {
    return { valid: true, jwtProjectRef: null };
  }

  const parts = key.split('.');
  if (parts.length !== 3 || parts.some((p) => p.length === 0)) {
    return { valid: false, reason: 'Format de clé Supabase invalide.' };
  }

  const decodedPayload = decodeBase64Url(parts[1]);
  if (!decodedPayload) {
    return { valid: false, reason: 'Payload JWT illisible dans VITE_SUPABASE_ANON_KEY.' };
  }

  try {
    const payload = JSON.parse(decodedPayload) as Record<string, unknown>;
    if (!payload || typeof payload !== 'object') {
      return { valid: false, reason: 'Payload JWT invalide dans VITE_SUPABASE_ANON_KEY.' };
    }
    const ref = typeof payload.ref === 'string' ? payload.ref.trim().toLowerCase() : null;
    const role = typeof payload.role === 'string' ? payload.role : null;
    if (!ref && !role) {
      return { valid: false, reason: 'Claims JWT Supabase manquants (ref/role).' };
    }
    return { valid: true, jwtProjectRef: ref };
  } catch {
    return { valid: false, reason: 'JSON JWT invalide dans VITE_SUPABASE_ANON_KEY.' };
  }
}

const rawSupabaseUrl = cleanEnvValue(import.meta.env.VITE_SUPABASE_URL);
const rawSupabaseKey = cleanEnvValue(import.meta.env.VITE_SUPABASE_ANON_KEY);

const parsedUrl = parseSupabaseUrl(rawSupabaseUrl);
const keyCheck = validateSupabaseKey(rawSupabaseKey);

let configError: string | null = null;
if (!parsedUrl) {
  configError = 'VITE_SUPABASE_URL est absente ou ne correspond pas à un endpoint https://<ref>.supabase.co valide.';
} else if (!keyCheck.valid) {
  configError = keyCheck.reason;
} else if (keyCheck.jwtProjectRef && keyCheck.jwtProjectRef !== parsedUrl.projectRef) {
  configError =
    `Discordance de projet Supabase : l'URL cible "${parsedUrl.projectRef}" alors que la clé JWT correspond à "${keyCheck.jwtProjectRef}".`;
}

export const isSupabaseConfigured = configError === null;

if (!isSupabaseConfigured) {
  console.error(`[FO COM] Configuration Supabase invalide (${configError}) — client réel désactivé (mode hors ligne).`);
}

const SUPABASE_URL = isSupabaseConfigured && parsedUrl ? parsedUrl.url : '';
const SUPABASE_KEY = isSupabaseConfigured ? rawSupabaseKey : '';

const CLIENT_SUPABASE_URL = SUPABASE_URL || OFFLINE_SUPABASE_URL;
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

export const supabase = createClient<Database>(CLIENT_SUPABASE_URL, OFFLINE_SUPABASE_KEY, {
  auth: {
    storage: localStorage,
    experimental: { passkey: true },
    persistSession: true,
    autoRefreshToken: isSupabaseConfigured,
    lock: async (_name, _acquireTimeout, fn) => authMutex(fn),
  },
  ...(isSupabaseConfigured ? {} : { global: { fetch: offlineFetch } }),
});

// Valeurs résolues, réutilisables pour un upload direct (XHR) plus robuste sur mobile
// que le fetch multipart de supabase-js (voir uploadFileViaXHR dans MesDocuments).
export const SUPABASE_PROJECT_URL = SUPABASE_URL;
export const SUPABASE_ANON_KEY = SUPABASE_KEY;