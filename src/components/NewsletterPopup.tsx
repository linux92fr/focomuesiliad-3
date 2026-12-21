import { useState, useEffect } from "react";
import { supabase } from "@/integrations/supabase/client";
import { Dialog, DialogContent } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Mail, CheckCircle, Loader2 } from "lucide-react";
import logoFocom from "@/assets/logo-focom.png";

const STORAGE_KEY = "newsletter_popup_dismissed";
const POPUP_DELAY = 3000;

export const NewsletterPopup = () => {
  const [open, setOpen] = useState(false);
  const [email, setEmail] = useState("");
  const [loading, setLoading] = useState(false);
  const [success, setSuccess] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    if (localStorage.getItem(STORAGE_KEY)) return;
    const timer = setTimeout(() => setOpen(true), POPUP_DELAY);
    return () => clearTimeout(timer);
  }, []);

  const handleDismiss = () => {
    setOpen(false);
    localStorage.setItem(STORAGE_KEY, "true");
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const normalizedEmail = email.trim().toLowerCase();
    if (!normalizedEmail || normalizedEmail.length > 254 ||
        !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(normalizedEmail)) {
      setError("Veuillez saisir une adresse e-mail valide.");
      return;
    }
    setLoading(true);
    setError("");
    try {
      const unsubscribeToken = crypto.randomUUID();
      const { error: insertError } = await supabase.from("newsletter_subscribers").insert({
        email: normalizedEmail, is_active: true, unsubscribe_token: unsubscribeToken,
        subscribed_at: new Date().toISOString(),
      });
      if (insertError?.code === "23505") {
        const { error: requestError } = await supabase.functions.invoke("request-newsletter-resubscription", {
          body: { email: normalizedEmail },
        });
        if (requestError) console.error("Newsletter resubscription request failed:", requestError);
        setSuccess(true);
        setEmail("");
        return;
      }
      if (insertError) throw insertError;
      const { error: welcomeError } = await supabase.functions.invoke("send-welcome-email", {
        body: { email: normalizedEmail, unsubscribeToken },
      });
      if (welcomeError) console.error("Newsletter welcome email failed:", welcomeError);
      setSuccess(true);
      localStorage.setItem(STORAGE_KEY, "true");
      setTimeout(() => setOpen(false), 3000);
    } catch (err) {
      console.error("Newsletter popup subscription failed:", err);
      setError("Une erreur est survenue. Veuillez réessayer.");
    } finally {
      setLoading(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={(o) => { if (!o) handleDismiss(); }}>
      <DialogContent className="p-0 border-0 overflow-hidden max-w-md"
        style={{ background: "linear-gradient(160deg, #ffffff 0%, #fff5f5 60%, #fff0f0 100%)", boxShadow: "0 20px 60px rgba(0,0,0,0.18), 0 0 0 1px rgba(220,38,38,0.15)" }}
        onInteractOutside={(e) => e.preventDefault()}>
        <div className="h-1.5 w-full bg-gradient-to-r from-red-700 via-red-500 to-red-700" />
        <div className="px-8 py-7">
          {!success ? <>
            <div className="mb-6 flex flex-col items-center">
              <img src={logoFocom} alt="Logo FOCOM UES Iliad" className="mb-4 h-14 w-auto object-contain" />
              <h2 className="mb-2 text-center text-xl font-bold leading-tight text-gray-900">Restez informé·e de vos droits</h2>
              <p className="text-center text-sm leading-relaxed text-gray-500">Recevez les actualités syndicales, les informations sur le droit du travail et toutes les actions de votre section FOCOM.</p>
            </div>
            <form onSubmit={handleSubmit} className="space-y-3">
              <div className="relative">
                <Mail className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-gray-400" />
                <Input type="email" maxLength={254} placeholder="votre@email.fr" value={email} onChange={(e) => setEmail(e.target.value)} required
                  className="border-gray-200 pl-10 text-gray-900 placeholder:text-gray-400 focus:border-red-400 focus-visible:ring-red-200" />
              </div>
              {error && <p className="text-center text-xs text-red-500">{error}</p>}
              <Button type="submit" disabled={loading} className="w-full font-semibold tracking-wide text-white"
                style={{ background: "linear-gradient(135deg, #dc2626, #b91c1c)", border: "none", boxShadow: "0 4px 14px rgba(220,38,38,0.35)" }}>
                {loading ? <Loader2 className="h-4 w-4 animate-spin" /> : "Je m'inscris à la newsletter"}
              </Button>
              <button type="button" onClick={handleDismiss} className="w-full py-1 text-xs text-gray-400 transition-colors hover:text-gray-600">Non merci, je ne souhaite pas m'inscrire</button>
            </form>
            <p className="mt-4 text-center text-[10px] leading-relaxed text-gray-300">Vos données sont traitées par FOCOM uniquement pour l'envoi de la newsletter. Désabonnement possible à tout moment.</p>
          </> : <div className="flex flex-col items-center py-6 text-center">
            <img src={logoFocom} alt="Logo FOCOM" className="mb-4 h-12 w-auto object-contain" />
            <div className="mb-4 flex h-14 w-14 items-center justify-center rounded-full" style={{ background: "rgba(220,38,38,0.08)", border: "1.5px solid rgba(220,38,38,0.25)" }}>
              <CheckCircle className="h-8 w-8 text-red-500" />
            </div>
            <h3 className="mb-2 text-xl font-bold text-gray-900">Demande prise en compte</h3>
            <p className="text-sm leading-relaxed text-gray-500">Si cette adresse peut être inscrite ou réinscrite, vous recevrez les instructions par e-mail.</p>
          </div>}
        </div>
      </DialogContent>
    </Dialog>
  );
};
