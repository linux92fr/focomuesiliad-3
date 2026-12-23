export const ALLOWED_ORIGINS = new Set([
  "https://focomues-iliad.fr",
  "https://focomuesiliad-3-a9bf9.kinsta.page",
  "http://localhost:5173",
  "http://127.0.0.1:5173",
]);

export const ELEVATED_ROLES = ["admin", "representant", "gestionnaire_documents"] as const;

export function isAllowedOrigin(origin: string | null): origin is string {
  return origin !== null && ALLOWED_ORIGINS.has(origin);
}

export function isElevatedRole(role: unknown): boolean {
  return typeof role === "string" && (ELEVATED_ROLES as readonly string[]).includes(role);
}

export function corsHeaders(origin: string | null): Record<string, string> {
  const headers: Record<string, string> = {
    "Access-Control-Allow-Methods": "POST, OPTIONS",
    "Access-Control-Allow-Headers": "Content-Type, Authorization, x-access-code",
    "Vary": "Origin",
  };
  if (isAllowedOrigin(origin)) headers["Access-Control-Allow-Origin"] = origin;
  return headers;
}
