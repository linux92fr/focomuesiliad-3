import { useState, useEffect, useCallback } from "react";
import { Link } from "react-router-dom";
import { isSupabaseConfigured, supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/hooks/useAuth";
import { PageBreadcrumb } from "@/components/PageBreadcrumb";
import { PortalPageHero } from "@/components/PortalPageHero";
import { PersonalSpaceNav } from "@/components/PersonalSpaceNav";
import AuthModal from "@/components/AuthModal";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Input } from "@/components/ui/input";
import { Checkbox } from "@/components/ui/checkbox";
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
import {
  Bell,
  Check,
  CheckCheck,
  Loader2,
  Search,
  Filter,
  ChevronLeft,
  ChevronRight,
  Trash2,
  Archive,
  ArchiveRestore,
  ExternalLink,
  BellOff,
  Lock,
  RotateCcw,
  AlertCircle,
} from "lucide-react";
import { format } from "date-fns";
import { fr } from "date-fns/locale";
import { toast } from "sonner";

interface Notification {
  id: string;
  title: string;
  message: string;
  type: string;
  is_read: boolean;
  archived: boolean;
  link: string | null;
  created_at: string;
}

const ITEMS_PER_PAGE = 15;

const typeConfig: Record<string, { label: string; className: string }> = {
  article: { label: "Article", className: "bg-red-100 text-red-800" },
  formation: { label: "Formation", className: "bg-emerald-100 text-emerald-800" },
  action: { label: "Action", className: "bg-teal-100 text-teal-800" },
  info: { label: "Info", className: "bg-slate-100 text-slate-700" },
};

const sanitizeSearchTerm = (value: string) =>
  value.trim().replace(/[,()*%\\]/g, " ").replace(/\s+/g, " ");

