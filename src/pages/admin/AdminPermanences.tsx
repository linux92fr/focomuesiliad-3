import { useState } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { isSupabaseConfigured, supabase } from "@/integrations/supabase/client";
import AdminLayout, { AdminAuthGuard } from "@/components/admin/AdminLayout";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Card, CardContent } from "@/components/ui/card";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter } from "@/components/ui/dialog";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Badge } from "@/components/ui/badge";
import { toast } from "sonner";
import { Plus, Pencil, Trash2, CalendarDays, Clock, Loader2 } from "lucide-react";
import { ConfirmDialog } from "@/components/ConfirmDialog";

type Permanence = {
  id: string; titre: string; type: string; date_permanence: string;
  heure_debut: string; heure_fin: string; delegue_nom: string | null;
  lieu: string | null; visio_lien: string | null; places_total: number;
  published: boolean; statut: string;
};
type Form = Omit<Permanence, "id">;
const emptyForm = (): Form => ({
  titre: "", type: "individuelle", date_permanence: "", heure_debut: "",
  heure_fin: "", delegue_nom: "", lieu: "", visio_lien: "",
  places_total: 1, published: false, statut: "active",
});
const dateLabel = (value: string) => new Date(value + "T12:00:00").toLocaleDateString("fr-FR", {
  weekday: "long", day: "numeric", month: "long", year: "numeric",
});

