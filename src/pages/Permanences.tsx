import { useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import IndiceAvent from "@/components/IndiceAvent";
import { CalendarDays, Clock, MapPin, ShieldCheck, CheckCircle2, PhoneCall, Video } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";

type Slot = { id: string; titre: string; type: string; date_permanence: string; heure_debut: string; heure_fin: string; delegue_nom: string | null; lieu: string | null; visio_lien: string | null; places_total: number };
const formatDate = (value: string) => new Date(value + "T12:00:00").toLocaleDateString("fr-FR", { weekday: "long", day: "numeric", month: "long", year: "numeric" });

export default function Permanences() {
  const now = new Date();
  const today = `${now.getFullYear()}-${String(now.getMonth()+1).padStart(2,"0")}-${String(now.getDate()).padStart(2,"0")}`;
  const { data: slots = [], isLoading, isError } = useQuery({
    queryKey: ["public-permanences"],
    queryFn: async () => {
      const { data, error } = await supabase.from("permanences")
        .select("id,titre,type,date_permanence,heure_debut,heure_fin,delegue_nom,lieu,visio_lien,places_total")
        .eq("published", true).neq("statut", "annulee").gte("date_permanence", today)
        .order("date_permanence").order("heure_debut");
      if (error) throw error;
      return data as Slot[];
    },
  });
  const [selected, setSelected] = useState("");
  const activeSlot = slots.find(slot => slot.id === selected) ?? slots[0];
  const [form, setForm] = useState({ nom: "", prenom: "", email: "", telephone: "", entreprise: "", sujet: "", message: "" });
  const [busy, setBusy] = useState(false);
  const [sent, setSent] = useState(false);
  const [error, setError] = useState("");
  const change = (key: keyof typeof form, value: string) => setForm(old => ({ ...old, [key]: value }));
  const slotLabel = (slot: Slot) => `${formatDate(slot.date_permanence)} · ${slot.heure_debut.slice(0,5)}–${slot.heure_fin.slice(0,5)} · ${slot.type === "collective" ? "Collective" : "Individuelle"}`;
  const submit = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!activeSlot) return;
    setBusy(true); setError("");
    const { error: insertError } = await (supabase as any).from("permanence_demandes").insert({
      ...form, date_souhaitee: activeSlot.date_permanence, nom: form.nom.trim(),
      prenom: form.prenom.trim(), email: form.email.trim().toLowerCase(),
      sujet: form.sujet.trim(), message: form.message.trim() || null,
    });
    setBusy(false);
    if (insertError) { setError("Votre demande n’a pas pu être transmise. Merci de réessayer ou de nous contacter."); return; }
    setSent(true);
  };
  return <div className="mx-auto max-w-5xl space-y-8 p-4 lg:p-8">
    <section className="overflow-hidden rounded-3xl bg-slate-950 p-7 text-white shadow-xl md:p-10">
      <div className="flex items-center gap-2 text-sm font-bold uppercase tracking-widest text-teal-300"><CalendarDays className="h-5 w-5"/> FO COM UES ILIAD</div>
      <h1 className="mt-4 max-w-3xl text-3xl font-black leading-tight md:text-5xl">Des permanences syndicales pour vous écouter et vous accompagner.</h1>
      <p className="mt-4 max-w-2xl text-slate-300">Choisissez un créneau publié pour demander un rendez-vous avec un représentant FO COM. Votre demande sera étudiée et confirmée par l’équipe.</p>
      <div className="mt-6 flex max-w-2xl gap-3 rounded-2xl border border-teal-400/30 bg-white/10 p-4"><PhoneCall className="mt-0.5 h-6 w-6 shrink-0 text-teal-300"/><div><p className="font-extrabold text-teal-200">Besoin d’un échange téléphonique ?</p><p className="mt-1 text-sm text-slate-200">Appelez-nous au <a href="tel:+33184166754" className="font-extrabold text-white underline underline-offset-4">01 84 16 67 54</a>, du lundi au vendredi, de 10 h à 16 h.</p></div></div>
    </section>
    <div className="grid gap-6 lg:grid-cols-[0.9fr_1.1fr]">
      <div className="space-y-5">
        <section className="rounded-2xl border bg-card p-6"><h2 className="text-xl font-extrabold">Créneaux disponibles</h2><p className="mt-1 text-sm text-muted-foreground">Seuls les créneaux publiés par FO COM sont proposés.</p>
          {isLoading ? <p className="py-6 text-sm text-muted-foreground">Chargement des créneaux…</p> : isError ? <p role="alert" className="py-6 text-sm text-destructive">Impossible de charger les créneaux. Merci de réessayer ultérieurement.</p> : slots.length === 0 ? <p className="py-6 text-sm text-muted-foreground">Aucun créneau n’est actuellement publié. Vous pouvez nous contacter par téléphone pour convenir d’un rendez-vous.</p> :
            <div className="mt-4 space-y-3">{slots.map(slot=><button type="button" key={slot.id} onClick={()=>setSelected(slot.id)} className={`w-full rounded-xl border p-4 text-left transition ${(activeSlot?.id===slot.id)?"border-primary bg-primary/5 ring-1 ring-primary":"hover:bg-muted/50"}`}>
              <span className="flex flex-wrap items-center justify-between gap-2"><strong>{slot.titre}</strong><span className="rounded-full bg-muted px-2 py-1 text-xs">{slot.type==="collective"?"Collective":"Individuelle"}</span></span>
              <span className="mt-2 block text-sm"><CalendarDays className="mr-2 inline h-4 w-4"/>{formatDate(slot.date_permanence)}</span>
              <span className="mt-1 block text-sm"><Clock className="mr-2 inline h-4 w-4"/>{slot.heure_debut.slice(0,5)}–{slot.heure_fin.slice(0,5)}</span>
              <span className="mt-1 block text-sm text-muted-foreground">{slot.visio_lien?<><Video className="mr-2 inline h-4 w-4"/>Visioconférence</>:<><MapPin className="mr-2 inline h-4 w-4"/>{slot.lieu||"Lieu communiqué après confirmation"}</>}</span>
              {slot.delegue_nom&&<span className="mt-1 block text-xs text-muted-foreground">Avec {slot.delegue_nom}</span>}
            </button>)}</div>}
        </section>
        <section className="rounded-2xl border border-teal-200 bg-teal-50 p-5 text-sm text-teal-950"><div className="flex items-center gap-2 font-bold"><ShieldCheck className="h-5 w-5"/> Confidentialité</div><p className="mt-2">Les informations transmises sont destinées à organiser votre prise de contact et seront traitées avec discrétion par les représentants FO COM.</p></section>
      </div>
      <section className="rounded-2xl border bg-card p-6 md:p-7">
        {isLoading ? <><h2 className="text-2xl font-extrabold">Demander un rendez-vous</h2><p className="mt-5 rounded-lg bg-muted p-4 text-sm text-muted-foreground">Chargement des créneaux disponibles…</p></> :
        isError ? <><h2 className="text-2xl font-extrabold">Demander un rendez-vous</h2><p role="alert" className="mt-5 rounded-lg bg-muted p-4 text-sm text-muted-foreground">Les créneaux ne peuvent pas être chargés pour le moment. Le formulaire est temporairement indisponible. Vous pouvez nous joindre au <a href="tel:+33184166754" className="font-semibold underline">01 84 16 67 54</a>.</p></> :
        slots.length === 0 ? <><h2 className="text-2xl font-extrabold">Demander un rendez-vous</h2><p className="mt-5 rounded-lg bg-muted p-4 text-sm text-muted-foreground">Le formulaire sera disponible dès qu’un nouveau créneau sera publié. Vous pouvez nous joindre au <a href="tel:+33184166754" className="font-semibold underline">01 84 16 67 54</a>.</p></> :
        sent ? <div className="py-10 text-center"><CheckCircle2 className="mx-auto h-12 w-12 text-teal-600"/><h2 className="mt-4 text-2xl font-extrabold">Demande transmise</h2><p className="mt-2 text-muted-foreground">Votre demande a bien été enregistrée. Un représentant FO COM reviendra vers vous pour confirmer le rendez-vous.</p><Button className="mt-6" onClick={()=>{setSent(false);setForm({nom:"",prenom:"",email:"",telephone:"",entreprise:"",sujet:"",message:""});}}>Envoyer une autre demande</Button></div> :
        <><h2 className="text-2xl font-extrabold">Demander un rendez-vous</h2><p className="mt-1 text-sm text-muted-foreground">La demande ne vaut pas confirmation du rendez-vous.</p>
          <form onSubmit={submit} className="mt-6 space-y-4">
            <div className="grid gap-4 sm:grid-cols-2"><div><Label>Nom *</Label><Input required maxLength={100} value={form.nom} onChange={e=>change("nom",e.target.value)}/></div><div><Label>Prénom *</Label><Input required maxLength={100} value={form.prenom} onChange={e=>change("prenom",e.target.value)}/></div></div>
            <div><Label>Adresse e-mail *</Label><Input required type="email" maxLength={254} value={form.email} onChange={e=>change("email",e.target.value)}/></div>
            <div className="grid gap-4 sm:grid-cols-2"><div><Label>Téléphone</Label><Input type="tel" maxLength={30} value={form.telephone} onChange={e=>change("telephone",e.target.value)}/></div><div><Label>Entreprise / service</Label><Input maxLength={150} value={form.entreprise} onChange={e=>change("entreprise",e.target.value)}/></div></div>
            {activeSlot&&<div><Label>Créneau choisi</Label><p className="mt-1 rounded-md bg-muted p-3 text-sm">{slotLabel(activeSlot)}</p></div>}
            <div><Label>Objet de votre demande *</Label><Input required minLength={2} maxLength={200} value={form.sujet} onChange={e=>change("sujet",e.target.value)} placeholder="Ex. : conditions de travail, rémunération, droits…"/></div>
            <div><Label>Message complémentaire (facultatif)</Label><Textarea maxLength={2000} rows={4} value={form.message} onChange={e=>change("message",e.target.value)} placeholder="Vous pouvez préciser brièvement votre demande."/></div>
            {error&&<p role="alert" className="rounded-lg bg-red-50 p-3 text-sm text-red-700">{error}</p>}
            <Button type="submit" className="w-full" disabled={busy||!activeSlot||isLoading||isError}>{busy?"Envoi en cours…":"Transmettre ma demande"}</Button>
            <p className="text-xs text-muted-foreground">Ces informations sont utilisées uniquement pour organiser votre prise de contact avec FO COM UES ILIAD.</p>
          </form></>}
      </section>
    </div>
    <section className="rounded-2xl border border-amber-300/70 bg-amber-50/40 p-6"><h2 className="text-lg font-extrabold text-amber-900">🕯️ Les indices du calendrier de l'Avent</h2><p className="mt-1 text-sm text-muted-foreground">Chaque jour de décembre, l'indice du quiz se cache ici. Ouvrez la case du jour sur le calendrier de l'Avent, puis revenez le dévoiler.</p><div className="mt-4 grid gap-3 md:grid-cols-2"><IndiceAvent day={17}>L'employeur doit agir immédiatement pour le faire cesser, sans aucune mesure défavorable pour la victime ni pour les témoins.</IndiceAvent></div></section>
  </div>;
}
