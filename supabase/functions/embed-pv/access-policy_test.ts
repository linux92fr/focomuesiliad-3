import { corsHeaders, isAllowedOrigin, isElevatedRole } from "./access-policy.ts";

Deno.test("allows only explicitly configured frontend origins", () => {
  for (const origin of [
    "https://focomues-iliad.fr",
    "https://focomuesiliad-3-a9bf9.kinsta.page",
    "http://localhost:5173",
    "http://127.0.0.1:5173",
  ]) {
    if (!isAllowedOrigin(origin)) throw new Error(`Expected allowed origin: ${origin}`);
    if (corsHeaders(origin)["Access-Control-Allow-Origin"] !== origin) {
      throw new Error(`CORS origin not echoed: ${origin}`);
    }
  }
});

Deno.test("rejects unknown, lookalike, null and empty origins", () => {
  for (const origin of [
    null,
    "",
    "https://evil.example",
    "https://focomues-iliad.fr.evil.example",
    "http://focomues-iliad.fr",
  ]) {
    if (isAllowedOrigin(origin)) throw new Error(`Unexpected allowed origin: ${origin}`);
    if ("Access-Control-Allow-Origin" in corsHeaders(origin)) {
      throw new Error(`Unexpected CORS allow header for: ${origin}`);
    }
  }
});

Deno.test("allows exactly the three elevated document roles", () => {
  for (const role of ["admin", "representant", "gestionnaire_documents"]) {
    if (!isElevatedRole(role)) throw new Error(`Expected elevated role: ${role}`);
  }
  for (const role of ["adherent", "user", "moderateur", "", null, undefined, 7]) {
    if (isElevatedRole(role)) throw new Error(`Unexpected elevated role: ${String(role)}`);
  }
});
