import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { isSupabaseConfigured, supabase } from "@/integrations/supabase/client";
import AdminLayout, { AdminAuthGuard } from "@/components/admin/AdminLayout";
import { Badge } from "@/components/ui/badge";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { toast } from "sonner";

type Demande = {
  id: string;
  nom: string;
  prenom: string;
  email: string;
  telephone: string | null;
  entreprise: string | null;
  date_souhaitee: string;
  sujet: string;
  message: string | null;
  statut: string;
  created_at: string;
};

type DemandeQueryResult = {
  data: Demande[] | null;
  error: { message: string } | null;
};

type DemandeMutationResult = {
  error: { message: string } | null;
};

type PermanenceSupabaseClient = {
  from(table: "permanence_demandes"): {
    select(columns: "*"): {
      order(column: "created_at", options: { ascending: false }): PromiseLike<DemandeQueryResult>;
    };
    update(values: { statut: string }): {
      eq(column: "id", value: string): PromiseLike<DemandeMutationResult>;
    };
  };
};

// Table absente du schéma Supabase généré : typage limité aux opérations de cette page.
const permanenceSupabase = supabase as unknown as PermanenceSupabaseClient;

const labels: Record<string, string> = {
  nouvelle: "Nouvelle",
  a_recontacter: "À recontacter",
  confirmee: "Confirmée",
  traitee: "Traitée",
  annulee: "Annulée",
};

export default function AdminPermanenceDemandes() {
  const qc = useQueryClient();
  const { data = [], isLoading } = useQuery({
    queryKey: ["admin-permanence-demandes"],
    enabled: isSupabaseConfigured,
    queryFn: async () => {
      const { data, error } = await permanenceSupabase
        .from("permanence_demandes")
        .select("*")
        .order("created_at", { ascending: false });
      if (error) throw error;
      return data ?? [];
    },
  });

  const update = useMutation({
    mutationFn: async ({ id, statut }: { id: string; statut: string }) => {
      const { error } = await permanenceSupabase
        .from("permanence_demandes")
        .update({ statut })
        .eq("id", id);
      if (error) throw error;
    },
    onSuccess: () => {
      toast.success("Statut mis à jour");
      qc.invalidateQueries({ queryKey: ["admin-permanence-demandes"] });
    },
    onError: () => toast.error("Impossible de modifier le statut"),
  });

  return (
    <AdminAuthGuard allowedRoles={["admin"]}>
      <AdminLayout title="Demandes de permanences" breadcrumb={["Administration", "Permanences", "Demandes"]}>
        <div className="space-y-5">
          <div>
            <h1 className="text-2xl font-bold text-[#17243a]">Demandes de permanences</h1>
            <p className="text-sm text-slate-500">Demandes de rendez-vous reçues depuis le site public.</p>
          </div>
          {!isSupabaseConfigured ? (
            <p className="rounded-[13px] border border-[#e9edf2] bg-white p-6 text-center text-sm text-slate-500">
              Connexion Supabase non configurée dans cet environnement.
            </p>
          ) : isLoading ? (
            <p className="text-sm text-slate-500">Chargement…</p>
          ) : data.length === 0 ? (
            <p className="rounded-[13px] border border-dashed border-[#cfd7e3] bg-white p-8 text-center text-slate-500">
              Aucune demande pour le moment.
            </p>
          ) : (
            <div className="space-y-3">
              {data.map((d) => (
                <article key={d.id} className="rounded-[13px] border border-[#e9edf2] bg-white p-4">
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div>
                      <h2 className="font-bold text-[#17243a]">{d.prenom} {d.nom}</h2>
                      <p className="text-sm text-slate-500">{d.email}{d.telephone ? " · " + d.telephone : ""}</p>
                      <p className="text-sm text-slate-700">
                        {d.entreprise || "Entreprise non précisée"} · {new Date(d.date_souhaitee + "T12:00:00").toLocaleDateString("fr-FR")}
                      </p>
                    </div>
                    <Select value={d.statut} onValueChange={(statut) => update.mutate({ id: d.id, statut })}>
                      <SelectTrigger className="w-44">
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        {Object.entries(labels).map(([v, t]) => (
                          <SelectItem key={v} value={v}>{t}</SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </div>
                  <div className="mt-3 border-t border-[#e9edf2] pt-3">
                    <Badge variant="outline">{d.sujet}</Badge>
                    {d.message && <p className="mt-2 whitespace-pre-wrap text-sm text-slate-700">{d.message}</p>}
                    <p className="mt-2 text-xs text-slate-400">
                      Reçue le {new Date(d.created_at).toLocaleString("fr-FR")}
                    </p>
                  </div>
                </article>
              ))}
            </div>
          )}
        </div>
      </AdminLayout>
    </AdminAuthGuard>
  );
}
