import { useCallback, useEffect, useMemo, useState } from "react";
import {
  Activity,
  CalendarDays,
  ClipboardList,
  FileText,
  Mail,
  MessageSquare,
  Newspaper,
  RefreshCw,
  Users,
  Vote,
} from "lucide-react";
import { Link } from "react-router-dom";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import AdminLayout, { AdminAuthGuard } from "@/components/admin/AdminLayout";
import { isSupabaseConfigured, supabase } from "@/integrations/supabase/client";
import { adminPath } from "@/lib/adminPath";

interface DashboardStats {
  activeMembers: number;
  activeAdhesions: number;
  publishedArticles: number;
  draftArticles: number;
  documents: number;
  unreadMessages: number;
  newsletterSubscribers: number;
  openReclamations: number;
  upcomingEvents: number;
  activeSurveys: number;
}

interface ActivityItem {
  id: string;
  type: string;
  title: string;
  description: string;
  created_at: string;
  href: string;
}

interface UpcomingEvent {
  id: string;
  title: string;
  start_date: string;
  event_type: string | null;
  location: string | null;
}

const emptyStats: DashboardStats = {
  activeMembers: 0,
  activeAdhesions: 0,
  publishedArticles: 0,
  draftArticles: 0,
  documents: 0,
  unreadMessages: 0,
  newsletterSubscribers: 0,
  openReclamations: 0,
  upcomingEvents: 0,
  activeSurveys: 0,
};

function formatTime(iso: string) {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "Date inconnue";
  const diff = Date.now() - date.getTime();
  const minutes = Math.floor(diff / 60000);
  if (minutes < 1) return "À l'instant";
  if (minutes < 60) return `Il y a ${minutes} min`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `Il y a ${hours}h`;
  const days = Math.floor(hours / 24);
  if (days < 7) return `Il y a ${days}j`;
  return date.toLocaleDateString("fr-FR", { day: "2-digit", month: "short", year: "numeric" });
}

function formatEventDate(iso: string) {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "Date à confirmer";
  return date.toLocaleDateString("fr-FR", {
    weekday: "short",
    day: "2-digit",
    month: "short",
    hour: "2-digit",
    minute: "2-digit",
  });
}

async function countFrom(query: PromiseLike<{ count: number | null; error: { message: string } | null }>) {
  try {
    const { count, error } = await query;
    if (error) return 0;
    return count ?? 0;
  } catch {
    return 0;
  }
}

async function fetchStats(): Promise<DashboardStats> {
  const now = new Date().toISOString();
  const [
    activeMembers,
    activeAdhesions,
    publishedArticles,
    draftArticles,
    documents,
    unreadMessages,
    newsletterSubscribers,
    openReclamations,
    upcomingEvents,
    activeSurveys,
  ] = await Promise.all([
    countFrom(supabase.from("profiles").select("*", { count: "exact", head: true }).eq("status", "actif")),
    countFrom(supabase.from("adhesions").select("*", { count: "exact", head: true }).eq("status", "validee")),
    countFrom(supabase.from("articles").select("*", { count: "exact", head: true }).eq("is_published", true)),
    countFrom(supabase.from("articles").select("*", { count: "exact", head: true }).neq("status", "publie")),
    countFrom(supabase.from("documents").select("*", { count: "exact", head: true })),
    countFrom(supabase.from("contact_messages").select("*", { count: "exact", head: true }).eq("status", "non-lu")),
    countFrom(supabase.from("newsletter_subscribers").select("*", { count: "exact", head: true }).eq("is_active", true)),
    countFrom(supabase.from("reclamations").select("*", { count: "exact", head: true }).in("status", ["nouveau", "en_cours"])),
    countFrom(supabase.from("events").select("*", { count: "exact", head: true }).gte("start_date", now)),
    countFrom(supabase.from("surveys").select("*", { count: "exact", head: true }).eq("is_active", true)),
  ]);

  return {
    activeMembers,
    activeAdhesions,
    publishedArticles,
    draftArticles,
    documents,
    unreadMessages,
    newsletterSubscribers,
    openReclamations,
    upcomingEvents,
    activeSurveys,
  };
}