export default function AdminPermanences() {
  const qc = useQueryClient();
  const [modal, setModal] = useState<"create" | { edit: Permanence } | null>(null);
  const [form, setForm] = useState<Form>(emptyForm());
  const [itemToDelete, setItemToDelete] = useState<Permanence | null>(null);
  const { data: items = [], isLoading, isError } = useQuery({
    queryKey: ["admin-permanences"],
    enabled: isSupabaseConfigured,
    queryFn: async () => {
      const { data, error } = await supabase.from("permanences").select(
        "id,titre,type,date_permanence,heure_debut,heure_fin,delegue_nom,lieu,visio_lien,places_total,published,statut"
      ).order("date_permanence", { ascending: false });
      if (error) throw error;
      return data as Permanence[];
    },
  });
  const save = useMutation({
    mutationFn: async () => {
      const payload = { ...form, titre: form.titre.trim(), delegue_nom: form.delegue_nom?.trim() || null,
        lieu: form.lieu?.trim() || null, visio_lien: form.visio_lien?.trim() || null };
      if (modal && typeof modal === "object") {
        const { error } = await supabase.from("permanences").update(payload).eq("id", modal.edit.id);
        if (error) throw error;
      } else {
        const { error } = await supabase.from("permanences").insert(payload);
        if (error) throw error;
      }
    },
    onSuccess: () => { toast.success("Créneau enregistré"); qc.invalidateQueries({ queryKey: ["admin-permanences"] }); setModal(null); },
    onError: () => toast.error("Impossible d’enregistrer le créneau. Vérifiez vos droits et les champs saisis."),
  });
  const remove = useMutation({
    mutationFn: async (id: string) => { const { error } = await supabase.from("permanences").delete().eq("id", id); if (error) throw error; },
    onSuccess: () => { toast.success("Créneau supprimé"); qc.invalidateQueries({ queryKey: ["admin-permanences"] }); },
    onError: () => toast.error("Impossible de supprimer ce créneau."),
  });
  const openEdit = (item: Permanence) => {
    const { id, ...values } = item;
    setForm({ ...values, places_total: values.places_total ?? 1 });
    setModal({ edit: item });
  };
  const submit = () => {
    if (!form.titre.trim() || !form.date_permanence || !form.heure_debut || !form.heure_fin) {
      toast.error("Le titre, la date et les horaires sont obligatoires."); return;
    }
    if (form.heure_fin <= form.heure_debut) { toast.error("L’heure de fin doit être après l’heure de début."); return; }
    save.mutate();
  };
  return <AdminAuthGuard allowedRoles={["admin", "secretaire", "representant", "redacteur", "tresorier"]}>
    <AdminLayout title="Permanences" breadcrumb={["Administration", "Permanences"]}>
      <div className="space-y-6">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div><h1 className="text-2xl font-bold">Gestion des permanences</h1><p className="text-sm text-muted-foreground">Créez et publiez les créneaux proposés aux salariés.</p></div>
          <Button onClick={() => { setForm(emptyForm()); setModal("create"); }}><Plus className="mr-2 h-4 w-4"/>Nouveau créneau</Button>
        </div>
        <div className="grid gap-3 sm:grid-cols-3">
          <Card className="rounded-[13px] border-[#e9edf2] shadow-none"><CardContent className="p-4"><p className="text-2xl font-bold text-[#17243a]">{items.length}</p><p className="text-xs text-slate-500">Créneaux au total</p></CardContent></Card>
          <Card className="rounded-[13px] border-[#e9edf2] shadow-none"><CardContent className="p-4"><p className="text-2xl font-bold text-[#0e756f]">{items.filter(x=>x.published && x.statut !== "annulee").length}</p><p className="text-xs text-slate-500">Publiés</p></CardContent></Card>
          <Card className="rounded-[13px] border-[#e9edf2] shadow-none"><CardContent className="p-4"><p className="text-2xl font-bold text-[#17243a]">{items.filter(x=>!x.published).length}</p><p className="text-xs text-slate-500">Brouillons</p></CardContent></Card>
        </div>
        {!isSupabaseConfigured ? <p className="rounded-[13px] border border-[#e9edf2] bg-white p-6 text-center text-sm text-slate-500">Connexion Supabase non configurée dans cet environnement.</p> : isLoading ? <div className="flex justify-center p-10"><Loader2 className="animate-spin"/></div> : isError ? <p role="alert" className="rounded-lg border p-5 text-sm text-destructive">Impossible de charger les créneaux.</p> : items.length === 0 ? <p className="rounded-[13px] border border-dashed border-[#cfd7e3] bg-white p-8 text-center text-slate-500">Aucun créneau. Créez votre première permanence.</p> :
          <div className="space-y-3">{items.map(item=><Card key={item.id} className="rounded-[13px] border-[#e9edf2] shadow-none"><CardContent className="flex flex-wrap items-center justify-between gap-4 p-4">
            <div className="min-w-0"><div className="mb-1 flex flex-wrap gap-2"><Badge variant={item.published?"default":"secondary"}>{item.published?"Publié":"Brouillon"}</Badge><Badge variant="outline">{item.type==="collective"?"Collective":"Individuelle"}</Badge>{item.statut==="annulee"&&<Badge variant="destructive">Annulée</Badge>}</div>
              <h2 className="font-semibold">{item.titre}</h2><p className="mt-1 flex flex-wrap gap-x-4 text-sm text-muted-foreground"><span><CalendarDays className="mr-1 inline h-4 w-4"/>{dateLabel(item.date_permanence)}</span><span><Clock className="mr-1 inline h-4 w-4"/>{item.heure_debut.slice(0,5)}–{item.heure_fin.slice(0,5)}</span></p>
              <p className="text-xs text-muted-foreground">{item.lieu || (item.visio_lien ? "Visioconférence" : "Lieu à préciser")} · {item.places_total} place(s){item.delegue_nom ? " · "+item.delegue_nom : ""}</p>
            </div><div className="flex gap-2"><Button variant="outline" size="sm" onClick={()=>openEdit(item)}><Pencil className="mr-1 h-4 w-4"/>Modifier</Button><Button variant="ghost" size="icon" aria-label="Supprimer" onClick={()=>setItemToDelete(item)}><Trash2 className="h-4 w-4 text-destructive"/></Button></div>
          </CardContent></Card>)}</div>}
      </div>
      <Dialog open={!!modal} onOpenChange={open=>{if(!open)setModal(null);}}>
        <DialogContent className="max-h-[90vh] max-w-lg overflow-y-auto"><DialogHeader><DialogTitle>{modal==="create"?"Créer un créneau":"Modifier le créneau"}</DialogTitle></DialogHeader>
          <div className="space-y-4 py-2">
            <div><Label>Titre *</Label><Input maxLength={150} value={form.titre} onChange={e=>setForm(f=>({...f,titre:e.target.value}))}/></div>
            <div><Label>Type de permanence</Label><Select value={form.type} onValueChange={type=>setForm(f=>({...f,type}))}><SelectTrigger><SelectValue/></SelectTrigger><SelectContent><SelectItem value="individuelle">Individuelle</SelectItem><SelectItem value="collective">Collective</SelectItem></SelectContent></Select></div>
            <div><Label>Date *</Label><Input type="date" min={`${new Date().getFullYear()}-${String(new Date().getMonth()+1).padStart(2,"0")}-${String(new Date().getDate()).padStart(2,"0")}`} value={form.date_permanence} onChange={e=>setForm(f=>({...f,date_permanence:e.target.value}))}/></div>
            <div className="grid grid-cols-2 gap-3"><div><Label>Heure de début *</Label><Input type="time" value={form.heure_debut} onChange={e=>setForm(f=>({...f,heure_debut:e.target.value}))}/></div><div><Label>Heure de fin *</Label><Input type="time" value={form.heure_fin} onChange={e=>setForm(f=>({...f,heure_fin:e.target.value}))}/></div></div>
            <div><Label>Délégué (facultatif)</Label><Input maxLength={120} value={form.delegue_nom||""} onChange={e=>setForm(f=>({...f,delegue_nom:e.target.value}))}/></div>
            <div><Label>Lieu</Label><Input maxLength={200} value={form.lieu||""} onChange={e=>setForm(f=>({...f,lieu:e.target.value}))}/></div>
            <div><Label>Lien visioconférence</Label><Input type="url" maxLength={500} value={form.visio_lien||""} onChange={e=>setForm(f=>({...f,visio_lien:e.target.value}))}/></div>
            <div><Label>Nombre de places</Label><Input type="number" min={1} max={100} value={form.places_total} onChange={e=>setForm(f=>({...f,places_total:Math.max(1,Math.min(100,Number(e.target.value)||1))}))}/></div>
            <div className="flex items-center gap-2"><input id="permanence-published" type="checkbox" checked={form.published} onChange={e=>setForm(f=>({...f,published:e.target.checked}))}/><Label htmlFor="permanence-published">Publier ce créneau</Label></div>
            <p className="text-xs text-muted-foreground">Les créneaux publiés deviennent visibles sur la page publique. Les demandes de rendez-vous restent suivies dans « Demandes de permanences ».</p>
          </div>
          <DialogFooter><Button variant="outline" onClick={()=>setModal(null)}>Annuler</Button><Button onClick={submit} disabled={save.isPending}>{save.isPending?"Enregistrement…":"Enregistrer"}</Button></DialogFooter>
        </DialogContent>
      </Dialog>
      <ConfirmDialog
        open={Boolean(itemToDelete)}
        onOpenChange={(open) => { if (!open) setItemToDelete(null); }}
        title="Supprimer ce créneau ?"
        description={itemToDelete ? `Le créneau « ${itemToDelete.titre} » sera supprimé définitivement.` : ""}
        confirmLabel="Supprimer"
        onConfirm={() => { if (itemToDelete) remove.mutate(itemToDelete.id); }}
      />
    </AdminLayout>
  </AdminAuthGuard>;
}
