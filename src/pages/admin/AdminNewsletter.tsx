import { useMemo, useState } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import {
  Mail, Users, Send, Trash2, Plus, Eye, X, Loader2,
  CheckCircle2, AlertCircle, Clock, BarChart3,
} from "lucide-react";
import AdminLayout, { AdminAuthGuard } from "@/components/admin/AdminLayout";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Badge } from "@/components/ui/badge";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { toast } from "sonner";
import { isSupabaseConfigured, supabase } from "@/integrations/supabase/client";
import { ConfirmDialog } from "@/components/ConfirmDialog";
import { format } from "date-fns";
import { fr } from "date-fns/locale";
import DOMPurify from "dompurify";

const MAX_NEWSLETTER_RECIPIENTS = 20;

type Subscriber = {
  id: string; email: string; is_active: boolean;
  subscribed_at: string; unsubscribed_at: string | null;
};

type Newsletter = {
  id: string; title: string; subject: string;
  body_html: string; body_text: string | null;
  created_at: string; updated_at: string;
};

type NewsletterSend = {
  id: string; newsletter_id: string; sent_at: string;
  status: string; total_recipients: number | null;
  successful_sends: number | null; failed_sends: number | null;
  newsletters: { title: string; subject: string } | null;
};

type SendResult = {
  successfulSends: number;
  totalRecipients: number;
  failedSends: number;
  sendAll?: boolean;
  partial?: boolean;
  status?: string;
  functionName?: string;
};

type NlForm = { title: string; subject: string; body_html: string };

const emptyForm = (): NlForm => ({ title: "", subject: "", body_html: "" });

const fmtDate = (iso: string) =>
  format(new Date(iso), "dd MMM yyyy à HH:mm", { locale: fr });

const getErrorMessage = (err: unknown) => {
  if (!err) return "Erreur inconnue";
  if (err instanceof Error) return err.message;
  if (typeof err === "string") return err;
  if (typeof err === "object" && "message" in err && typeof (err as { message?: unknown }).message === "string") {
    return (err as { message: string }).message;
  }
  return "Erreur inconnue";
};

const withTimeout = async <T,>(promise: Promise<T>, timeoutMs = 15000): Promise<T> => {
  let timeoutId: ReturnType<typeof setTimeout> | undefined;
  const timeoutPromise = new Promise<never>((_, reject) => {
    timeoutId = setTimeout(() => reject(new Error("La requête a expiré. Vérifiez la connexion ou les règles Supabase.")), timeoutMs);
  });
  try {
    return await Promise.race([promise, timeoutPromise]);
  } finally {
    if (timeoutId) clearTimeout(timeoutId);
  }
};

const waitForSendCompletion = async (
  newsletterId: string,
  previousSendId: string | null,
  startedAt: string,
  timeoutMs = 60000,
): Promise<SendResult> => {
  const deadline = Date.now() + timeoutMs;

  while (Date.now() < deadline) {
    const { data, error } = await supabase
      .from("newsletter_sends")
      .select("id,status,total_recipients,successful_sends,failed_sends,error_details")
      .eq("newsletter_id", newsletterId)
      .gte("sent_at", startedAt)
      .order("sent_at", { ascending: false })
      .limit(5);

    if (error) throw error;

    const send = (data ?? []).find((record) => record.id !== previousSendId);
    if (send && send.status !== "sending") {
      if (send.status === "failed") {
        throw new Error(send.error_details || "L’envoi a échoué côté service e-mail.");
      }
      return {
        successfulSends: send.successful_sends ?? 0,
        totalRecipients: send.total_recipients ?? 0,
        failedSends: send.failed_sends ?? 0,
        status: send.status,
      };
    }

    await new Promise((resolve) => window.setTimeout(resolve, 1500));
  }

  throw new Error("L’envoi n’a pas confirmé son résultat. Vérifiez l’historique avant de réessayer.");
};