const Notifications = () => {
  const { user, loading: authLoading } = useAuth();
  const [authOpen, setAuthOpen] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState(false);
  const [notifications, setNotifications] = useState<Notification[]>([]);
  const [totalCount, setTotalCount] = useState(0);
  const [currentPage, setCurrentPage] = useState(1);
  const [filterType, setFilterType] = useState("all");
  const [filterRead, setFilterRead] = useState("all");
  const [filterArchived, setFilterArchived] = useState("active");
  const [searchQuery, setSearchQuery] = useState("");
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [actionLoading, setActionLoading] = useState(false);
  const [deleteConfirm, setDeleteConfirm] = useState<{ open: boolean; ids: string[] }>({ open: false, ids: [] });

  const fetchNotifications = useCallback(async () => {
    if (!isSupabaseConfigured || !user) return;
    setLoading(true);
    setError(false);
    try {
      let query = supabase
        .from("notifications")
        .select("*", { count: "exact" })
        .eq("user_id", user.id)
        .order("created_at", { ascending: false });

      if (filterType !== "all") query = query.eq("type", filterType);
      if (filterRead === "read") query = query.eq("is_read", true);
      else if (filterRead === "unread") query = query.eq("is_read", false);
      if (filterArchived === "active") query = query.eq("archived", false);
      else if (filterArchived === "archived") query = query.eq("archived", true);

      const safeTerm = sanitizeSearchTerm(searchQuery);
      if (safeTerm) {
        query = query.or(`title.ilike.%${safeTerm}%,message.ilike.%${safeTerm}%`);
      }

      const from = (currentPage - 1) * ITEMS_PER_PAGE;
      query = query.range(from, from + ITEMS_PER_PAGE - 1);

      const { data, count, error: queryError } = await query;
      if (queryError) throw queryError;
      setNotifications((data as Notification[]) || []);
      setTotalCount(count || 0);
      setSelectedIds(new Set());
    } catch (err) {
      console.error("Erreur chargement notifications:", err);
      setError(true);
    } finally {
      setLoading(false);
    }
  }, [user, currentPage, filterType, filterRead, filterArchived, searchQuery]);

  useEffect(() => {
    if (!isSupabaseConfigured || !user) return;
    const timer = window.setTimeout(() => {
      void fetchNotifications();
    }, 0);
    return () => window.clearTimeout(timer);
  }, [user, fetchNotifications]);

  const markAsRead = async (id: string) => {
    const { error: updateError } = await supabase.from("notifications").update({ is_read: true }).eq("id", id);
    if (updateError) {
      toast.error("Impossible de marquer la notification comme lue");
      return;
    }
    setNotifications((prev) => prev.map((n) => (n.id === id ? { ...n, is_read: true } : n)));
  };

  const toggleArchive = async (id: string, archived: boolean) => {
    const { error: updateError } = await supabase.from("notifications").update({ archived: !archived }).eq("id", id);
    if (updateError) {
      toast.error("Impossible de modifier l’archivage");
      return;
    }
    toast.success(archived ? "Notification désarchivée" : "Notification archivée");
    void fetchNotifications();
  };

  const bulkMarkRead = async () => {
    if (!selectedIds.size) return;
    setActionLoading(true);
    const { error: updateError } = await supabase
      .from("notifications")
      .update({ is_read: true })
      .in("id", [...selectedIds]);
    setActionLoading(false);
    if (updateError) {
      toast.error("Impossible de mettre à jour la sélection");
      return;
    }
    toast.success(`${selectedIds.size} notification(s) marquée(s) comme lues`);
    void fetchNotifications();
  };

  const bulkArchive = async (archive: boolean) => {
    if (!selectedIds.size) return;
    setActionLoading(true);
    const { error: updateError } = await supabase
      .from("notifications")
      .update({ archived: archive })
      .in("id", [...selectedIds]);
    setActionLoading(false);
    if (updateError) {
      toast.error("Impossible de modifier la sélection");
      return;
    }
    toast.success(archive ? "Notifications archivées" : "Notifications désarchivées");
    void fetchNotifications();
  };

  const bulkDelete = async () => {
    setActionLoading(true);
    const { error: deleteError } = await supabase
      .from("notifications")
      .delete()
      .in("id", [...deleteConfirm.ids]);
    setActionLoading(false);
    if (deleteError) {
      toast.error("Impossible de supprimer la sélection");
      return;
    }
    toast.success(`${deleteConfirm.ids.length} notification(s) supprimée(s)`);
    setDeleteConfirm({ open: false, ids: [] });
    void fetchNotifications();
  };

  const markAllAsRead = async () => {
    if (!user) return;
    setActionLoading(true);
    const { error: updateError } = await supabase
      .from("notifications")
      .update({ is_read: true })
      .eq("user_id", user.id)
      .eq("is_read", false);
    setActionLoading(false);
    if (updateError) {
      toast.error("Impossible de tout marquer comme lu");
      return;
    }
    toast.success("Toutes les notifications ont été marquées comme lues");
    void fetchNotifications();
  };

  const toggleSelect = (id: string) => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const toggleSelectAll = () => {
    if (selectedIds.size === notifications.length) setSelectedIds(new Set());
    else setSelectedIds(new Set(notifications.map((n) => n.id)));
  };

  const resetFilters = () => {
    setSearchQuery("");
    setFilterType("all");
    setFilterRead("all");
    setFilterArchived("active");
    setCurrentPage(1);
  };

  const hasCustomFilters =
    searchQuery.trim() !== "" ||
    filterType !== "all" ||
    filterRead !== "all" ||
    filterArchived !== "active";

  const totalPages = Math.ceil(totalCount / ITEMS_PER_PAGE);
  const unreadCount = notifications.filter((n) => !n.is_read).length;

  if (authLoading) {
    return (
      <main className="flex min-h-[60vh] items-center justify-center bg-slate-50 p-6">
        <div className="flex items-center gap-3 rounded-2xl border border-slate-200 bg-white px-5 py-4 text-sm font-medium text-slate-500 shadow-sm">
          <Loader2 className="h-5 w-5 animate-spin text-red-600" />
          Chargement de vos notifications…
        </div>
      </main>
    );
  }

  if (!user) {
    return (
      <main className="min-h-screen overflow-x-hidden bg-slate-50 p-3 sm:p-4 lg:p-8">
        <div className="mx-auto w-full max-w-[1200px] space-y-6">
          <PageBreadcrumb steps={[{ label: "Notifications" }]} />
          <PersonalSpaceNav />
          <PortalPageHero
            eyebrow="Espace adhérent"
            title="Vos alertes et suivis en un coup d’œil."
            description="Connectez-vous pour consulter vos notifications sur vos demandes, actualités et formations."
            icon={Bell}
          />
          <section className="rounded-3xl border border-slate-200/80 bg-white p-7 text-center shadow-sm sm:p-10">
            <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-2xl bg-slate-100 text-slate-500">
              <Lock className="h-7 w-7" />
            </div>
            <h2 className="mt-5 text-xl font-extrabold text-slate-900">
              {!isSupabaseConfigured ? "Notifications non connectées" : "Connexion requise"}
            </h2>
            <p className="mx-auto mt-2 max-w-md text-sm leading-relaxed text-slate-500">
              {!isSupabaseConfigured
                ? "Configurez les variables Supabase dans cet environnement pour afficher vos notifications."
                : "Connectez-vous à votre espace adhérent pour consulter et gérer vos notifications."}
            </p>
            {isSupabaseConfigured && (
              <Button onClick={() => setAuthOpen(true)} className="mt-6 bg-red-600 text-white hover:bg-red-700">
                Se connecter <ChevronRight className="ml-1 h-4 w-4" />
              </Button>
            )}
          </section>
        </div>
        <AuthModal open={authOpen} onOpenChange={setAuthOpen} />
      </main>
    );
  }

  return (
    <main className="min-h-screen overflow-x-hidden bg-slate-50 p-3 sm:p-4 lg:p-8">
      <div className="mx-auto w-full max-w-[1400px] space-y-6">
        <PageBreadcrumb steps={[{ label: "Notifications" }]} />
        <PersonalSpaceNav />

        <PortalPageHero
          eyebrow="Espace adhérent"
          title="Vos notifications FO COM."
          description="Suivez les mises à jour de vos demandes, les nouvelles publications et les informations importantes."
          icon={Bell}
          actions={
            <Button
              variant="outline"
              onClick={() => void markAllAsRead()}
              disabled={actionLoading || unreadCount === 0}
              className="rounded-xl border-white/25 bg-white/10 font-semibold text-white hover:bg-white/20 hover:text-white"
            >
              <CheckCheck className="mr-2 h-4 w-4" />
              Tout marquer lu
            </Button>
          }
          aside={
            <>
              <div className="rounded-2xl border border-white/10 bg-white/[0.08] p-4 backdrop-blur-sm">
                <p className="text-[10px] font-bold uppercase tracking-[0.14em] text-white/55">Total affiché</p>
                <p className="mt-1 text-3xl font-black tabular-nums text-teal-300">{totalCount}</p>
                <p className="mt-1 text-xs text-white/60">notification{totalCount > 1 ? "s" : ""}</p>
              </div>
              <div className="rounded-2xl border border-white/10 bg-white/[0.08] p-4 backdrop-blur-sm">
                <p className="text-[10px] font-bold uppercase tracking-[0.14em] text-white/55">Non lues (page)</p>
                <p className="mt-1 text-3xl font-black tabular-nums text-red-300">{unreadCount}</p>
                <p className="mt-1 text-xs text-white/60">à consulter</p>
              </div>
            </>
          }
        />

        {/* Filters */}
        <Card className="rounded-3xl border-slate-200/80 shadow-sm">
          <CardContent className="p-4 sm:p-5">
            <div className="flex flex-col gap-3 lg:flex-row lg:items-center">
              <div className="relative flex-1">
                <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
                <Input
                  placeholder="Rechercher dans vos notifications…"
                  value={searchQuery}
                  onChange={(e) => {
                    setSearchQuery(e.target.value);
                    setCurrentPage(1);
                  }}
                  className="pl-10"
                  aria-label="Rechercher dans vos notifications"
                />
              </div>
              <div className="flex flex-wrap gap-2">
                <Select
                  value={filterArchived}
                  onValueChange={(v) => {
                    setFilterArchived(v);
                    setCurrentPage(1);
                  }}
                >
                  <SelectTrigger className="w-[140px]" aria-label="Filtrer par archivage">
                    <Archive className="mr-2 h-4 w-4" />
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent className="bg-popover">
                    <SelectItem value="active">Actives</SelectItem>
                    <SelectItem value="archived">Archivées</SelectItem>
                    <SelectItem value="all">Toutes</SelectItem>
                  </SelectContent>
                </Select>
                <Select
                  value={filterType}
                  onValueChange={(v) => {
                    setFilterType(v);
                    setCurrentPage(1);
                  }}
                >
                  <SelectTrigger className="w-[140px]" aria-label="Filtrer par type">
                    <Filter className="mr-2 h-4 w-4" />
                    <SelectValue placeholder="Type" />
                  </SelectTrigger>
                  <SelectContent className="bg-popover">
                    <SelectItem value="all">Tous types</SelectItem>
                    <SelectItem value="article">Articles</SelectItem>
                    <SelectItem value="formation">Formations</SelectItem>
                    <SelectItem value="action">Actions</SelectItem>
                    <SelectItem value="info">Infos</SelectItem>
                  </SelectContent>
                </Select>
                <Select
                  value={filterRead}
                  onValueChange={(v) => {
                    setFilterRead(v);
                    setCurrentPage(1);
                  }}
                >
                  <SelectTrigger className="w-[130px]" aria-label="Filtrer par lecture">
                    <SelectValue placeholder="Statut" />
                  </SelectTrigger>
                  <SelectContent className="bg-popover">
                    <SelectItem value="all">Toutes</SelectItem>
                    <SelectItem value="unread">Non lues</SelectItem>
                    <SelectItem value="read">Lues</SelectItem>
                  </SelectContent>
                </Select>
                {hasCustomFilters && (
                  <Button variant="outline" size="sm" onClick={resetFilters} className="gap-1.5">
                    <RotateCcw className="h-3.5 w-3.5" />
                    Réinitialiser
                  </Button>
                )}
              </div>
            </div>
          </CardContent>
        </Card>

        {/* Bulk action bar */}
        {notifications.length > 0 && (
          <div className="flex flex-wrap items-center gap-3 px-1">
            <Checkbox
              checked={selectedIds.size === notifications.length && notifications.length > 0}
              onCheckedChange={toggleSelectAll}
              aria-label="Tout sélectionner"
            />
            <span className="text-sm text-slate-500">
              {selectedIds.size > 0 ? `${selectedIds.size} sélectionnée(s)` : "Tout sélectionner"}
            </span>
            {selectedIds.size > 0 && (
              <div className="ml-auto flex flex-wrap gap-2">
                <Button size="sm" variant="outline" onClick={() => void bulkMarkRead()} disabled={actionLoading}>
                  <Check className="mr-1 h-4 w-4" /> Marquer lues
                </Button>
                <Button
                  size="sm"
                  variant="outline"
                  onClick={() => void bulkArchive(filterArchived !== "archived")}
                  disabled={actionLoading}
                >
                  {filterArchived === "archived" ? (
                    <>
                      <ArchiveRestore className="mr-1 h-4 w-4" /> Désarchiver
                    </>
                  ) : (
                    <>
                      <Archive className="mr-1 h-4 w-4" /> Archiver
                    </>
                  )}
                </Button>
                <Button
                  size="sm"
                  variant="destructive"
                  onClick={() => setDeleteConfirm({ open: true, ids: [...selectedIds] })}
                  disabled={actionLoading}
                >
                  <Trash2 className="mr-1 h-4 w-4" /> Supprimer
                </Button>
              </div>
            )}
          </div>
        )}

        {/* List */}
        <div className="space-y-2.5">
          {loading ? (
            <div className="space-y-2.5">
              {[1, 2, 3].map((i) => (
                <div key={i} className="h-24 animate-pulse rounded-2xl border border-slate-200 bg-white" />
              ))}
            </div>
          ) : error ? (
            <Card className="rounded-3xl border-red-200 bg-white">
              <CardContent className="py-14 text-center">
                <AlertCircle className="mx-auto mb-3 h-10 w-10 text-red-500" />
                <p className="font-bold text-slate-900">Impossible de charger vos notifications</p>
                <Button onClick={() => void fetchNotifications()} className="mt-4 bg-red-600 text-white hover:bg-red-700">
                  <RotateCcw className="mr-2 h-4 w-4" /> Réessayer
                </Button>
              </CardContent>
            </Card>
          ) : notifications.length === 0 ? (
            <Card className="rounded-3xl border-slate-200/80 bg-white">
              <CardContent className="py-16 text-center">
                <BellOff className="mx-auto mb-4 h-12 w-12 text-slate-300" />
                <p className="font-semibold text-slate-700">Aucune notification</p>
                <p className="mt-1 text-sm text-slate-500">
                  {hasCustomFilters ? "Modifiez vos filtres ou réinitialisez la recherche." : "Vous êtes à jour."}
                </p>
                {hasCustomFilters && (
                  <Button variant="outline" size="sm" onClick={resetFilters} className="mt-4">
                    <RotateCcw className="mr-2 h-4 w-4" /> Réinitialiser les filtres
                  </Button>
                )}
              </CardContent>
            </Card>
          ) : (
            notifications.map((notif) => (
              <Card
                key={notif.id}
                className={`rounded-2xl border-slate-200/80 bg-white transition-all hover:shadow-sm ${
                  !notif.is_read ? "border-l-4 border-l-red-600 bg-red-50/20" : ""
                } ${notif.archived ? "opacity-65" : ""}`}
              >
                <CardContent className="px-4 py-3.5 sm:px-5">
                  <div className="flex items-start gap-3">
                    <Checkbox
                      checked={selectedIds.has(notif.id)}
                      onCheckedChange={() => toggleSelect(notif.id)}
                      className="mt-1 shrink-0"
                      aria-label={`Sélectionner ${notif.title}`}
                    />
                    <div className="min-w-0 flex-1">
                      <div className="mb-1 flex flex-wrap items-center gap-2">
                        <Badge className={typeConfig[notif.type]?.className || "bg-slate-100 text-slate-700"}>
                          {typeConfig[notif.type]?.label || notif.type}
                        </Badge>
                        {!notif.is_read && (
                          <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-red-600">
                            <span className="h-2 w-2 rounded-full bg-red-600" /> Non lue
                          </span>
                        )}
                        {notif.archived && (
                          <Badge variant="outline" className="text-xs">
                            Archivée
                          </Badge>
                        )}
                      </div>
                      <p className={`text-sm ${!notif.is_read ? "font-bold text-slate-900" : "font-medium text-slate-600"}`}>
                        {notif.title}
                      </p>
                      <p className="mt-0.5 line-clamp-2 text-sm text-slate-500">{notif.message}</p>
                      <p className="mt-1.5 text-xs text-slate-400">
                        {format(new Date(notif.created_at), "d MMMM yyyy 'à' HH:mm", { locale: fr })}
                      </p>
                    </div>
                    <div className="flex shrink-0 items-center gap-1">
                      {notif.link && (
                        <Button variant="ghost" size="icon" className="h-8 w-8" asChild title="Ouvrir">
                          <Link to={notif.link} onClick={() => !notif.is_read && void markAsRead(notif.id)}>
                            <ExternalLink className="h-4 w-4" />
                          </Link>
                        </Button>
                      )}
                      {!notif.is_read && (
                        <Button
                          variant="ghost"
                          size="icon"
                          className="h-8 w-8 text-teal-700 hover:bg-teal-50 hover:text-teal-800"
                          onClick={() => void markAsRead(notif.id)}
                          title="Marquer lu"
                          aria-label="Marquer lu"
                        >
                          <Check className="h-4 w-4" />
                        </Button>
                      )}
                      <Button
                        variant="ghost"
                        size="icon"
                        className="h-8 w-8"
                        onClick={() => void toggleArchive(notif.id, notif.archived)}
                        title={notif.archived ? "Désarchiver" : "Archiver"}
                        aria-label={notif.archived ? "Désarchiver" : "Archiver"}
                      >
                        {notif.archived ? <ArchiveRestore className="h-4 w-4" /> : <Archive className="h-4 w-4" />}
                      </Button>
                      <Button
                        variant="ghost"
                        size="icon"
                        className="h-8 w-8 text-red-600 hover:bg-red-50 hover:text-red-700"
                        onClick={() => setDeleteConfirm({ open: true, ids: [notif.id] })}
                        title="Supprimer"
                        aria-label="Supprimer"
                      >
                        <Trash2 className="h-4 w-4" />
                      </Button>
                    </div>
                  </div>
                </CardContent>
              </Card>
            ))
          )}
        </div>

        {/* Pagination */}
        {totalPages > 1 && (
          <div className="flex items-center justify-between pt-2">
            <p className="text-sm text-slate-500">
              Page {currentPage} / {totalPages}
            </p>
            <div className="flex gap-2">
              <Button
                variant="outline"
                size="sm"
                onClick={() => setCurrentPage((p) => Math.max(1, p - 1))}
                disabled={currentPage === 1}
              >
                <ChevronLeft className="mr-1 h-4 w-4" /> Précédent
              </Button>
              <Button
                variant="outline"
                size="sm"
                onClick={() => setCurrentPage((p) => Math.min(totalPages, p + 1))}
                disabled={currentPage === totalPages}
              >
                Suivant <ChevronRight className="ml-1 h-4 w-4" />
              </Button>
            </div>
          </div>
        )}
      </div>

      {/* Delete confirm */}
      <AlertDialog open={deleteConfirm.open} onOpenChange={(open) => !open && setDeleteConfirm({ open: false, ids: [] })}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>
              Supprimer {deleteConfirm.ids.length > 1 ? `ces ${deleteConfirm.ids.length} notifications` : "cette notification"} ?
            </AlertDialogTitle>
            <AlertDialogDescription>Cette action est irréversible.</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Annuler</AlertDialogCancel>
            <AlertDialogAction
              onClick={() => void bulkDelete()}
              className="bg-red-600 text-white hover:bg-red-700"
              disabled={actionLoading}
            >
              {actionLoading ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : null}
              Supprimer
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </main>
  );
};

export default Notifications;