async function fetchRecentActivity(): Promise<ActivityItem[]> {
  const [articles, messages, documents, events, surveys] = await Promise.all([
    supabase.from("articles").select("id, title, slug, created_at, published_at, is_published").order("created_at", { ascending: false }).limit(4),
    supabase.from("contact_messages").select("id, name, subject, created_at, status").order("created_at", { ascending: false }).limit(4),
    supabase.from("documents").select("id, title, created_at").order("created_at", { ascending: false }).limit(4),
    supabase.from("events").select("id, title, created_at, start_date").order("created_at", { ascending: false }).limit(3),
    supabase.from("surveys").select("id, title, created_at, is_active").order("created_at", { ascending: false }).limit(3),
  ]);

  const items: ActivityItem[] = [];

  if (!articles.error) {
    items.push(...(articles.data || []).map((item) => ({
      id: `article-${item.id}`,
      type: "Article",
      title: item.title || "Actualité sans titre",
      description: item.is_published ? "Article publié" : "Article en préparation",
      created_at: item.published_at || item.created_at,
      href: item.is_published && item.slug ? `/actualites/${item.slug}` : adminPath("/actualites"),
    })));
  }

  if (!messages.error) {
    items.push(...(messages.data || []).map((item) => ({
      id: `message-${item.id}`,
      type: "Message",
      title: item.subject || "Nouveau message",
      description: `${item.name || "Contact"} · ${item.status}`,
      created_at: item.created_at,
      href: adminPath("/messages"),
    })));
  }

  if (!documents.error) {
    items.push(...(documents.data || []).map((item) => ({
      id: `document-${item.id}`,
      type: "Document",
      title: item.title || "Document sans titre",
      description: "Document ajouté ou mis à jour",
      created_at: item.created_at,
      href: adminPath("/documents"),
    })));
  }

  if (!events.error) {
    items.push(...(events.data || []).map((item) => ({
      id: `event-${item.id}`,
      type: "Agenda",
      title: item.title || "Événement sans titre",
      description: `Événement prévu le ${formatEventDate(item.start_date)}`,
      created_at: item.created_at,
      href: "/agenda",
    })));
  }

  if (!surveys.error) {
    items.push(...(surveys.data || []).map((item) => ({
      id: `survey-${item.id}`,
      type: "Sondage",
      title: item.title || "Sondage sans titre",
      description: item.is_active ? "Sondage actif" : "Sondage archivé",
      created_at: item.created_at,
      href: adminPath("/sondages"),
    })));
  }

  return items
    .sort((a, b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime())
    .slice(0, 8);
}

async function fetchUpcomingEvents(): Promise<UpcomingEvent[]> {
  try {
    const { data, error } = await supabase
      .from("events")
      .select("id, title, start_date, event_type, location")
      .gte("start_date", new Date().toISOString())
      .order("start_date", { ascending: true })
      .limit(4);
    if (error) return [];
    return data || [];
  } catch {
    return [];
  }
}

const badgeColors: Record<string, string> = {
  Article: "bg-red-100 text-red-700",
  Message: "bg-blue-100 text-blue-700",
  Document: "bg-teal-100 text-teal-700",
  Agenda: "bg-purple-100 text-purple-700",
  Sondage: "bg-indigo-100 text-indigo-700",
};

export default function AdminDashboard() {
  const [stats, setStats] = useState<DashboardStats>(emptyStats);
  const [activity, setActivity] = useState<ActivityItem[]>([]);
  const [upcomingEvents, setUpcomingEvents] = useState<UpcomingEvent[]>([]);
  const [refreshing, setRefreshing] = useState(isSupabaseConfigured);
  const [lastRefresh, setLastRefresh] = useState(new Date());

  const refreshDashboard = useCallback(async () => {
    if (!isSupabaseConfigured) {
      setRefreshing(false);
      return;
    }
    setRefreshing(true);
    try {
      const [nextStats, nextActivity, nextEvents] = await Promise.all([
        fetchStats(),
        fetchRecentActivity(),
        fetchUpcomingEvents(),
      ]);
      setStats(nextStats);
      setActivity(nextActivity);
      setUpcomingEvents(nextEvents);
      setLastRefresh(new Date());
    } finally {
      setRefreshing(false);
    }
  }, []);

  useEffect(() => {
    if (!isSupabaseConfigured) return;
    const timer = window.setTimeout(() => { void refreshDashboard(); }, 0);
    return () => window.clearTimeout(timer);
  }, [refreshDashboard]);

  const statCards = useMemo(() => [
    { title: "Profils actifs", value: stats.activeMembers, detail: `${stats.activeAdhesions} adhésion(s) validée(s)`, icon: Users, color: "text-teal-700 bg-teal-50", href: adminPath("/adherents") },
    { title: "Articles publiés", value: stats.publishedArticles, detail: `${stats.draftArticles} brouillon(s) / en préparation`, icon: Newspaper, color: "text-rose-700 bg-rose-50", href: adminPath("/actualites") },
    { title: "Documents", value: stats.documents, detail: "Documents disponibles", icon: FileText, color: "text-cyan-700 bg-cyan-50", href: adminPath("/documents") },
    { title: "Messages non lus", value: stats.unreadMessages, detail: stats.unreadMessages === 0 ? "Aucun message à traiter" : "À traiter rapidement", icon: MessageSquare, color: "text-rose-700 bg-rose-50", href: adminPath("/messages") },
    { title: "Réclamations ouvertes", value: stats.openReclamations, detail: "Nouveau / en cours", icon: ClipboardList, color: "text-amber-700 bg-amber-50", href: adminPath("/reclamations") },
    { title: "Abonnés newsletter", value: stats.newsletterSubscribers, detail: "Abonnés actifs", icon: Mail, color: "text-sky-700 bg-sky-50", href: adminPath("/newsletter") },
    { title: "Événements à venir", value: stats.upcomingEvents, detail: "Agenda syndical", icon: CalendarDays, color: "text-violet-700 bg-violet-50", href: "/agenda" },
    { title: "Sondages actifs", value: stats.activeSurveys, detail: "Consultations en cours", icon: Vote, color: "text-indigo-700 bg-indigo-50", href: adminPath("/sondages") },
  ], [stats]);

  return (
    <AdminAuthGuard allowedRoles={["admin"]}>
      <AdminLayout title="Tableau de bord" breadcrumb={["Administration", "Tableau de bord"]}>
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between mb-5">
          <div>
            <p className="text-xs font-medium text-slate-500">
              Dernière mise à jour : {lastRefresh.toLocaleTimeString("fr-FR", { hour: "2-digit", minute: "2-digit" })}
            </p>
            <p className="text-sm text-slate-500 mt-1">
              Données issues de Supabase : articles, documents, messages, adhérents, newsletter, agenda et sondages.
            </p>
          </div>
          <Button variant="outline" size="sm" className="h-9 gap-2 rounded-lg border-slate-200 bg-white px-3 text-xs shadow-sm hover:bg-slate-50" onClick={refreshDashboard} disabled={refreshing}>
            <RefreshCw className={`w-3.5 h-3.5 ${refreshing ? "animate-spin" : ""}`} />
            {refreshing ? "Chargement…" : "Actualiser"}
          </Button>
        </div>

        <div className="mb-7 grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
          {statCards.map((stat) => (
            <Link key={stat.title} to={stat.href}>
              <Card className="group h-full cursor-pointer rounded-[13px] border-[#e9edf2] bg-white shadow-none transition-colors hover:border-[#cfd7e3]">
                <CardContent className="p-5">
                  <div className="mb-4 flex items-center justify-between">
                    <div className={`flex h-10 w-10 items-center justify-center rounded-xl ${stat.color}`}>
                      <stat.icon className="w-5 h-5" />
                    </div>
                    <span className="text-slate-300 transition-colors group-hover:text-[#0e756f]"><Activity className="h-4 w-4" /></span>
                  </div>
                  <p className="text-2xl font-bold tracking-tight text-[#17243a] tabular-nums">{stat.value.toLocaleString("fr-FR")}</p>
                  <p className="mt-0.5 text-xs font-semibold text-slate-600">{stat.title}</p>
                  <p className="mt-2 line-clamp-1 text-[11px] text-slate-400">{stat.detail}</p>
                </CardContent>
              </Card>
            </Link>
          ))}
        </div>

        <div className="grid grid-cols-1 gap-5 xl:grid-cols-3">
          <Card className="rounded-[13px] border-[#e9edf2] bg-white shadow-none xl:col-span-2">
            <CardHeader className="pb-3">
              <CardTitle className="flex items-center gap-2 text-base font-semibold text-[#17243a]">
                <Activity className="w-4 h-4 text-[#0e756f]" />
                Activité récente
              </CardTitle>
            </CardHeader>
            <CardContent className="space-y-2">
              {activity.length === 0 ? (
                <div className="flex flex-col items-center justify-center py-12 text-slate-400">
                  <Activity className="w-8 h-8 mb-2" />
                  <p className="text-sm">Aucune activité récente disponible.</p>
                </div>
              ) : (
                activity.map((item) => (
                  <Link key={item.id} to={item.href} className="flex items-start gap-3 rounded-xl border border-transparent p-3 transition-colors hover:border-[#e9edf2] hover:bg-[#f8fafc]">
                    <div className={`px-2 py-0.5 rounded-full text-[10px] font-semibold uppercase flex-shrink-0 mt-0.5 ${badgeColors[item.type] || "bg-slate-100 text-slate-700"}`}>
                      {item.type}
                    </div>
                    <div className="flex-1 min-w-0">
                      <p className="text-sm text-slate-800 font-medium leading-snug line-clamp-1">{item.title}</p>
                      <p className="text-xs text-slate-500 mt-0.5 line-clamp-1">{item.description}</p>
                      <p className="text-xs text-slate-400 mt-1">{formatTime(item.created_at)}</p>
                    </div>
                  </Link>
                ))
              )}
            </CardContent>
          </Card>

          <div className="space-y-4">
            <Card className="rounded-[13px] border-[#e9edf2] bg-white shadow-none">
              <CardHeader className="pb-3">
                <CardTitle className="flex items-center gap-2 text-base font-semibold text-[#17243a]">
                  <CalendarDays className="w-4 h-4 text-[#0e756f]" />
                  Prochains événements
                </CardTitle>
              </CardHeader>
              <CardContent className="space-y-3">
                {upcomingEvents.length === 0 ? (
                  <p className="text-sm text-slate-500 py-4">Aucun événement à venir.</p>
                ) : (
                  upcomingEvents.map((event) => (
                    <Link key={event.id} to="/agenda" className="block rounded-xl border border-[#e9edf2] p-3 transition-colors hover:border-[#0e756f]/30 hover:bg-[#f0f9f8]">
                      <p className="text-sm font-semibold text-[#17243a] line-clamp-1">{event.title}</p>
                      <p className="text-xs text-[#0e756f] font-medium mt-1">{formatEventDate(event.start_date)}</p>
                      <p className="text-xs text-slate-400 mt-1 line-clamp-1">{event.location || event.event_type || "Agenda"}</p>
                    </Link>
                  ))
                )}
              </CardContent>
            </Card>

            <Card className="rounded-[13px] border-[#e9edf2] bg-white shadow-none">
              <CardHeader className="pb-3">
                <CardTitle className="text-base font-semibold text-[#17243a]">Actions rapides</CardTitle>
              </CardHeader>
              <CardContent className="space-y-2">
                {[
                  { label: "Nouvel article", href: adminPath("/actualites/nouveau"), color: "bg-[#dc2626] text-white hover:bg-[#b91c1c]" },
                  { label: "Ajouter un document", href: adminPath("/documents"), color: "bg-[#0e756f] text-white hover:bg-[#0b5e59]" },
                  { label: "Réclamations", href: adminPath("/reclamations"), color: "border border-[#e2e8f0] bg-white text-[#17243a] hover:bg-[#f8fafc]" },
                  { label: "Newsletter", href: adminPath("/newsletter"), color: "border border-[#e2e8f0] bg-white text-[#17243a] hover:bg-[#f8fafc]" },
                  { label: "Paramètres", href: adminPath("/parametres"), color: "border border-[#e2e8f0] bg-white text-[#17243a] hover:bg-[#f8fafc]" },
                ].map((action) => (
                  <Link key={action.label} to={action.href} className={`block w-full text-center text-sm font-semibold py-2.5 rounded-lg transition-colors ${action.color}`}>
                    {action.label}
                  </Link>
                ))}
              </CardContent>
            </Card>
          </div>
        </div>
      </AdminLayout>
    </AdminAuthGuard>
  );
}