function StatusBadge({ status }: { status: string }) {
  const map: Record<string, { label: string; className: string }> = {
    completed: { label: "Envoyée", className: "bg-green-100 text-green-700" },
    partial:   { label: "Partielle", className: "bg-amber-100 text-amber-700" },
    sending:   { label: "En cours", className: "bg-blue-100 text-blue-700" },
    failed:    { label: "Échec", className: "bg-red-100 text-red-700" },
  };
  const s = map[status] ?? { label: status, className: "bg-slate-100 text-slate-700" };
  return <Badge className={`text-xs ${s.className}`}>{s.label}</Badge>;
}

export default function AdminNewsletter() {
  const queryClient = useQueryClient();
  const [showForm, setShowForm] = useState(false);
  const [editId, setEditId] = useState<string | null>(null);
  const [form, setForm] = useState<NlForm>(emptyForm());
  const [showPreview, setShowPreview] = useState(false);
  const [search, setSearch] = useState("");
  const [sendingId, setSendingId] = useState<string | null>(null);
  const [selectedEmails, setSelectedEmails] = useState<string[]>([]);
  const [subToDelete, setSubToDelete] = useState<{ id: string; email: string } | null>(null);
  const [nlToDelete, setNlToDelete] = useState<{ id: string; title: string } | null>(null);
  const [sendConfirm, setSendConfirm] = useState<{ nl: Newsletter; sendAll: boolean } | null>(null);

  const { data: subscribers = [], isLoading: subsLoading } = useQuery({
    queryKey: ["admin-subscribers"],
    enabled: isSupabaseConfigured,
    queryFn: async () => {
      const { data, error } = await supabase
        .from("newsletter_subscribers")
        .select("*")
        .order("subscribed_at", { ascending: false });
      if (error) throw error;
      return data as Subscriber[];
    },
  });

  const activeSubscribers = useMemo(() => subscribers.filter((s) => s.is_active), [subscribers]);
  const activeCount = activeSubscribers.length;

  const selectedActiveEmails = useMemo(
    () => selectedEmails.filter((email) => activeSubscribers.some((s) => s.email === email)),
    [selectedEmails, activeSubscribers]
  );

  const sendTargetCount = selectedActiveEmails.length;

  const toggleEmail = (email: string) => {
    setSelectedEmails((prev) => prev.includes(email) ? prev.filter((e) => e !== email) : [...prev, email]);
  };

  const selectFilteredActive = () => {
    const emails = filteredSubs.filter((s) => s.is_active).map((s) => s.email).slice(0, MAX_NEWSLETTER_RECIPIENTS);
    setSelectedEmails(emails);
  };

  const clearSelected = () => setSelectedEmails([]);

  const toggleSubMutation = useMutation({
    mutationFn: async (subscriber: Subscriber) => {
      const nextActive = !subscriber.is_active;
      const { error } = await supabase
        .from("newsletter_subscribers")
        .update({ is_active: nextActive, unsubscribed_at: nextActive ? null : new Date().toISOString() })
        .eq("id", subscriber.id);
      if (error) throw error;
      return { email: subscriber.email, nextActive };
    },
    onSuccess: ({ email, nextActive }) => {
      queryClient.invalidateQueries({ queryKey: ["admin-subscribers"] });
      if (!nextActive) setSelectedEmails((prev) => prev.filter((e) => e !== email));
      toast.success(nextActive ? "Abonné réactivé" : "Abonné désactivé");
    },
    onError: () => toast.error("Erreur lors de la mise à jour de l'abonné"),
  });

  const deleteSubMutation = useMutation({
    mutationFn: async (id: string) => {
      const { error } = await supabase.from("newsletter_subscribers").delete().eq("id", id);
      if (error) throw error;
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["admin-subscribers"] });
      toast.success("Abonné supprimé");
    },
    onError: () => toast.error("Erreur lors de la suppression"),
  });

  const filteredSubs = subscribers.filter((s) => s.email.toLowerCase().includes(search.toLowerCase()));

  const { data: newsletters = [], isLoading: nlLoading } = useQuery({
    queryKey: ["admin-newsletters"],
    enabled: isSupabaseConfigured,
    queryFn: async () => {
      const { data, error } = await supabase.from("newsletters").select("*").order("created_at", { ascending: false });
      if (error) throw error;
      return data as Newsletter[];
    },
  });

  const saveMutation = useMutation({
    mutationFn: async () => {
      if (!form.title.trim()) throw new Error("Le titre est requis");
      if (!form.subject.trim()) throw new Error("Le sujet est requis");
      if (!form.body_html.trim()) throw new Error("Le contenu est requis");

      const payload = {
        title: form.title.trim(),
        subject: form.subject.trim(),
        body_html: form.body_html.trim(),
        body_text: form.body_html.replace(/<[^>]*>/g, " ").replace(/\s+/g, " ").trim(),
      };

      if (editId) {
        const { error } = await withTimeout(supabase.from("newsletters").update(payload).eq("id", editId));
        if (error) throw error;
      } else {
        const { error } = await withTimeout(supabase.from("newsletters").insert(payload));
        if (error) throw error;
      }
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["admin-newsletters"] });
      toast.success(editId ? "Newsletter mise à jour" : "Newsletter créée");
      setShowForm(false); setEditId(null); setForm(emptyForm()); setShowPreview(false);
    },
    onError: (err: unknown) => toast.error(`Création impossible : ${getErrorMessage(err)}`),
  });

  const deleteNlMutation = useMutation({
    mutationFn: async (id: string) => {
      const { error } = await supabase.from("newsletters").delete().eq("id", id);
      if (error) throw error;
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["admin-newsletters"] });
      queryClient.invalidateQueries({ queryKey: ["admin-sends"] });
      toast.success("Newsletter supprimée");
    },
    onError: () => toast.error("Erreur lors de la suppression"),
  });

  const sendMutation = useMutation({
    mutationFn: async ({ newsletterId, sendAll }: { newsletterId: string; sendAll: boolean }) => {
      if (!sendAll && selectedActiveEmails.length === 0) throw new Error("Sélectionnez au moins un destinataire actif");
      if (!sendAll && selectedActiveEmails.length > MAX_NEWSLETTER_RECIPIENTS) {
        throw new Error(`Maximum ${MAX_NEWSLETTER_RECIPIENTS} destinataires par envoi sélectionné`);
      }

      setSendingId(newsletterId);
      const { data: { session } } = await supabase.auth.getSession();
      if (!session) throw new Error("Non connecté");

      const startedAt = new Date(Date.now() - 3000).toISOString();
      const { data: previousSend } = await supabase
        .from("newsletter_sends")
        .select("id")
        .eq("newsletter_id", newsletterId)
        .order("sent_at", { ascending: false })
        .limit(1)
        .maybeSingle();

      const invokePromise = supabase.functions.invoke("send-newsletter-selected", {
          body: {
            newsletterId,
            sendAll,
            recipientEmails: sendAll ? [] : selectedActiveEmails,
          },
          headers: { Authorization: `Bearer ${session.access_token}` },
        }).then(async ({ data, error }) => {
          if (error) {
            const context = (error as { context?: Response }).context;
            if (context) {
              let details: unknown;
              try {
                details = await context.clone().json();
              } catch {
                try { details = await context.text(); } catch { details = null; }
              }
              if (typeof details === "object" && details !== null) {
                const payload = details as { error?: string; message?: string; details?: string };
                throw new Error(payload.error || payload.message || payload.details || error.message);
              }
              if (typeof details === "string" && details.trim()) throw new Error(details);
            }
            throw new Error(error.message);
          }

          if (data?.error) throw new Error(data.error);
          return data as SendResult;
        });

      return Promise.race([
        invokePromise,
        waitForSendCompletion(newsletterId, previousSend?.id ?? null, startedAt),
      ]);
    },
    onSuccess: (data) => {
      queryClient.invalidateQueries({ queryKey: ["admin-sends"] });
      if (data.partial || data.failedSends > 0) {
        toast.warning(`Envoi partiel : ${data.successfulSends}/${data.totalRecipients} abonnés`);
      } else {
        toast.success(`Newsletter envoyée à ${data.successfulSends}/${data.totalRecipients} abonnés`);
      }
    },
    onError: (err: unknown) => toast.error(`Envoi impossible : ${getErrorMessage(err)}`),
    onSettled: () => setSendingId(null),
  });

  const openEdit = (nl: Newsletter) => {
    setForm({ title: nl.title, subject: nl.subject, body_html: nl.body_html });
    setEditId(nl.id); setShowForm(true); setShowPreview(false);
  };

  const confirmSend = (nl: Newsletter) => {
    setSendConfirm({ nl, sendAll: false });
  };

  const confirmSendAll = (nl: Newsletter) => {
    setSendConfirm({ nl, sendAll: true });
  };

  const { data: sends = [], isLoading: sendsLoading } = useQuery({
    queryKey: ["admin-sends"],
    enabled: isSupabaseConfigured,
    queryFn: async () => {
      const { data, error } = await supabase.from("newsletter_sends").select("*, newsletters(title, subject)").order("sent_at", { ascending: false }).limit(50);
      if (error) throw error;
      return data as NewsletterSend[];
    },
  });

  return (
    <AdminAuthGuard allowedRoles={["admin"]}>
      <AdminLayout title="Newsletter" breadcrumb={["Administration", "Newsletter"]}>
        <ConfirmDialog
          open={Boolean(subToDelete)}
          onOpenChange={(open) => { if (!open) setSubToDelete(null); }}
          title="Supprimer cet abonné ?"
          description={subToDelete ? `Supprimer ${subToDelete.email} ?` : ""}
          confirmLabel="Supprimer"
          onConfirm={() => { if (subToDelete) deleteSubMutation.mutate(subToDelete.id); }}
        />
        <ConfirmDialog
          open={Boolean(nlToDelete)}
          onOpenChange={(open) => { if (!open) setNlToDelete(null); }}
          title="Supprimer cette newsletter ?"
          description={nlToDelete ? `Supprimer « ${nlToDelete.title} » ?` : ""}
          confirmLabel="Supprimer"
          onConfirm={() => { if (nlToDelete) deleteNlMutation.mutate(nlToDelete.id); }}
        />
        <ConfirmDialog
          open={Boolean(sendConfirm)}
          onOpenChange={(open) => { if (!open) setSendConfirm(null); }}
          title={sendConfirm?.sendAll ? "Envoyer à tous les abonnés actifs ?" : "Envoyer à la sélection ?"}
          description={sendConfirm
            ? sendConfirm.sendAll
              ? `Envoyer « ${sendConfirm.nl.subject} » à TOUS les ${activeCount} abonnés actifs ? Cet envoi est global et ne peut pas être annulé après son lancement.`
              : `Envoyer « ${sendConfirm.nl.subject} » à ${selectedActiveEmails.length} destinataire(s) sélectionné(s) : ${selectedActiveEmails.slice(0, MAX_NEWSLETTER_RECIPIENTS).join(", ")}`
            : ""}
          confirmLabel="Envoyer"
          destructive={sendConfirm?.sendAll ?? false}
          onConfirm={() => {
            if (sendConfirm) sendMutation.mutate({ newsletterId: sendConfirm.nl.id, sendAll: sendConfirm.sendAll });
          }}
        />
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-4 mb-6">
          {[
            { label: "Abonnés actifs", value: activeCount, icon: Users, color: "text-green-600" },
            { label: "Sélectionnés", value: selectedActiveEmails.length, icon: CheckCircle2, color: "text-teal-600" },
            { label: "Newsletters créées", value: newsletters.length, icon: Eye, color: "text-purple-600" },
            { label: "Envois réalisés", value: sends.length, icon: Send, color: "text-red-600" },
          ].map(({ label, value, icon: Icon, color }) => (
            <Card key={label} className="border-slate-200 shadow-sm"><CardContent className="p-4 flex items-center gap-3"><div className="w-9 h-9 rounded-lg bg-slate-100 flex items-center justify-center flex-shrink-0"><Icon className={`w-4 h-4 ${color}`} /></div><div><p className="text-2xl font-bold text-slate-900">{value}</p><p className="text-xs text-slate-500">{label}</p></div></CardContent></Card>
          ))}
        </div>

        <Tabs defaultValue="abonnes">
          <TabsList className="mb-6"><TabsTrigger value="abonnes">Abonnés ({activeCount})</TabsTrigger><TabsTrigger value="composer">Newsletters ({newsletters.length})</TabsTrigger><TabsTrigger value="historique">Historique ({sends.length})</TabsTrigger></TabsList>

          <TabsContent value="abonnes">
            <Card className="border-slate-200 shadow-sm">
              <CardHeader className="pb-3"><div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between"><div><CardTitle className="text-base">Liste des abonnés</CardTitle><p className="text-xs text-slate-500 mt-1">Sélectionnez jusqu'à {MAX_NEWSLETTER_RECIPIENTS} abonnés actifs par envoi pour respecter les limites Resend.</p></div><div className="flex flex-col sm:flex-row gap-2"><Input placeholder="Rechercher un email..." value={search} onChange={(e) => setSearch(e.target.value)} className="w-full sm:w-64 h-8 text-sm" /><Button variant="outline" size="sm" onClick={selectFilteredActive}>Sélectionner {MAX_NEWSLETTER_RECIPIENTS} visibles</Button><Button variant="ghost" size="sm" onClick={clearSelected}>Vider</Button></div></div></CardHeader>
              <CardContent className="p-0">
                {subsLoading ? <div className="flex justify-center py-10"><Loader2 className="w-6 h-6 animate-spin text-red-600" /></div> : filteredSubs.length === 0 ? <div className="text-center py-10 text-slate-400 text-sm">{search ? "Aucun résultat" : "Aucun abonné"}</div> : (
                  <div className="overflow-x-auto"><table className="w-full"><thead className="bg-slate-50 border-b border-slate-200"><tr><th className="p-3 text-xs font-semibold text-slate-600 text-left w-12">Sel.</th>{["Email", "Statut", "Abonné le", "Actions"].map((h, i) => <th key={i} className={`p-3 text-xs font-semibold text-slate-600 ${i === 3 ? "text-right" : "text-left"}`}>{h}</th>)}</tr></thead><tbody>{filteredSubs.map((s) => { const checked = selectedEmails.includes(s.email); return <tr key={s.id} className="border-b border-slate-100 hover:bg-slate-50 transition-colors"><td className="p-3"><input type="checkbox" checked={checked} disabled={!s.is_active || (!checked && selectedActiveEmails.length >= MAX_NEWSLETTER_RECIPIENTS)} onChange={() => toggleEmail(s.email)} className="h-4 w-4 rounded border-slate-300" aria-label={`Sélectionner ${s.email}`} /></td><td className="p-3 text-sm font-medium text-slate-900">{s.email}</td><td className="p-3">{s.is_active ? <Badge className="bg-green-100 text-green-700 text-xs">Actif</Badge> : <Badge variant="secondary" className="text-xs">Désabonné</Badge>}</td><td className="p-3 text-xs text-slate-500">{fmtDate(s.subscribed_at)}</td><td className="p-3 text-right"><div className="flex items-center justify-end gap-1.5"><Button variant="outline" size="sm" onClick={() => toggleSubMutation.mutate(s)} disabled={toggleSubMutation.isPending} className="text-xs">{s.is_active ? "Désactiver" : "Réactiver"}</Button><Button variant="ghost" size="sm" onClick={() => setSubToDelete({ id: s.id, email: s.email })}><Trash2 className="w-4 h-4 text-slate-400 hover:text-red-600" /></Button></div></td></tr>; })}</tbody></table></div>
                )}
              </CardContent>
            </Card>
          </TabsContent>

          <TabsContent value="composer">
            <Card className="mb-6 border-teal-100 bg-teal-50/50"><CardContent className="p-4 space-y-3"><div className="flex flex-col gap-3 md:flex-row md:items-center md:justify-between"><div><p className="text-sm font-bold text-teal-900">Destinataires de l'envoi</p><p className="text-xs text-teal-800 mt-1">Envoi sélectionné : {sendTargetCount}/{MAX_NEWSLETTER_RECIPIENTS}. L’envoi global traite automatiquement les {activeCount} abonnés actifs par lots de {MAX_NEWSLETTER_RECIPIENTS}.</p></div><Badge className="bg-green-100 text-green-700 text-xs">Envoi global disponible</Badge></div>{selectedActiveEmails.length === 0 && <p className="text-xs text-teal-800 bg-white/70 border border-teal-100 rounded-lg px-3 py-2">Pour un envoi partiel, sélectionnez jusqu’à {MAX_NEWSLETTER_RECIPIENTS} abonnés. Sinon, utilisez le bouton « Tous » sur la newsletter souhaitée.</p>}</CardContent></Card>

            {showForm && <Card className="mb-6 border-primary/20"><CardHeader className="pb-3 flex-row items-center justify-between"><CardTitle className="text-base">{editId ? "Modifier" : "Nouvelle newsletter"}</CardTitle><Button variant="ghost" size="sm" onClick={() => { setShowForm(false); setEditId(null); setShowPreview(false); }}><X className="w-4 h-4" /></Button></CardHeader><CardContent className="space-y-4"><div className="grid gap-4 md:grid-cols-2"><div className="space-y-1.5"><Label>Titre interne *</Label><Input value={form.title} onChange={(e) => setForm({ ...form, title: e.target.value })} placeholder="Ex: Newsletter mai 2026" /></div><div className="space-y-1.5"><Label>Sujet de l'email *</Label><Input value={form.subject} onChange={(e) => setForm({ ...form, subject: e.target.value })} placeholder="Ex: Actualités FOCOM — Mai 2026" /></div></div><div className="space-y-1.5"><div className="flex items-center justify-between"><Label>Contenu HTML *</Label><Button variant="outline" size="sm" onClick={() => setShowPreview((v) => !v)} className="gap-1.5 text-xs h-7"><Eye className="w-3.5 h-3.5" />{showPreview ? "Masquer" : "Aperçu"}</Button></div><div className={showPreview ? "grid grid-cols-2 gap-4" : ""}><Textarea value={form.body_html} onChange={(e) => setForm({ ...form, body_html: e.target.value })} placeholder="<p>Bonjour,</p><p>Voici les dernières nouvelles...</p>" rows={12} className="font-mono text-sm" />{showPreview && <div className="border border-slate-200 rounded-lg overflow-hidden bg-white"><div className="px-3 py-2 bg-slate-50 border-b border-slate-200 text-xs text-slate-500 font-medium">Aperçu du contenu</div><div className="p-4 prose prose-sm max-w-none text-slate-700" dangerouslySetInnerHTML={{ __html: DOMPurify.sanitize(form.body_html) }} /></div>}</div><p className="text-xs text-slate-400">Le contenu sera encadré automatiquement dans le template email FOCOM.</p></div><div className="flex justify-end gap-2 pt-2"><Button variant="outline" onClick={() => { setShowForm(false); setEditId(null); setShowPreview(false); }}>Annuler</Button><Button onClick={() => saveMutation.mutate()} disabled={saveMutation.isPending} className="bg-red-600 hover:bg-red-700 text-white gap-2">{saveMutation.isPending ? <Loader2 className="w-4 h-4 animate-spin" /> : null}{editId ? "Enregistrer" : "Créer la newsletter"}</Button></div></CardContent></Card>}
            <div className="flex justify-end mb-4"><Button onClick={() => { setShowForm(true); setEditId(null); setForm(emptyForm()); }} className="bg-red-600 hover:bg-red-700 text-white gap-2"><Plus className="w-4 h-4" /> Nouvelle newsletter</Button></div>
            <Card className="border-slate-200 shadow-sm"><CardContent className="p-0">{nlLoading ? <div className="flex justify-center py-10"><Loader2 className="w-6 h-6 animate-spin text-red-600" /></div> : newsletters.length === 0 ? <div className="text-center py-10"><Mail className="w-10 h-10 text-slate-300 mx-auto mb-3" /><p className="text-slate-400 text-sm">Aucune newsletter créée</p></div> : <div className="divide-y divide-slate-100">{newsletters.map((nl) => { const isSending = sendingId === nl.id; return <div key={nl.id} className="flex flex-col gap-3 px-5 py-4 hover:bg-slate-50 transition-colors sm:flex-row sm:items-center sm:justify-between"><div className="flex-1 min-w-0 sm:mr-4"><p className="font-medium text-slate-900 text-sm truncate">{nl.title}</p><p className="text-xs text-slate-500 truncate mt-0.5">{nl.subject}</p><p className="text-[10px] text-slate-400 mt-1">Modifiée {fmtDate(nl.updated_at)}</p></div><div className="flex flex-wrap items-center gap-1.5 sm:flex-shrink-0 sm:justify-end"><Button variant="outline" size="sm" onClick={() => confirmSend(nl)} disabled={isSending || sendTargetCount === 0 || sendTargetCount > MAX_NEWSLETTER_RECIPIENTS} className="gap-1.5 text-xs" title={sendTargetCount === 0 ? "Aucun destinataire sélectionné" : `Envoyer à ${sendTargetCount} destinataires sélectionnés`}>{isSending ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Send className="w-3.5 h-3.5" />}{isSending ? "Envoi…" : `Sélection (${sendTargetCount})`}</Button><Button size="sm" onClick={() => confirmSendAll(nl)} disabled={isSending || activeCount === 0} className="gap-1.5 bg-red-600 text-xs text-white hover:bg-red-700" title={`Envoyer à tous les ${activeCount} abonnés actifs`}>{isSending ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Users className="w-3.5 h-3.5" />}{isSending ? "Envoi…" : `Envoyer à tous (${activeCount})`}</Button><Button variant="ghost" size="sm" onClick={() => openEdit(nl)} disabled={isSending}><Eye className="w-4 h-4 text-slate-400" /></Button><Button variant="ghost" size="sm" onClick={() => setNlToDelete({ id: nl.id, title: nl.title })} disabled={isSending}><Trash2 className="w-4 h-4 text-slate-400 hover:text-red-600" /></Button></div></div>; })}</div>}</CardContent></Card>
          </TabsContent>

          <TabsContent value="historique">
            <Card className="border-slate-200 shadow-sm"><CardContent className="p-0">{sendsLoading ? <div className="flex justify-center py-10"><Loader2 className="w-6 h-6 animate-spin text-red-600" /></div> : sends.length === 0 ? <div className="text-center py-10"><BarChart3 className="w-10 h-10 text-slate-300 mx-auto mb-3" /><p className="text-slate-400 text-sm">Aucun envoi réalisé</p></div> : <div className="overflow-x-auto"><table className="w-full"><thead className="bg-slate-50 border-b border-slate-200"><tr>{["Newsletter", "Envoyée le", "Destinataires", "Réussis", "Échecs", "Statut"].map((h, i) => <th key={i} className="p-3 text-xs font-semibold text-slate-600 text-left">{h}</th>)}</tr></thead><tbody>{sends.map((s) => <tr key={s.id} className="border-b border-slate-100 hover:bg-slate-50 transition-colors"><td className="p-3"><p className="text-sm font-medium text-slate-900">{s.newsletters?.title ?? "—"}</p><p className="text-xs text-slate-400 truncate max-w-xs">{s.newsletters?.subject}</p></td><td className="p-3 text-xs text-slate-500 whitespace-nowrap"><div className="flex items-center gap-1"><Clock className="w-3 h-3" />{fmtDate(s.sent_at)}</div></td><td className="p-3 text-sm text-slate-700">{s.total_recipients ?? "—"}</td><td className="p-3">{s.successful_sends != null && <span className="flex items-center gap-1 text-sm text-green-600"><CheckCircle2 className="w-3.5 h-3.5" />{s.successful_sends}</span>}</td><td className="p-3">{s.failed_sends != null && s.failed_sends > 0 && <span className="flex items-center gap-1 text-sm text-red-600"><AlertCircle className="w-3.5 h-3.5" />{s.failed_sends}</span>}</td><td className="p-3"><StatusBadge status={s.status} /></td></tr>)}</tbody></table></div>}</CardContent></Card>
          </TabsContent>
        </Tabs>
      </AdminLayout>
    </AdminAuthGuard>
  );
}
