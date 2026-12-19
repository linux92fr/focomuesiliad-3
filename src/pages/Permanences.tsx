import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import IndiceAvent from "@/components/IndiceAvent";
import { PageBreadcrumb } from "@/components/PageBreadcrumb";
import { PortalPageHero } from "@/components/PortalPageHero";
import { CalendarDays, Clock, MapPin, ShieldCheck, CheckCircle2, PhoneCall, Video } from "lucide-react";
import { isSupabaseConfigured, supabase } from "@/integrations/supabase/client";
import { FOCOM_PHONE_DISPLAY, FOCOM_PHONE_HREF } from "@/lib/contact";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";

type Slot = {
  id: string;
  titre: string;
  type: string;
  date_permanence: string;
  heure_debut: string;
  heure_fin: string;
  delegue_nom: string | null;
  lieu: string | null;
  visio_lien: string | null;
  places_total: number;
};

const formatDate = (value: string) =>
  new Date(`${value}T12:00:00`).toLocaleDateString("fr-FR", {
    timeZone: "Europe/Paris",
    weekday: "long",
    day: "numeric",
    month: "long",
    year: "numeric",
  });

export default function Permanences() {
  const now = new Date();
  const today = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-${String(now.getDate()).padStart(2, "0")}`;

  const { data: slots = [], isLoading, isError } = useQuery({
    queryKey: ["public-permanences"],
    enabled: isSupabaseConfigured,
    queryFn: async () => {
      const { data, error } = await supabase
        .from("permanences")
        .select("id,titre,type,date_permanence,heure_debut,heure_fin,delegue_nom,lieu,visio_lien,places_total")
        .eq("published", true)
        .neq("statut", "annulee")
        .gte("date_permanence", today)
        .order("date_permanence")
        .order("heure_debut");
      if (error) throw error;
      return (data ?? []) as Slot[];
    },
  });

  const [selected, setSelected] = useState("");
  const activeSlot = slots.find((slot) => slot.id === selected) ?? slots[0];
  const [form, setForm] = useState({
    nom: "",
    prenom: "",
    email: "",
    telephone: "",
    entreprise: "",
    sujet: "",
    message: "",
  });
  const [busy, setBusy] = useState(false);
  const [sent, setSent] = useState(false);
  const [error, setError] = useState("");

  const change = (key: keyof typeof form, value: string) =>
    setForm((old) => ({ ...old, [key]: value }));

  const slotLabel = (slot: Slot) =>
    `${formatDate(slot.date_permanence)} · ${slot.heure_debut.slice(0, 5)}–${slot.heure_fin.slice(0, 5)} · ${slot.type === "collective" ? "Collective" : "Individuelle"}`;

  const submit = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!activeSlot || !isSupabaseConfigured) return;
    setBusy(true);
    setError("");
    const client = supabase as unknown as {
      from: (table: string) => {
        insert: (values: Record<string, unknown>) => Promise<{ error: unknown }>;
      };
    };
    const { error: insertError } = await client.from("permanence_demandes").insert({
      ...form,
      date_souhaitee: activeSlot.date_permanence,
      nom: form.nom.trim(),
      prenom: form.prenom.trim(),
      email: form.email.trim().toLowerCase(),
      sujet: form.sujet.trim(),
      message: form.message.trim() || null,
    });
    setBusy(false);
    if (insertError) {
      setError("Votre demande n’a pas pu être transmise. Merci de réessayer ou de nous contacter.");
      return;
    }
    setSent(true);
  };

  return (
    <div className="mx-auto w-full max-w-[1450px] space-y-6 px-4 pt-6 pb-8 sm:px-6 md:px-[clamp(22px,4vw,60px)]">
      <PageBreadcrumb steps={[{ label: "Permanences" }]} />

      <PortalPageHero
        eyebrow="FO COM UES ILIAD · Rendez-vous"
        title="Des permanences syndicales pour vous écouter et vous accompagner."
        description="Choisissez un créneau publié pour demander un rendez-vous avec un représentant FO COM. Votre demande sera étudiée et confirmée par l’équipe."
        icon={CalendarDays}
        aside={
          <div className="rounded-[13px] border border-white/15 bg-white/10 p-4 backdrop-blur-sm">
            <div className="flex items-center gap-2 text-[#80d5ce]">
              <PhoneCall className="h-4 w-4 shrink-0" />
              <p className="text-xs font-extrabold uppercase tracking-[0.1em]">Échange téléphonique</p>
            </div>
            <p className="mt-2 text-sm leading-relaxed text-white/90">
              Appelez-nous au{" "}
              <a href={FOCOM_PHONE_HREF} className="tabular-nums font-extrabold text-white underline underline-offset-4">
                {FOCOM_PHONE_DISPLAY}
              </a>
              , du lundi au vendredi, de 10 h à 16 h.
            </p>
          </div>
        }
      />

      <div className="grid gap-5 lg:grid-cols-[0.9fr_1.1fr]">
        <div className="space-y-4">
          <section className="rounded-[13px] border border-[#e9edf2] bg-white p-5 sm:p-6">
            <h2 className="text-[18px] font-extrabold tracking-[-0.02em] text-[#17243a]">
              Créneaux disponibles
            </h2>
            <p className="mt-1 text-[12px] text-[#68778a]">
              Seuls les créneaux publiés par FO COM sont proposés.
            </p>

            {!isSupabaseConfigured ? (
              <p className="mt-4 rounded-[10px] border border-[#e9edf2] bg-[#fafbfc] p-4 text-[12px] text-[#68778a]">
                Les créneaux seront affichés dès que la connexion aux données publiques sera active.
              </p>
            ) : isLoading ? (
              <div className="mt-4 space-y-2.5">
                {[0, 1].map((n) => (
                  <div key={n} className="h-24 animate-pulse rounded-[10px] bg-[#f5f7fa]" />
                ))}
              </div>
            ) : isError ? (
              <p role="alert" className="mt-4 rounded-[10px] border border-red-200 bg-[#fff1f1] p-4 text-[12px] text-[#c91f2b]">
                Impossible de charger les créneaux. Merci de réessayer ultérieurement.
              </p>
            ) : slots.length === 0 ? (
              <p className="mt-4 rounded-[10px] border border-[#e9edf2] bg-[#fafbfc] p-4 text-[12px] text-[#68778a]">
                Aucun créneau n’est actuellement publié. Vous pouvez nous contacter par téléphone pour convenir d’un rendez-vous.
              </p>
            ) : (
              <div className="mt-4 space-y-2.5">
                {slots.map((slot) => {
                  const isActive = activeSlot?.id === slot.id;
                  return (
                    <button
                      type="button"
                      key={slot.id}
                      onClick={() => setSelected(slot.id)}
                      className={`w-full rounded-[11px] border p-4 text-left transition-colors ${
                        isActive
                          ? "border-[#0d9488] bg-[#e9f8f6]/60 ring-1 ring-[#0d9488]/30"
                          : "border-[#e9edf2] bg-white hover:border-[#b9ded9] hover:bg-[#fafbfc]"
                      }`}
                    >
                      <span className="flex flex-wrap items-center justify-between gap-2">
                        <strong className="text-[13px] font-bold text-[#17243a]">{slot.titre}</strong>
                        <span className="text-[11px] font-bold text-[#0d817a]">
                          {slot.type === "collective" ? "Collective" : "Individuelle"}
                        </span>
                      </span>
                      <span className="mt-2 block text-[12px] text-[#26364b]">
                        <CalendarDays className="mr-2 inline h-3.5 w-3.5 text-[#0d9488]" />
                        {formatDate(slot.date_permanence)}
                      </span>
                      <span className="tabular-nums mt-1 block text-[12px] text-[#26364b]">
                        <Clock className="mr-2 inline h-3.5 w-3.5 text-[#dc2626]" />
                        {slot.heure_debut.slice(0, 5)}–{slot.heure_fin.slice(0, 5)}
                      </span>
                      <span className="mt-1 block text-[12px] text-[#68778a]">
                        {slot.visio_lien ? (
                          <>
                            <Video className="mr-2 inline h-3.5 w-3.5 text-[#0d9488]" />
                            Visioconférence
                          </>
                        ) : (
                          <>
                            <MapPin className="mr-2 inline h-3.5 w-3.5 text-[#0d9488]" />
                            {slot.lieu || "Lieu communiqué après confirmation"}
                          </>
                        )}
                      </span>
                      {slot.delegue_nom && (
                        <span className="mt-1 block text-[11px] text-[#8a96a5]">
                          Avec {slot.delegue_nom}
                        </span>
                      )}
                    </button>
                  );
                })}
              </div>
            )}
          </section>

          <section className="rounded-[13px] border border-[#cce9e4] bg-[#f2fbf9] p-5 text-[12px] leading-relaxed text-[#104d58]">
            <div className="flex items-center gap-2 font-bold">
              <ShieldCheck className="h-4 w-4 text-[#0d817a]" /> Confidentialité
            </div>
            <p className="mt-1.5">
              Les informations transmises sont destinées à organiser votre prise de contact et seront traitées avec discrétion par les représentants FO COM.
            </p>
          </section>
        </div>

        <section className="rounded-[13px] border border-[#e9edf2] bg-white p-5 sm:p-7">
          {!isSupabaseConfigured ? (
            <>
              <h2 className="text-[20px] font-extrabold tracking-[-0.02em] text-[#17243a]">
                Demander un rendez-vous
              </h2>
              <p className="mt-4 rounded-[10px] border border-[#e9edf2] bg-[#fafbfc] p-4 text-[13px] leading-relaxed text-[#68778a]">
                Le formulaire en ligne sera disponible dès que la connexion aux données sera active. En attendant, vous pouvez nous joindre au{" "}
                <a href={FOCOM_PHONE_HREF} className="tabular-nums font-bold text-[#0d817a] underline">
                  {FOCOM_PHONE_DISPLAY}
                </a>
                .
              </p>
            </>
          ) : isLoading ? (
            <>
              <h2 className="text-[20px] font-extrabold tracking-[-0.02em] text-[#17243a]">
                Demander un rendez-vous
              </h2>
              <p className="mt-4 rounded-[10px] bg-[#fafbfc] p-4 text-[13px] text-[#68778a]">
                Chargement des créneaux disponibles…
              </p>
            </>
          ) : isError ? (
            <>
              <h2 className="text-[20px] font-extrabold tracking-[-0.02em] text-[#17243a]">
                Demander un rendez-vous
              </h2>
              <p role="alert" className="mt-4 rounded-[10px] border border-red-200 bg-[#fff1f1] p-4 text-[13px] text-[#c91f2b]">
                Les créneaux ne peuvent pas être chargés pour le moment. Vous pouvez nous joindre au{" "}
                <a href={FOCOM_PHONE_HREF} className="tabular-nums font-bold underline">
                  {FOCOM_PHONE_DISPLAY}
                </a>
                .
              </p>
            </>
          ) : slots.length === 0 ? (
            <>
              <h2 className="text-[20px] font-extrabold tracking-[-0.02em] text-[#17243a]">
                Demander un rendez-vous
              </h2>
              <p className="mt-4 rounded-[10px] bg-[#fafbfc] p-4 text-[13px] text-[#68778a]">
                Le formulaire sera disponible dès qu’un nouveau créneau sera publié. Vous pouvez nous joindre au{" "}
                <a href={FOCOM_PHONE_HREF} className="tabular-nums font-bold text-[#0d817a] underline">
                  {FOCOM_PHONE_DISPLAY}
                </a>
                .
              </p>
            </>
          ) : sent ? (
            <div className="py-10 text-center">
              <CheckCircle2 className="mx-auto h-12 w-12 text-[#0d9488]" />
              <h2 className="mt-4 text-[22px] font-extrabold text-[#17243a]">Demande transmise</h2>
              <p className="mx-auto mt-2 max-w-md text-[13px] text-[#68778a]">
                Votre demande a bien été enregistrée. Un représentant FO COM reviendra vers vous pour confirmer le rendez-vous.
              </p>
              <Button
                className="mt-6 bg-[#0d817a] text-white hover:bg-[#0f766e]"
                onClick={() => {
                  setSent(false);
                  setForm({ nom: "", prenom: "", email: "", telephone: "", entreprise: "", sujet: "", message: "" });
                }}
              >
                Envoyer une autre demande
              </Button>
            </div>
          ) : (
            <>
              <h2 className="text-[20px] font-extrabold tracking-[-0.02em] text-[#17243a]">
                Demander un rendez-vous
              </h2>
              <p className="mt-1 text-[12px] text-[#68778a]">
                La demande ne vaut pas confirmation du rendez-vous.
              </p>
              <form onSubmit={submit} className="mt-6 space-y-4">
                <div className="grid gap-4 sm:grid-cols-2">
                  <div>
                    <Label htmlFor="perm-nom">Nom *</Label>
                    <Input id="perm-nom" required maxLength={100} value={form.nom} onChange={(e) => change("nom", e.target.value)} className="mt-1 border-[#e5e9ee]" />
                  </div>
                  <div>
                    <Label htmlFor="perm-prenom">Prénom *</Label>
                    <Input id="perm-prenom" required maxLength={100} value={form.prenom} onChange={(e) => change("prenom", e.target.value)} className="mt-1 border-[#e5e9ee]" />
                  </div>
                </div>
                <div>
                  <Label htmlFor="perm-email">Adresse e-mail *</Label>
                  <Input id="perm-email" required type="email" maxLength={254} value={form.email} onChange={(e) => change("email", e.target.value)} className="mt-1 border-[#e5e9ee]" />
                </div>
                <div className="grid gap-4 sm:grid-cols-2">
                  <div>
                    <Label htmlFor="perm-tel">Téléphone</Label>
                    <Input id="perm-tel" type="tel" maxLength={30} value={form.telephone} onChange={(e) => change("telephone", e.target.value)} className="mt-1 border-[#e5e9ee]" />
                  </div>
                  <div>
                    <Label htmlFor="perm-ent">Entreprise / service</Label>
                    <Input id="perm-ent" maxLength={150} value={form.entreprise} onChange={(e) => change("entreprise", e.target.value)} className="mt-1 border-[#e5e9ee]" />
                  </div>
                </div>
                {activeSlot && (
                  <div>
                    <Label>Créneau choisi</Label>
                    <p className="mt-1 rounded-[9px] border border-[#e9edf2] bg-[#fafbfc] p-3 text-[12px] font-medium text-[#17243a]">
                      {slotLabel(activeSlot)}
                    </p>
                  </div>
                )}
                <div>
                  <Label htmlFor="perm-sujet">Objet de votre demande *</Label>
                  <Input id="perm-sujet" required minLength={2} maxLength={200} value={form.sujet} onChange={(e) => change("sujet", e.target.value)} placeholder="Ex. : conditions de travail, rémunération, droits…" className="mt-1 border-[#e5e9ee]" />
                </div>
                <div>
                  <Label htmlFor="perm-msg">Message complémentaire (facultatif)</Label>
                  <Textarea id="perm-msg" maxLength={2000} rows={4} value={form.message} onChange={(e) => change("message", e.target.value)} placeholder="Vous pouvez préciser brièvement votre demande." className="mt-1 border-[#e5e9ee]" />
                </div>
                {error && (
                  <p role="alert" className="rounded-[9px] border border-red-200 bg-[#fff1f1] p-3 text-[12px] text-[#c91f2b]">
                    {error}
                  </p>
                )}
                <Button
                  type="submit"
                  className="w-full bg-[#dc2626] text-white hover:bg-[#b91c1c]"
                  disabled={busy || !activeSlot || isLoading || isError}
                >
                  {busy ? "Envoi en cours…" : "Transmettre ma demande"}
                </Button>
                <p className="text-[11px] text-[#8a96a5]">
                  Ces informations sont utilisées uniquement pour organiser votre prise de contact avec FO COM UES ILIAD.
                </p>
              </form>
            </>
          )}
        </section>
      </div>

      <section className="rounded-[13px] border border-amber-300/70 bg-amber-50/40 p-6">
        <h2 className="text-lg font-extrabold text-amber-900">🕯️ Les indices du calendrier de l'Avent</h2>
        <p className="mt-1 text-sm text-muted-foreground">
          Chaque jour de décembre, l'indice du quiz se cache ici. Ouvrez la case du jour sur le calendrier de l'Avent, puis revenez le dévoiler.
        </p>
        <div className="mt-4 grid gap-3 md:grid-cols-2">
          <IndiceAvent day={17}>
            L'employeur doit agir immédiatement pour le faire cesser, sans aucune mesure défavorable pour la victime ni pour les témoins.
          </IndiceAvent>
        </div>
      </section>
    </div>
  );
}
