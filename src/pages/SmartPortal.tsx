import { FormEvent, useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import { supabase } from "@/integrations/supabase/client";
import {
  formatPasskeyError,
  isPasskeyCancellation,
  isWebAuthnSupported,
  listNativePasskeys,
  registerNativePasskey,
  signInWithNativePasskey,
  deleteNativePasskey,
} from "@/lib/passkeys";
import AssistantIAPage from "@/components/admin/AssistantIAPage";
import { Bot, Loader2, LogIn, LogOut, ShieldCheck, Fingerprint, KeyRound, Trash2, Mail } from "lucide-react";

type ViewState = "checking" | "signed-out" | "denied" | "allowed";
type Passkey = { id: string; friendly_name?: string; created_at: string; last_used_at?: string };

const AUTH_CHECK_TIMEOUT_MS = 10_000;

// Comme dans AdminAuthContext/SupabaseAuthContext : aucun appel d'authentification
// ni de rôle ne doit pouvoir laisser le spinner "Vérification de votre accès…"
// tourner à l'infini si le verrou Supabase est bloqué.
const withAuthTimeout = async <T,>(
  promise: Promise<T>,
  timeoutMs = AUTH_CHECK_TIMEOUT_MS,
): Promise<T> => {
  let timer: ReturnType<typeof window.setTimeout> | undefined;
  const timeout = new Promise<never>((_, reject) => {
    timer = window.setTimeout(() => reject(new Error("Délai d'authentification dépassé")), timeoutMs);
  });
  try {
    return await Promise.race([promise, timeout]);
  } finally {
    if (timer) window.clearTimeout(timer);
  }
};

export default function SmartPortal() {
  const navigate = useNavigate();
  const [state, setState] = useState<ViewState>("checking");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [resetRequested, setResetRequested] = useState(false);
  const [resetBusy, setResetBusy] = useState(false);
  const [busy, setBusy] = useState(false);
  const [method, setMethod] = useState<"password" | "passkey">("password");
  const [error, setError] = useState("");
  const [passkeys, setPasskeys] = useState<Passkey[]>([]);
  const [passkeyBusy, setPasskeyBusy] = useState(false);
  const [passkeyMessage, setPasskeyMessage] = useState("");

  const verifyAccess = async (userId: string) => {
    try {
      const { data, error: roleError } = await withAuthTimeout(
        supabase
          .from("user_roles")
          .select("role")
          .eq("user_id", userId)
          .then((result) => result),
      );
      if (roleError) {
        setError("Impossible de vérifier les autorisations. Réessayez plus tard.");
        setState("denied");
        return;
      }
      if ((data ?? []).some((item) => item.role === "utilisateur_ia")) {
        setState("allowed");
      } else {
        setState("denied");
        setError("Ce compte n'a pas le rôle « Utilisateur IA ». Contactez un administrateur.");
      }
    } catch {
      setError("La vérification de l'accès prend trop de temps. Rechargez la page puis réessayez.");
      setState("denied");
    }
  };

  useEffect(() => {
    let active = true;
    // Filet de sécurité : on ne reste jamais bloqué sur l'état "checking".
    const failSafe = window.setTimeout(() => {
      if (active) setState("signed-out");
    }, AUTH_CHECK_TIMEOUT_MS);
    withAuthTimeout(supabase.auth.getSession()).then(async ({ data: { session } }) => {
      if (!active) return;
      if (session?.user) await verifyAccess(session.user.id);
      else setState("signed-out");
    }).catch(() => {
      if (active) setState("signed-out");
    }).finally(() => window.clearTimeout(failSafe));
    const { data: { subscription } } = supabase.auth.onAuthStateChange((event, session) => {
      if (!active) return;
      if (event === "SIGNED_OUT" || !session?.user) {
        setState("signed-out");
      } else if (event === "SIGNED_IN" || event === "TOKEN_REFRESHED") {
        void verifyAccess(session.user.id);
      }
    });
    return () => { active = false; window.clearTimeout(failSafe); subscription.unsubscribe(); };
  }, []);

  const webAuthnSupported = isWebAuthnSupported();

  const signInWithPasskey = async () => {
    if (!webAuthnSupported) {
      setError("Ce navigateur ne prend pas en charge les clés d’accès (WebAuthn).");
      return;
    }
    setBusy(true);
    setError("");
    try {
      const data = await signInWithNativePasskey();
      await verifyAccess(data.user.id);
    } catch (e) {
      if (!isPasskeyCancellation(e)) {
        setError(
          formatPasskeyError(
            e,
            "Connexion par clé d’accès impossible. Vérifiez que votre appareil prend en charge les passkeys.",
          ),
        );
      }
    } finally {
      setBusy(false);
    }
  };

  const loadPasskeys = async () => {
    try {
      const list = await listNativePasskeys();
      setPasskeys(list);
    } catch {
      setPasskeyMessage("Impossible de charger les clés d’accès.");
    }
  };

  const registerPasskey = async () => {
    if (!webAuthnSupported) {
      setPasskeyMessage("Ce navigateur ne prend pas en charge les clés d’accès (WebAuthn).");
      return;
    }
    setPasskeyBusy(true);
    setPasskeyMessage("");
    try {
      const result = await registerNativePasskey();
      setPasskeyMessage(
        result.renameWarning ??
          "Clé d’accès enregistrée sur cet appareil ou dans votre gestionnaire de mots de passe.",
      );
      await loadPasskeys();
    } catch (e) {
      if (!isPasskeyCancellation(e)) {
        setPasskeyMessage(formatPasskeyError(e, "Impossible d’enregistrer la clé d’accès."));
      }
    } finally {
      setPasskeyBusy(false);
    }
  };

  const deletePasskey = async (passkeyId: string) => {
    setPasskeyBusy(true);
    setPasskeyMessage("");
    try {
      await deleteNativePasskey(passkeyId);
      setPasskeyMessage("Clé d’accès supprimée.");
      await loadPasskeys();
    } catch (e) {
      setPasskeyMessage(formatPasskeyError(e, "Impossible de supprimer cette clé d’accès."));
    } finally {
      setPasskeyBusy(false);
    }
  };

  const login = async (event: FormEvent) => {
    event.preventDefault();
    if (method === "passkey") {
      await signInWithPasskey();
      return;
    }
    setBusy(true); setError("");
    try {
      const { data, error: loginError } = await withAuthTimeout(
        supabase.auth.signInWithPassword({ email: email.trim(), password }).then((result) => result),
      );
      if (loginError || !data.user) {
        setError("Connexion impossible. Vérifiez votre adresse e-mail et votre mot de passe.");
        return;
      }
      await verifyAccess(data.user.id);
    } catch {
      setError("La connexion prend trop de temps. Vérifiez votre réseau puis réessayez.");
    } finally {
      setBusy(false);
    }
  };

  const requestPasswordReset = async () => {
    const normalizedEmail = email.trim().toLowerCase();
    if (!normalizedEmail) {
      setError("Saisissez votre adresse e-mail avant de demander un nouveau mot de passe.");
      return;
    }
    setResetBusy(true);
    setError("");
    setResetRequested(false);
    try {
      const { error: resetError } = await supabase.auth.resetPasswordForEmail(normalizedEmail, {
        redirectTo: `${window.location.origin}/reset-password`,
      });
      if (resetError) throw resetError;
      setResetRequested(true);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Impossible d’envoyer l’e-mail de réinitialisation.");
    } finally {
      setResetBusy(false);
    }
  };

  const logout = async () => {
    await supabase.auth.signOut();
    setState("signed-out");
    setPassword("");
  };

  if (state === "checking") return <main className="flex min-h-screen items-center justify-center bg-background text-foreground"><Loader2 className="mr-3 h-5 w-5 animate-spin" />Vérification de votre accès…</main>;

  if (state === "allowed") return <div className="min-h-screen bg-background text-foreground">
    <div className="mx-auto flex max-w-5xl items-center justify-between border-b border-border px-4 py-4">
      <div className="flex items-center gap-3"><div className="flex h-10 w-10 items-center justify-center rounded-xl bg-primary/10"><Bot className="h-5 w-5 text-primary" /></div><div><p className="font-semibold">FO COM UES ILIAD</p><p className="text-xs text-muted-foreground">Espace IA sécurisé</p></div></div>
      <button onClick={logout} className="inline-flex items-center gap-2 rounded-lg border border-border px-3 py-2 text-sm hover:bg-muted"><LogOut className="h-4 w-4" />Déconnexion</button>
    </div>
    {webAuthnSupported && (
    <div className="mx-auto max-w-5xl px-4 py-5">
      <section className="mb-6 rounded-xl border border-border bg-card p-4">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div><h2 className="flex items-center gap-2 font-semibold"><KeyRound className="h-5 w-5 text-primary" />Clés d’accès</h2><p className="mt-1 text-sm text-muted-foreground">Connectez-vous plus rapidement avec Windows Hello, Touch ID, votre téléphone ou une clé de sécurité.</p></div>
          <button type="button" onClick={() => void registerPasskey()} disabled={passkeyBusy} className="inline-flex items-center gap-2 rounded-lg bg-primary px-3 py-2 text-sm font-medium text-primary-foreground disabled:opacity-60">{passkeyBusy ? <Loader2 className="h-4 w-4 animate-spin" /> : <Fingerprint className="h-4 w-4" />}Ajouter une clé d’accès</button>
        </div>
        {passkeyMessage && <p role="status" className="mt-3 rounded-lg bg-muted p-3 text-sm">{passkeyMessage}</p>}
        {passkeys.length > 0 && <ul className="mt-3 divide-y divide-border">{passkeys.map((passkey) => <li key={passkey.id} className="flex items-center justify-between gap-3 py-3"><div><p className="text-sm font-medium">{passkey.friendly_name || "Clé d’accès"}</p><p className="text-xs text-muted-foreground">Ajoutée le {new Date(passkey.created_at).toLocaleDateString("fr-FR")}</p></div><button type="button" aria-label="Supprimer cette clé d’accès" title="Supprimer cette clé d’accès" disabled={passkeyBusy} onClick={() => void deletePasskey(passkey.id)} className="rounded-lg p-2 text-destructive hover:bg-destructive/10 disabled:opacity-50"><Trash2 className="h-4 w-4" /></button></li>)}</ul>}
      </section>
    </div>
    )}
    <AssistantIAPage />
  </div>;

  return <main className="flex min-h-screen items-center justify-center bg-muted/40 p-4 text-foreground">
    <section className="w-full max-w-md rounded-2xl border border-border bg-card p-6 shadow-sm sm:p-8">
      <div className="mb-6 flex flex-col items-center text-center"><div className="mb-3 flex h-14 w-14 items-center justify-center rounded-2xl bg-primary/10"><Bot className="h-7 w-7 text-primary" /></div><h1 className="text-2xl font-bold">Espace IA</h1><p className="mt-2 text-sm text-muted-foreground">Connectez-vous avec le compte qui vous a été attribué.</p></div>
      <form onSubmit={login} className="space-y-4">
        <div className="grid grid-cols-2 gap-1 rounded-lg bg-muted p-1 text-sm font-medium">
          <button type="button" onClick={() => setMethod("password")} aria-pressed={method === "password"} className={`flex items-center justify-center gap-2 rounded-md px-3 py-2 transition-colors ${method === "password" ? "bg-background text-foreground shadow-sm" : "text-muted-foreground hover:text-foreground"}`}><KeyRound className="h-4 w-4" />Mot de passe</button>
          <button type="button" disabled={!webAuthnSupported} title={webAuthnSupported ? "Se connecter avec une clé d’accès" : "Clés d’accès non prises en charge par ce navigateur"} onClick={() => setMethod("passkey")} aria-pressed={method === "passkey"} className={`flex items-center justify-center gap-2 rounded-md px-3 py-2 transition-colors disabled:opacity-50 ${method === "passkey" ? "bg-background text-foreground shadow-sm" : "text-muted-foreground hover:text-foreground"}`}><Fingerprint className="h-4 w-4" />Clé d’accès</button>
        </div>
        <label className="block space-y-1.5 text-sm font-medium">Adresse e-mail<input type="email" autoComplete="username" required value={email} onChange={(e) => setEmail(e.target.value)} className="w-full rounded-lg border border-input bg-background px-3 py-2.5 font-normal" placeholder="vous@exemple.fr" /></label>
        {method === "password" && (<label className="block space-y-1.5 text-sm font-medium">Mot de passe<input type="password" autoComplete="current-password" required value={password} onChange={(e) => setPassword(e.target.value)} className="w-full rounded-lg border border-input bg-background px-3 py-2.5 font-normal" /></label>)}
        {error && <p role="alert" className="rounded-lg bg-destructive/10 p-3 text-sm text-destructive">{error}</p>}
        <button type="submit" disabled={busy} className="flex w-full items-center justify-center gap-2 rounded-lg bg-primary px-4 py-2.5 font-medium text-primary-foreground disabled:opacity-60">{busy ? <Loader2 className="h-4 w-4 animate-spin" /> : method === "password" ? <LogIn className="h-4 w-4" /> : <Fingerprint className="h-4 w-4" />}{method === "password" ? "Se connecter" : "Se connecter avec une clé d’accès"}</button>
        {method === "password" && (<button type="button" onClick={() => void requestPasswordReset()} disabled={resetBusy} className="flex w-full items-center justify-center gap-2 rounded-lg px-4 py-2 text-sm text-primary underline-offset-4 hover:underline disabled:opacity-60">{resetBusy ? <Loader2 className="h-4 w-4 animate-spin" /> : <Mail className="h-4 w-4" />}Mot de passe oublié ?</button>)}
        {resetRequested && <p role="status" className="rounded-lg bg-primary/10 p-3 text-sm">Si un compte correspond à cette adresse, un e-mail de réinitialisation a été envoyé. Vérifiez aussi vos courriers indésirables.</p>}
      </form>
      <p className="mt-5 flex items-start gap-2 text-xs text-muted-foreground"><ShieldCheck className="mt-0.5 h-4 w-4 shrink-0" />Cet espace est réservé aux comptes auxquels le rôle « Utilisateur IA » a été attribué.</p>
    </section>
  </main>;
}
