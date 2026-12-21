import { useEffect, useRef, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { supabase } from "@/integrations/supabase/client";
import { CheckCircle, XCircle, Loader2 } from "lucide-react";

export default function NewsletterResubscription() {
  const [params] = useSearchParams();
  const attemptedTokens = useRef(new Set<string>());
  const [status, setStatus] = useState<"loading" | "success" | "error">("loading");
  const [message, setMessage] = useState("Vérification de votre lien en cours…");

  useEffect(() => {
    let cancelled = false;
    const confirm = async () => {
      const token = params.get("token");
      if (!token) {
        if (!cancelled) { setStatus("error"); setMessage("Le lien de confirmation est incomplet."); }
        return;
      }
      // A confirmation token is a credential: remove it from the address bar immediately.
      window.history.replaceState(window.history.state, "", `${window.location.pathname}${window.location.hash}`);
      // Prevent duplicate RPC calls if the effect is replayed by React or remounted quickly.
      if (attemptedTokens.current.has(token)) return;
      attemptedTokens.current.add(token);
      const { data, error } = await supabase.functions.invoke("confirm-newsletter-resubscription", { body: { token } });
      if (cancelled) return;
      if (error || data?.success !== true) {
        setStatus("error");
        setMessage(data?.message ?? "Ce lien est invalide, expiré ou déjà utilisé.");
        return;
      }
      setStatus("success");
      setMessage(data.message ?? "Votre réinscription est confirmée.");
    };
    void confirm().catch(() => {
      if (!cancelled) { setStatus("error"); setMessage("Une erreur est survenue. Veuillez réessayer."); }
    });
    return () => { cancelled = true; };
  }, [params]);

  return (
    <main className="flex min-h-[65vh] items-center justify-center px-4 py-16">
      <section className="w-full max-w-md rounded-2xl border border-slate-100 bg-white p-8 text-center shadow-xl">
        {status === "loading" && <Loader2 className="mx-auto mb-4 h-14 w-14 animate-spin text-primary" />}
        {status === "success" && <CheckCircle className="mx-auto mb-4 h-14 w-14 text-green-500" />}
        {status === "error" && <XCircle className="mx-auto mb-4 h-14 w-14 text-red-500" />}
        <h1 className="mb-3 text-2xl font-bold text-slate-900">{status === "loading" ? "Confirmation en cours" : status === "success" ? "Réinscription confirmée" : "Confirmation impossible"}</h1>
        <p className="mb-7 text-slate-600">{message}</p>
        <Link to="/newsletter" className="inline-flex rounded-lg bg-primary px-6 py-3 font-semibold text-white hover:bg-primary/90">Retour à la newsletter</Link>
      </section>
    </main>
  );
}
