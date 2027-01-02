import { useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { isSupabaseConfigured, supabase } from "@/integrations/supabase/client";
import { toast } from "sonner";
import {
  Newspaper,
  Plus,
  Search,
  RotateCcw,
  Trash2,
  Edit2,
  Eye,
  EyeOff,
  Send,
  ExternalLink,
  AlertCircle,
  CheckCircle2,
  FileEdit,
  Clock,
} from "lucide-react";
import { adminPath } from "@/lib/adminPath";
import {
  EDITORIAL_CATEGORY_LIST,
  estimateReadingMinutes,
  formatEditorialDate,
  getCategoryMeta,
} from "@/lib/editorial";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import AdminLayout, { AdminAuthGuard } from "@/components/admin/AdminLayout";
import type { Tables } from "@/integrations/supabase/types";

type Article = Tables<"articles">;
type StatusFilter = "all" | "published" | "draft";

export default function AdminActualites() {
  const queryClient = useQueryClient();
  const [search, setSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState<StatusFilter>("all");
  const [categoryFilter, setCategoryFilter] = useState<string>("all");
  const [articleToDelete, setArticleToDelete] = useState<Article | null>(null);

  const {
    data: articles = [],
    isLoading,
    isError,
    refetch,
  } = useQuery({
    queryKey: ["admin-articles"],
    enabled: isSupabaseConfigured,
    queryFn: async () => {
      const { data, error } = await supabase
        .from("articles")
        .select("*")
        .order("created_at", { ascending: false });
      if (error) throw error;
      return data || [];
    },
  });

  const togglePublishMutation = useMutation({
    mutationFn: async ({ id, is_published }: { id: string; is_published: boolean }) => {
      const nextPublished = !is_published;
      const { error } = await supabase
        .from("articles")
        .update({
          is_published: nextPublished,
          published: nextPublished,
          status: nextPublished ? ("publie" as const) : ("brouillon" as const),
          published_at: nextPublished ? new Date().toISOString() : null,
        } as never)
        .eq("id", id);
      if (error) throw error;
    },
    onSuccess: (_data, variables) => {
      void queryClient.invalidateQueries({ queryKey: ["admin-articles"] });
      toast.success(variables.is_published ? "Article repassé en brouillon" : "Article publié");
    },
    onError: () => toast.error("Erreur lors de la mise à jour du statut"),
  });

  const deleteMutation = useMutation({
    mutationFn: async (id: string) => {
      const { error } = await supabase.from("articles").delete().eq("id", id);
      if (error) throw error;
    },
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ["admin-articles"] });
      setArticleToDelete(null);
      toast.success("Article supprimé");
    },
    onError: () => toast.error("Erreur lors de la suppression"),
  });

  const notifyWhatsAppMutation = useMutation({
    mutationFn: async (id: string) => {
      const { data, error } = await supabase.functions.invoke("send-whatsapp", {
        body: { kind: "article", id },
      });
      if (error) throw error;
      return data as { sent?: number; failed?: number; total?: number } | null;
    },
    onSuccess: (data) => {
      toast.success(
        `WhatsApp : ${data?.sent ?? 0} envoyé(s), ${data?.failed ?? 0} échec(s) sur ${data?.total ?? 0} abonné(s)`,
      );
    },
    onError: () => toast.error("Erreur lors de la notification WhatsApp"),
  });

  const counts = useMemo(() => {
    const published = articles.filter((a) => a.is_published).length;
    return {
      total: articles.length,
      published,
      draft: articles.length - published,
    };
  }, [articles]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return articles.filter((a) => {
      const matchesSearch =
        q === "" ||
        a.title.toLowerCase().includes(q) ||
        (a.category || "").toLowerCase().includes(q) ||
        (a.excerpt || "").toLowerCase().includes(q);
      const matchesStatus =
        statusFilter === "all" ||
        (statusFilter === "published" ? a.is_published : !a.is_published);
      const matchesCategory = categoryFilter === "all" || a.category === categoryFilter;
      return matchesSearch && matchesStatus && matchesCategory;
    });
  }, [articles, search, statusFilter, categoryFilter]);

  const hasFilters = search.trim() !== "" || statusFilter !== "all" || categoryFilter !== "all";
  const resetFilters = () => {
    setSearch("");
    setStatusFilter("all");
    setCategoryFilter("all");
  };

  return (
    <AdminAuthGuard allowedRoles={["admin", "redacteur", "representant"]}>
      <AdminLayout title="Actualités" breadcrumb={["Administration", "Actualités"]}>
        {/* Header */}
        <div className="mb-6 flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex items-center gap-3">
            <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-red-100">
              <Newspaper className="h-5 w-5 text-red-600" />
            </div>
            <div>
              <h2 className="text-lg font-bold text-slate-900">Gestion des actualités et publications</h2>
              <p className="text-sm text-slate-500">
                {filtered.length} affiché{filtered.length > 1 ? "s" : ""} sur {counts.total} article
                {counts.total > 1 ? "s" : ""}
              </p>
            </div>
          </div>
          <Button asChild className="bg-red-600 text-white hover:bg-red-700">
            <Link to={adminPath("/actualites/nouveau")}>
              <Plus className="mr-2 h-4 w-4" />
              Nouvel article
            </Link>
          </Button>
        </div>

        {/* Summary KPI cards */}
        <div className="mb-6 grid gap-3 sm:grid-cols-3">
          <Card className="border-slate-200 shadow-sm">
            <CardContent className="flex items-center justify-between p-4">
              <div>
                <p className="text-xs font-medium text-slate-500">Total des articles</p>
                <p className="mt-1 text-2xl font-extrabold text-slate-900">{counts.total}</p>
              </div>
              <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-slate-100 text-slate-600">
                <Newspaper className="h-5 w-5" />
              </div>
            </CardContent>
          </Card>
          <Card className="border-slate-200 shadow-sm">
            <CardContent className="flex items-center justify-between p-4">
              <div>
                <p className="text-xs font-medium text-slate-500">Publiés</p>
                <p className="mt-1 text-2xl font-extrabold text-emerald-700">{counts.published}</p>
              </div>
              <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-emerald-50 text-emerald-700">
                <CheckCircle2 className="h-5 w-5" />
              </div>
            </CardContent>
          </Card>
          <Card className="border-slate-200 shadow-sm">
            <CardContent className="flex items-center justify-between p-4">
              <div>
                <p className="text-xs font-medium text-slate-500">Brouillons</p>
                <p className="mt-1 text-2xl font-extrabold text-amber-700">{counts.draft}</p>
              </div>
              <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-amber-50 text-amber-700">
                <FileEdit className="h-5 w-5" />
              </div>
            </CardContent>
          </Card>
        </div>

        {/* Filters */}
        <Card className="mb-6 border-slate-200 shadow-sm">
          <CardContent className="p-4">
            <div className="flex flex-col gap-3 lg:flex-row lg:items-center">
              <div className="relative flex-1">
                <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
                <Input
                  placeholder="Rechercher par titre, résumé ou catégorie…"
                  className="pl-10"
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  aria-label="Rechercher un article"
                />
              </div>

              <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
                <Select value={statusFilter} onValueChange={(v) => setStatusFilter(v as StatusFilter)}>
                  <SelectTrigger className="w-full sm:w-[160px]" aria-label="Filtrer par statut">
                    <SelectValue placeholder="Statut" />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="all">Tous les statuts</SelectItem>
                    <SelectItem value="published">Publiés</SelectItem>
                    <SelectItem value="draft">Brouillons</SelectItem>
                  </SelectContent>
                </Select>

                <Select value={categoryFilter} onValueChange={setCategoryFilter}>
                  <SelectTrigger className="w-full sm:w-[190px]" aria-label="Filtrer par catégorie">
                    <SelectValue placeholder="Catégorie" />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="all">Toutes les catégories</SelectItem>
                    {EDITORIAL_CATEGORY_LIST.map((cat) => (
                      <SelectItem key={cat.key} value={cat.key}>
                        {cat.label}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>

                {hasFilters && (
                  <Button variant="outline" size="sm" className="gap-2" onClick={resetFilters}>
                    <RotateCcw className="h-4 w-4" />
                    Réinitialiser
                  </Button>
                )}
              </div>
            </div>
          </CardContent>
        </Card>

        {/* Articles list */}
        <Card className="border-slate-200 shadow-sm">
          <CardHeader className="pb-3">
            <CardTitle className="text-base font-semibold text-slate-900">
              Articles ({filtered.length})
            </CardTitle>
          </CardHeader>
          <CardContent>
            {!isSupabaseConfigured ? (
              <div className="py-10 text-center text-slate-500">
                <Newspaper className="mx-auto mb-2 h-8 w-8 text-slate-300" />
                <p className="text-sm font-medium text-slate-700">Supabase non configuré</p>
                <p className="mt-1 text-xs">
                  Configurez les variables Supabase pour consulter et gérer les articles.
                </p>
              </div>
            ) : isLoading ? (
              <div className="space-y-3">
                {[1, 2, 3].map((i) => (
                  <div key={i} className="h-16 animate-pulse rounded-lg bg-slate-100" />
                ))}
              </div>
            ) : isError ? (
              <div className="py-10 text-center">
                <AlertCircle className="mx-auto mb-2 h-8 w-8 text-red-500" />
                <p className="text-sm font-semibold text-slate-900">Impossible de charger les articles</p>
                <Button variant="outline" size="sm" className="mt-4" onClick={() => void refetch()}>
                  <RotateCcw className="mr-2 h-4 w-4" /> Réessayer
                </Button>
              </div>
            ) : filtered.length === 0 ? (
              <div className="py-10 text-center text-slate-400">
                <Newspaper className="mx-auto mb-2 h-8 w-8 text-slate-300" />
                <p className="text-sm">
                  {hasFilters ? "Aucun article ne correspond aux filtres" : "Aucun article trouvé"}
                </p>
                {hasFilters && (
                  <Button variant="outline" size="sm" className="mt-4" onClick={resetFilters}>
                    <RotateCcw className="mr-2 h-4 w-4" /> Réinitialiser les filtres
                  </Button>
                )}
              </div>
            ) : (
              <div className="space-y-3">
                {filtered.map((article) => {
                  const cat = getCategoryMeta(article.category);
                  const dateLabel = formatEditorialDate(article.published_at || article.created_at);
                  const readingMinutes = estimateReadingMinutes(article.content);
                  return (
                    <div
                      key={article.id}
                      className="flex flex-col gap-3 rounded-xl border border-slate-100 p-4 transition-all hover:border-slate-200 hover:bg-slate-50 sm:flex-row sm:items-center sm:justify-between"
                    >
                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <p className="truncate text-sm font-semibold text-slate-900">
                            {article.title}
                          </p>
                          <span
                            className={`inline-flex shrink-0 items-center rounded-md px-2 py-0.5 text-[11px] font-semibold ${
                              article.is_published
                                ? "bg-emerald-100 text-emerald-800"
                                : "bg-amber-100 text-amber-800"
                            }`}
                          >
                            {article.is_published ? "Publié" : "Brouillon"}
                          </span>
                        </div>
                        <div className="mt-1.5 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-slate-500">
                          {dateLabel && <span>{dateLabel}</span>}
                          <span className="inline-flex items-center gap-1">
                            <Clock className="h-3 w-3" /> {readingMinutes} min
                          </span>
                          {cat && (
                            <Badge variant="secondary" className="px-2 py-0 text-[10px]">
                              {cat.label}
                            </Badge>
                          )}
                        </div>
                      </div>

                      <div className="flex shrink-0 flex-wrap items-center gap-1.5">
                        {article.is_published && article.slug && (
                          <Link
                            to={`/actualites/${article.slug}`}
                            className="inline-flex h-8 w-8 items-center justify-center rounded-lg text-slate-500 transition-colors hover:bg-teal-50 hover:text-teal-700"
                            title="Voir l’article publié"
                            aria-label="Voir l’article publié"
                          >
                            <ExternalLink className="h-4 w-4" />
                          </Link>
                        )}
                        <button
                          type="button"
                          onClick={() =>
                            togglePublishMutation.mutate({
                              id: article.id,
                              is_published: article.is_published,
                            })
                          }
                          disabled={togglePublishMutation.isPending}
                          className="inline-flex h-8 w-8 items-center justify-center rounded-lg text-slate-500 transition-colors hover:bg-slate-200/70 hover:text-slate-800 disabled:opacity-50"
                          title={article.is_published ? "Repasser en brouillon" : "Publier"}
                          aria-label={article.is_published ? "Repasser en brouillon" : "Publier"}
                        >
                          {article.is_published ? (
                            <EyeOff className="h-4 w-4" />
                          ) : (
                            <Eye className="h-4 w-4" />
                          )}
                        </button>
                        {article.is_published && (
                          <button
                            type="button"
                            onClick={() => notifyWhatsAppMutation.mutate(article.id)}
                            disabled={notifyWhatsAppMutation.isPending}
                            className="inline-flex h-8 w-8 items-center justify-center rounded-lg text-slate-500 transition-colors hover:bg-emerald-50 hover:text-emerald-700 disabled:opacity-50"
                            title="Notifier les abonnés WhatsApp"
                            aria-label="Notifier les abonnés WhatsApp"
                          >
                            <Send className="h-4 w-4" />
                          </button>
                        )}
                        <Link
                          to={adminPath(`/actualites/${article.id}/editer`)}
                          className="inline-flex h-8 w-8 items-center justify-center rounded-lg text-slate-500 transition-colors hover:bg-slate-200/70 hover:text-slate-800"
                          title="Éditer"
                          aria-label="Éditer"
                        >
                          <Edit2 className="h-4 w-4" />
                        </Link>
                        <button
                          type="button"
                          onClick={() => setArticleToDelete(article)}
                          className="inline-flex h-8 w-8 items-center justify-center rounded-lg text-slate-500 transition-colors hover:bg-red-50 hover:text-red-600"
                          title="Supprimer"
                          aria-label="Supprimer"
                        >
                          <Trash2 className="h-4 w-4" />
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </CardContent>
        </Card>

        <AlertDialog
          open={Boolean(articleToDelete)}
          onOpenChange={(open) => {
            if (!open && !deleteMutation.isPending) setArticleToDelete(null);
          }}
        >
          <AlertDialogContent>
            <AlertDialogHeader>
              <AlertDialogTitle>Supprimer cet article ?</AlertDialogTitle>
              <AlertDialogDescription>
                Cette action supprimera définitivement «&nbsp;{articleToDelete?.title}&nbsp;». Elle ne peut pas être annulée.
              </AlertDialogDescription>
            </AlertDialogHeader>
            <AlertDialogFooter>
              <AlertDialogCancel disabled={deleteMutation.isPending}>Annuler</AlertDialogCancel>
              <AlertDialogAction
                onClick={(e) => {
                  e.preventDefault();
                  if (articleToDelete) deleteMutation.mutate(articleToDelete.id);
                }}
                disabled={deleteMutation.isPending}
                className="bg-red-600 text-white hover:bg-red-700"
              >
                {deleteMutation.isPending ? "Suppression…" : "Supprimer"}
              </AlertDialogAction>
            </AlertDialogFooter>
          </AlertDialogContent>
        </AlertDialog>
      </AdminLayout>
    </AdminAuthGuard>
  );
}
