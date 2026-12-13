import { useState } from "react";
import type { ReactNode } from "react";
import { callXlsxForm, storeGuest, type FormGuest } from "@/hooks/useXlsxForm";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { KeyRound, Loader2, Lock } from "lucide-react";
import { toast } from "sonner";

type Props = {
  onConnected: (guest: FormGuest) => void;
  memberHint?: ReactNode;
};

// Écran d'identification des formulaires Excel : rappel membre + code nominatif.
export default function XlsxFormGuestConnect({ onConnected, memberHint }: Props) {
  const [code, setCode] = useState("");
  const [name, setName] = useState("");
  const [loading, setLoading] = useState(false);

  const handleSubmit = async (event: React.FormEvent) => {
    event.preventDefault();
    const cleanCode = code.trim().toUpperCase();
    const cleanName = name.trim();
    if (!cleanCode || !cleanName) {
      toast.error("Code d'accès et nom requis.");
      return;
    }
    setLoading(true);
    try {
      const identity = await callXlsxForm<{ ok: true; kind: string; name: string }>(
        "identity",
        null,
        { code: cleanCode, name: cleanName },
      );
      const guest: FormGuest = { code: cleanCode, name: identity.name };
      storeGuest(guest);
      onConnected(guest);
      toast.success("Bienvenue " + identity.name);
    } catch (error) {
      storeGuest(null);
      toast.error(error instanceof Error ? error.message : "Connexion impossible.");
    } finally {
      setLoading(false);
    }
  };

  return (
    <section className="space-y-6">
      <div className="rounded-3xl border border-slate-200/80 bg-white p-7 text-center shadow-sm sm:p-10">
        <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-2xl bg-slate-100 text-slate-500">
          <Lock className="h-7 w-7" />
        </div>
        <h2 className="mt-5 text-xl font-extrabold text-slate-900">Connexion requise</h2>
        <p className="mx-auto mt-2 max-w-md text-sm leading-relaxed text-slate-600">
          {memberHint ??
            "Connectez-vous à votre espace membre pour utiliser ce formulaire de saisie."}
        </p>
      </div>
      <div className="rounded-3xl border border-slate-200/80 bg-white p-7 text-center shadow-sm sm:p-10">
        <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-2xl bg-teal-50 text-teal-600">
          <KeyRound className="h-7 w-7" />
        </div>
        <h2 className="mt-5 text-xl font-extrabold text-slate-900">Accès avec un code nominatif</h2>
        <p className="mx-auto mt-2 max-w-md text-sm leading-relaxed text-slate-600">
          Vous avez reçu un code d'accès individuel ? Saisissez-le avec votre nom complet : vos
          saisies sont enregistrées automatiquement et tracées sous votre nom.
        </p>
        <form className="mx-auto mt-6 grid max-w-md gap-3" onSubmit={handleSubmit}>
          <Input
            value={code}
            onChange={(event) => setCode(event.target.value.toUpperCase())}
            placeholder="Code d'accès (ex. A7K2M9QP)"
            autoCapitalize="characters"
            autoCorrect="off"
            spellCheck={false}
          />
          <Input
            value={name}
            onChange={(event) => setName(event.target.value)}
            placeholder="Votre nom complet"
          />
          <Button
            type="submit"
            disabled={loading}
            className="gap-2 bg-teal-600 text-white hover:bg-teal-700"
          >
            {loading && <Loader2 className="h-4 w-4 animate-spin" />}
            Accéder au formulaire
          </Button>
        </form>
      </div>
    </section>
  );
}
