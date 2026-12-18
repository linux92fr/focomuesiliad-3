import { useEffect, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  Award,
  Bell,
  Calendar,
  CheckCircle2,
  ChevronRight,
  ClipboardList,
  Download,
  Eye,
  FileText,
  FolderOpen,
  Handshake,
  Heart,
  HelpCircle,
  Lock,
  Mail,
  Megaphone,
  MessageSquare,
  Newspaper,
  PenLine,
  Phone,
  Scale,
  Send,
  Shield,
  Sparkles,
  Trophy,
  UserPlus,
  Users,
} from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { PLAY_STORE_URL, PLAY_STORE_BADGE_URL } from "@/lib/play-store";
import CampaignBanners from "@/components/CampaignBanners";
import CampaignPopup from "@/components/CampaignPopup";
import AppPlayStoreCard from "@/components/AppPlayStoreCard";
import AppLaunchPopup from "@/components/AppLaunchPopup";
import "./home-editorial.css";

const HERO_IMAGE = "https://d2xsxph8kpxj0f.cloudfront.net/310519663612648040/CNuRjrgGqWcQ7xt7rtMbHT/hero-banner-VHxfVX6tjRfujGise9ibwf.webp";

const DEFAULT_HERO_TITLE = "Informer. Défendre. Agir ensemble.";
const DEFAULT_HERO_SUBTITLE = "FO COM UES ILIAD accompagne les salariés du groupe : droits, adhésion, demandes, documents utiles et actualités sociales.";

type LatestArticle = {
  id: string;
  title: string | null;
  slug: string | null;
  excerpt: string | null;
  content: string | null;
  category: string | null;
  published_at: string | null;
  created_at: string | null;
};

type UpcomingEvent = {
  id: string;
  title: string;
  description: string | null;
  location: string | null;
  start_date: string;
  end_date: string | null;
  all_day: boolean;
  event_type: string | null;
};

const categoryLabels: Record<string, string> = {
  actualite: "Actualité",
  communique: "Communiqué",
  evenement: "Événement",
  victoire: "Victoire syndicale",
};

const stripHtml = (html: string) => html.replace(/<[^>]*>/g, " ").replace(/\s+/g, " ").trim();
const formatDate = (dateString: string | null) => {
  if (!dateString) return "";
  return new Date(dateString).toLocaleDateString("fr-FR", { day: "numeric", month: "short", year: "numeric" });
};
const parisDateKey = (date: Date) =>
  new Intl.DateTimeFormat("en-CA", {
    timeZone: "Europe/Paris",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(date);

const parisStartOfDayIso = (date: Date) => {
  const dateParts = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Europe/Paris",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(date);
  const part = (type: string) => dateParts.find((item) => item.type === type)?.value || "";
  const year = Number(part("year"));
  const month = Number(part("month"));
  const day = Number(part("day"));
  const utcMidnight = Date.UTC(year, month - 1, day);
  const parisParts = new Intl.DateTimeFormat("en-GB", {
    timeZone: "Europe/Paris",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hourCycle: "h23",
  }).formatToParts(new Date(utcMidnight));
  const value = (type: string) => Number(parisParts.find((item) => item.type === type)?.value || 0);
  const parisWallTimeAsUtc = Date.UTC(
    value("year"),
    value("month") - 1,
    value("day"),
    value("hour"),
    value("minute"),
    value("second")
  );
  return new Date(utcMidnight - (parisWallTimeAsUtc - utcMidnight)).toISOString();
};

const formatParisDate = (date: Date, withTime = false) =>
  new Intl.DateTimeFormat("fr-FR", {
    timeZone: "Europe/Paris",
    weekday: "short",
    day: "numeric",
    month: "short",
    ...(withTime ? { hour: "2-digit", minute: "2-digit" } : {}),
  }).format(date);

const formatEventDate = (event: UpcomingEvent) => {
  const start = new Date(event.start_date);
  const end = event.end_date ? new Date(event.end_date) : null;

  if (event.all_day) {
    const startLabel = formatParisDate(start);
    if (!end || parisDateKey(start) === parisDateKey(end)) return startLabel;
    return `${startLabel} – ${formatParisDate(end)}`;
  }

  const startLabel = formatParisDate(start, true);
  if (!end) return startLabel;
  const endLabel = parisDateKey(start) === parisDateKey(end)
    ? new Intl.DateTimeFormat("fr-FR", { timeZone: "Europe/Paris", hour: "2-digit", minute: "2-digit" }).format(end)
    : formatParisDate(end, true);
  return `${startLabel} – ${endLabel}`;
};

const ProgressBar = ({ label, value }: { label: string; value: number }) => (
  <div className="space-y-1.5">
    <div className="flex justify-between gap-3 text-sm">
      <span className="font-medium text-slate-700">{label}</span>
      <span className="font-semibold text-slate-500">{value}%</span>
    </div>
    <div className="h-3 overflow-hidden rounded-full bg-slate-100">
      <div className="h-full rounded-full bg-teal-500" style={{ width: `${value}%` }} />
    </div>
  </div>
);

export default function Home() {
  const navigate = useNavigate();
  const [heroTitle, setHeroTitle] = useState(DEFAULT_HERO_TITLE);
  const [heroSubtitle, setHeroSubtitle] = useState(DEFAULT_HERO_SUBTITLE);
  const [latestArticles, setLatestArticles] = useState<LatestArticle[]>([]);
  const [articlesLoading, setArticlesLoading] = useState(true);
  const [articlesError, setArticlesError] = useState(false);
  const [upcomingEvents, setUpcomingEvents] = useState<UpcomingEvent[]>([]);
  const [eventsLoading, setEventsLoading] = useState(true);
  const [eventsError, setEventsError] = useState(false);
  const [nlEmail, setNlEmail] = useState("");
  const [nlStatus, setNlStatus] = useState<"idle" | "loading" | "success" | "error" | "duplicate">("idle");
  const [campaignEnabled, setCampaignEnabled] = useState(false);

  useEffect(() => {
    // The campaign popup is intentionally deferred until the initial page is interactive.
    const timer = window.setTimeout(() => setCampaignEnabled(true), 1800);
    return () => window.clearTimeout(timer);
  }, []);

  useEffect(() => {
    supabase
      .from("site_content")
      .select("value")
      .eq("key", "home_hero")
      .maybeSingle()
      .then(({ data }) => {
        if (!data?.value) return;
        try {
          const parsed = JSON.parse(data.value);
          if (parsed.title) setHeroTitle(parsed.title);
          if (parsed.subtitle) setHeroSubtitle(parsed.subtitle);
        } catch {
          // valeurs par défaut
        }
      });

    supabase
      .from("articles")
      .select("id,title,slug,excerpt,content,category,published_at,created_at")
      .eq("is_published", true)
      .order("published_at", { ascending: false, nullsFirst: false })
      .limit(3)
      .then(({ data, error }) => {
        if (error) {
          setArticlesError(true);
          return;
        }
        if (data) setLatestArticles(data as LatestArticle[]);
      })
      .catch(() => setArticlesError(true))
      .finally(() => setArticlesLoading(false));

    const now = new Date();
    const nowIso = now.toISOString();
    const todayStart = parisStartOfDayIso(now);
    supabase
      .from("events")
      .select("id,title,description,location,start_date,end_date,all_day,event_type")
      .eq("is_public", true)
      .or(`start_date.gte.${nowIso},end_date.gte.${nowIso},and(all_day.eq.true,end_date.gte.${todayStart}),and(all_day.eq.true,end_date.is.null,start_date.gte.${todayStart})`)
      .order("start_date", { ascending: true })
      .limit(3)
      .then(({ data, error }) => {
        if (error) {
          setEventsError(true);
          return;
        }
        if (data) setUpcomingEvents(data as UpcomingEvent[]);
      })
      .catch(() => setEventsError(true))
      .finally(() => setEventsLoading(false));
  }, []);

  const handleSubscribe = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!nlEmail) return;
    setNlStatus("loading");

    const { data, error } = await supabase
      .from("newsletter_subscribers")
      .insert({ email: nlEmail })
      .select("unsubscribe_token")
      .single();

    if (error) {
      setNlStatus(error.code === "23505" ? "duplicate" : "error");
      return;
    }

    await supabase.functions.invoke("send-welcome-email", {
      body: { email: nlEmail, unsubscribeToken: data.unsubscribe_token },
    });

    setNlStatus("success");
    setNlEmail("");
  };

  const quickActions = [
    { icon: UserPlus, title: "Adhérer", desc: "Générer le bulletin officiel pré-rempli", href: "/adhesion", accent: "bg-red-50 text-red-600" },
    { icon: Shield, title: "Vos droits", desc: "Comprendre vos droits au travail", href: "/vos-droits", accent: "bg-teal-50 text-teal-600" },
    { icon: MessageSquare, title: "Mes demandes", desc: "Transmettre un bulletin ou suivre un dossier", href: "/mes-reclamations", accent: "bg-red-50 text-red-600" },
    { icon: Calendar, title: "Agenda", desc: "Voir les événements et temps forts", href: "/agenda", accent: "bg-teal-50 text-teal-600" },
    { icon: FolderOpen, title: "Documents utiles", desc: "Modèles, accords et ressources", href: "/documents-utiles", accent: "bg-red-50 text-red-600" },
    { icon: Newspaper, title: "Actualités", desc: "Suivre les dernières publications", href: "/actualites", accent: "bg-teal-50 text-teal-600" },
  ];

  const journeyCards = [
    {
      title: "Je veux adhérer",
      description: "Un parcours simple pour remplir, signer et transmettre votre bulletin officiel.",
      href: "/adhesion",
      color: "from-red-600 to-red-700",
      steps: [
        { icon: PenLine, label: "Remplir le formulaire" },
        { icon: Download, label: "Télécharger le PDF" },
        { icon: Send, label: "Transmettre via Mes demandes" },
      ],
    },
    {
      title: "J’ai une question ou un dossier",
      description: "Consultez vos droits, préparez votre demande et échangez avec FO COM.",
      href: "/mes-reclamations",
      color: "from-teal-600 to-cyan-700",
      steps: [
        { icon: Scale, label: "Comprendre mes droits" },
        { icon: ClipboardList, label: "Créer une demande" },
        { icon: MessageSquare, label: "Suivre les échanges" },
      ],
    },
  ];

  const focusCards = [
    { icon: Handshake, title: "NAO 2026", desc: "Propositions finales Direction, position FO et refus de signature.", href: "/nao2026", label: "Négociations" },
    { icon: Trophy, title: "Résultats CSE 2026", desc: "Retrouvez les résultats définitifs et vos élus FO COM.", href: "/elections", label: "CSE 2026" },
    { icon: Users, title: "Le syndicat", desc: "Représentants, histoire, présence terrain et contacts FO COM.", href: "/le-syndicat", label: "FO COM" },
  ];

  const articlesToDisplay = latestArticles.map((article) => ({
    id: article.id,
    title: article.title || "Actualité FO COM",
    category: article.category ? categoryLabels[article.category] || article.category : "Actualité",
    href: article.slug ? `/actualites/${article.slug}` : "/actualites",
    date: formatDate(article.published_at || article.created_at),
    excerpt: article.excerpt || (article.content ? stripHtml(article.content).slice(0, 120) : ""),
  }));

  return (
    <main className="focom-home mx-auto min-h-screen w-full max-w-[1600px] overflow-x-hidden bg-[#f8fafc] p-4 sm:p-6 lg:p-10">
      {campaignEnabled && <CampaignPopup silent />}
      {campaignEnabled && <AppLaunchPopup />}
      <section className="relative mb-8 overflow-hidden rounded-[2rem] bg-[#13233A] shadow-xl shadow-slate-900/10 ring-1 ring-slate-900/5 motion-safe:animate-in motion-safe:fade-in motion-safe:duration-700">
        <img src={HERO_IMAGE} alt="" aria-hidden="true" fetchPriority="high" decoding="async" width="1600" height="900" className="absolute inset-0 h-full w-full object-cover opacity-30" />
        <div className="absolute inset-0 bg-gradient-to-br from-[#111827] via-[#18283e]/95 to-red-950/80" />
        <div aria-hidden="true" className="pointer-events-none absolute -right-24 -top-28 h-80 w-80 rounded-full bg-[#0d9488]/20 blur-3xl" />
        <div className="relative grid gap-10 px-5 py-10 sm:px-8 sm:py-12 lg:grid-cols-[1.25fr_0.75fr] lg:px-14 lg:py-16">
          <div className="flex flex-col justify-center">
            <div className="mb-5 inline-flex w-fit items-center gap-2 rounded-full border border-white/15 bg-white/10 px-4 py-2 text-xs font-bold uppercase tracking-[0.16em] text-white/90 backdrop-blur">
              <Sparkles className="h-3.5 w-3.5 text-red-300" /> Notre force, vos droits
            </div>
            <h1 className="max-w-3xl font-display text-4xl font-extrabold leading-[1.04] tracking-tight text-white sm:text-5xl lg:text-6xl">{heroTitle}</h1>
            <p className="mt-5 max-w-2xl text-base leading-7 text-white/80 sm:text-lg sm:leading-8">{heroSubtitle}</p>
            <div className="mt-8 flex flex-col gap-3 sm:flex-row sm:flex-wrap">
              <Button onClick={() => navigate("/adhesion")} className="rounded-xl bg-[#dc2626] px-6 py-3 font-semibold text-white shadow-lg shadow-red-950/20 transition-all hover:-translate-y-0.5 hover:bg-red-700"><UserPlus className="mr-2 h-4 w-4" /> Adhérer maintenant</Button>
              <Button onClick={() => navigate("/mes-reclamations")} variant="outline" className="rounded-xl border-white/25 bg-white/10 px-6 py-3 font-semibold text-white backdrop-blur transition-all hover:bg-white/20"><MessageSquare className="mr-2 h-4 w-4" /> Faire une demande</Button>
              <Button onClick={() => navigate("/vos-droits")} variant="outline" className="rounded-xl border-teal-300/40 bg-teal-500/10 px-6 py-3 font-semibold text-white backdrop-blur transition-all hover:bg-teal-500/20"><Shield className="mr-2 h-4 w-4" /> Mes droits</Button>
            </div>
          </div>

          <div className="grid gap-3 sm:grid-cols-3 lg:grid-cols-1">
            {[
              { icon: CheckCircle2, title: "FO 1ère force", text: "Merci pour votre mobilisation aux élections CSE 2026." },
              { icon: Handshake, title: "NAO 2026", text: "FO refuse de signer des propositions insuffisantes." },
              { icon: MessageSquare, title: "Accompagnement", text: "Une question, un dossier, une adhésion : FO COM répond présent." },
            ].map((item) => (
              <div key={item.title} className="rounded-2xl border border-white/10 bg-white/10 p-4 text-white shadow-lg backdrop-blur">
                <div className="mb-3 flex h-10 w-10 items-center justify-center rounded-xl bg-white/15"><item.icon className="h-5 w-5" /></div>
                <p className="font-bold">{item.title}</p>
                <p className="mt-1 text-xs leading-relaxed text-white/75">{item.text}</p>
              </div>
            ))}
          </div>
        </div>
      </section>

      <section className="relative mb-6 overflow-hidden rounded-2xl border border-red-100 bg-white shadow-sm sm:rounded-3xl">
        <div className="absolute inset-y-0 left-0 w-1.5 bg-gradient-to-b from-red-600 to-teal-500" />
        <div className="flex flex-col gap-4 p-5 pl-6 sm:flex-row sm:items-center sm:justify-between sm:p-6 sm:pl-7">
          <div className="flex min-w-0 gap-4">
            <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl bg-red-50 text-red-600">
              <Megaphone className="h-6 w-6" />
            </div>
            <div className="min-w-0">
              <p className="mb-1 text-[11px] font-extrabold uppercase tracking-[0.14em] text-red-600">Après la mobilisation du 5 novembre</p>
              <h2 className="text-lg font-extrabold leading-tight text-slate-900 sm:text-xl">Votre parole a été entendue. Les priorités sont désormais claires.</h2>
              <p className="mt-2 max-w-3xl text-sm leading-relaxed text-slate-600">
                Les 49 réponses à la consultation post-mobilisation sont désormais synthétisées :
                80 % viennent du terrain Réseau, le pouvoir d’achat est la première priorité et nos
                quatre engagements guident la suite.
              </p>
            </div>
          </div>
          <Button onClick={() => window.open("https://greve.focomues-iliad.fr", "_blank", "noopener,noreferrer")} className="shrink-0 rounded-xl bg-red-600 px-5 font-bold text-white hover:bg-red-700">
            Consulter le bilan <ChevronRight className="ml-1 h-4 w-4" />
          </Button>
        </div>
      </section>

      <AppPlayStoreCard />

      <CampaignBanners />

      <section className="mb-8 rounded-2xl border border-teal-100/80 bg-white p-5 shadow-sm shadow-slate-900/[0.03] sm:p-6">
        <div className="flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
          <div className="flex gap-3">
            <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-teal-50 text-teal-600"><Trophy className="h-5 w-5" /></div>
            <div>
              <p className="text-sm font-extrabold text-slate-900">Élections CSE 2026 : FO COM 1ère force syndicale</p>
              <p className="mt-1 text-sm text-slate-500">Le scrutin est terminé. Retrouvez les résultats définitifs, les élus et les suites du mandat.</p>
            </div>
          </div>
          <Button asChild variant="outline" className="w-full border-teal-200 text-teal-700 hover:bg-teal-50 sm:w-auto"><Link to="/elections">Voir les résultats <ChevronRight className="ml-1 h-4 w-4" /></Link></Button>
        </div>
      </section>

      <section className="mb-10 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
        {quickActions.map((item) => (
          <Link key={item.title} to={item.href} className="group rounded-2xl border border-slate-200/80 bg-white p-5 shadow-sm shadow-slate-900/[0.03] transition-all duration-200 hover:-translate-y-1 hover:border-teal-200 hover:shadow-lg hover:shadow-slate-900/[0.06] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-600 focus-visible:ring-offset-2">
            <div className="flex items-start gap-3">
              <div className={`flex h-11 w-11 shrink-0 items-center justify-center rounded-xl ${item.accent}`}><item.icon className="h-5 w-5" /></div>
              <div className="min-w-0"><p className="font-bold text-slate-900 group-hover:text-red-600">{item.title}</p><p className="mt-1 text-xs leading-relaxed text-slate-500">{item.desc}</p></div>
              <ChevronRight className="ml-auto h-4 w-4 shrink-0 text-slate-300 group-hover:text-red-500" />
            </div>
          </Link>
        ))}
      </section>

      <section className="mb-10 grid gap-5 lg:grid-cols-2">
        {journeyCards.map((journey) => (
          <Link key={journey.title} to={journey.href} className="group overflow-hidden rounded-3xl border border-slate-200/80 bg-white shadow-sm shadow-slate-900/[0.03] transition-all duration-200 hover:-translate-y-1 hover:shadow-xl hover:shadow-slate-900/[0.07] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-600 focus-visible:ring-offset-2">
            <div className={`h-2 bg-gradient-to-r ${journey.color}`} />
            <div className="p-5 sm:p-6">
              <div className="mb-4 flex items-start justify-between gap-3"><div><h2 className="text-xl font-extrabold text-slate-900 group-hover:text-red-600">{journey.title}</h2><p className="mt-1 text-sm leading-relaxed text-slate-500">{journey.description}</p></div><ChevronRight className="h-5 w-5 shrink-0 text-slate-300 group-hover:text-red-500" /></div>
              <div className="grid gap-2 sm:grid-cols-3">
                {journey.steps.map((step, index) => <div key={step.label} className="rounded-2xl bg-slate-50 p-3"><div className="mb-2 flex h-9 w-9 items-center justify-center rounded-xl bg-white text-slate-700 shadow-sm"><step.icon className="h-4 w-4" /></div><p className="text-[11px] font-bold uppercase tracking-wide text-slate-400">Étape {index + 1}</p><p className="mt-1 text-xs font-semibold text-slate-700">{step.label}</p></div>)}
              </div>
            </div>
          </Link>
        ))}
      </section>

      <section className="mb-8 grid gap-5 lg:grid-cols-3">
        {focusCards.map((card) => (
          <Link key={card.title} to={card.href} className="group overflow-hidden rounded-2xl border border-slate-200/80 bg-white shadow-sm shadow-slate-900/[0.03] transition-all duration-200 hover:-translate-y-1 hover:shadow-xl hover:shadow-slate-900/[0.07] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-600 focus-visible:ring-offset-2">
            <div className="h-1.5 bg-gradient-to-r from-red-600 to-teal-500" />
            <div className="p-5"><div className="mb-4 flex items-center justify-between gap-3"><div className="flex h-11 w-11 items-center justify-center rounded-xl bg-slate-100 text-slate-700"><card.icon className="h-5 w-5" /></div><span className="rounded-full bg-slate-100 px-2.5 py-1 text-[10px] font-bold uppercase tracking-wide text-slate-500">{card.label}</span></div><h2 className="text-lg font-extrabold text-slate-900 group-hover:text-red-600">{card.title}</h2><p className="mt-2 text-sm leading-relaxed text-slate-500">{card.desc}</p><div className="mt-4 inline-flex items-center gap-1 text-sm font-semibold text-teal-700">Accéder <ChevronRight className="h-4 w-4" /></div></div>
          </Link>
        ))}
      </section>

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-3">
        <div className="space-y-6 lg:col-span-2">
          <section className="rounded-3xl border border-slate-200/80 bg-white p-5 shadow-sm shadow-slate-900/[0.03] sm:p-6">
            <div className="mb-5 flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between"><div><h2 className="text-xl font-extrabold text-slate-900">Actualités récentes</h2><p className="text-sm text-slate-500">Les dernières publications FO COM.</p></div><Link to="/actualites" className="inline-flex items-center gap-1 text-sm font-semibold text-red-600 hover:text-red-700">Voir toutes les actualités <ChevronRight className="h-4 w-4" /></Link></div>
            <div className="space-y-3">
              {articlesLoading ? (
                <p className="rounded-xl bg-slate-50 p-4 text-sm text-slate-500">Chargement des actualités…</p>
              ) : articlesError ? (
                <p className="rounded-xl bg-slate-50 p-4 text-sm text-slate-500">Les actualités ne sont pas disponibles pour le moment. Consultez la page Actualités.</p>
              ) : articlesToDisplay.length > 0 ? (
                articlesToDisplay.map((article) => (
                  <Link key={article.id} to={article.href} className="flex items-center gap-4 rounded-xl border border-slate-100 p-3 transition-colors hover:bg-slate-50">
                    <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-xl bg-red-50 text-red-600"><FileText className="h-5 w-5" /></div>
                    <div className="min-w-0 flex-1"><p className="line-clamp-2 text-sm font-bold text-slate-900">{article.title}</p>{article.excerpt && <p className="mt-1 line-clamp-1 text-xs text-slate-500">{article.excerpt}</p>}<p className="mt-1 text-xs font-medium text-teal-600">{article.category}{article.date ? ` · ${article.date}` : ""}</p></div>
                    <ChevronRight className="h-4 w-4 shrink-0 text-slate-300" />
                  </Link>
                ))
              ) : (
                <p className="rounded-xl bg-slate-50 p-4 text-sm text-slate-500">Aucune actualité publiée pour le moment.</p>
              )}
            </div>
          </section>

          <section className="mb-6 rounded-2xl border border-teal-100/80 bg-white p-5 shadow-sm sm:p-6">
            <div className="mb-5 flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
              <div><h2 className="text-xl font-extrabold text-slate-900">Prochains événements</h2><p className="text-sm text-slate-500">Les prochains rendez-vous publics FO COM.</p></div>
              <Link to="/agenda" className="inline-flex items-center gap-1 text-sm font-semibold text-teal-700 hover:text-teal-800">Voir l’agenda <ChevronRight className="h-4 w-4" /></Link>
            </div>
            {eventsLoading ? (
              <p className="rounded-xl bg-slate-50 p-4 text-sm text-slate-500">Chargement des événements…</p>
            ) : eventsError ? (
              <p className="rounded-xl bg-slate-50 p-4 text-sm text-slate-500">Les événements ne sont pas disponibles pour le moment. Consultez l’agenda.</p>
            ) : upcomingEvents.length > 0 ? (
              <div className="grid gap-3 md:grid-cols-3">
                {upcomingEvents.map((event) => (
                  <Link key={event.id} to="/agenda" className="rounded-xl border border-slate-100 p-4 transition-colors hover:border-teal-200 hover:bg-teal-50/40">
                    <div className="mb-2 flex items-center gap-2 text-xs font-semibold text-teal-700"><Calendar className="h-4 w-4" />{event.all_day ? new Date(event.start_date).toLocaleDateString("fr-FR", { day: "numeric", month: "short", year: "numeric" }) : formatEventDate(event)}</div>
                    <p className="font-bold text-slate-900">{event.title}</p>
                    {event.location && <p className="mt-1 line-clamp-1 text-xs text-slate-500">{event.location}</p>}
                  </Link>
                ))}
              </div>
            ) : (
              <p className="rounded-xl bg-slate-50 p-4 text-sm text-slate-500">Aucun événement public à venir pour le moment.</p>
            )}
          </section>

          <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm sm:p-6">
            <div className="mb-5 flex items-start justify-between gap-4"><div><h2 className="text-xl font-extrabold text-slate-900">Espace salariés & adhérents</h2><p className="mt-1 text-sm text-slate-500">Des outils utiles pour agir rapidement.</p></div><Users className="h-6 w-6 text-teal-600" /></div>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
              {[
                { icon: ClipboardList, title: "Faire une demande", href: "/mes-reclamations" },
                { icon: Calendar, title: "Prendre RDV", href: "/permanences" },
                { icon: HelpCircle, title: "FAQ", href: "/faq" },
                { icon: Mail, title: "Nous contacter", href: "/contact" },
                { icon: Lock, title: "Espace adhérent", href: "/profil" },
                { icon: Award, title: "Adhérer", href: "/adhesion" },
              ].map((item) => <Link key={item.title} to={item.href} className="flex items-center gap-3 rounded-xl border border-slate-100 p-3 text-sm font-semibold text-slate-700 transition-colors hover:border-red-100 hover:bg-red-50 hover:text-red-700"><item.icon className="h-4 w-4 shrink-0" />{item.title}</Link>)}
            </div>
          </section>
        </div>

        <div className="space-y-6">
          <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm sm:p-6">
            <div className="mb-4 flex items-center justify-between gap-3"><h2 className="text-base font-extrabold text-slate-900">Nos actions concrètes</h2><Link to="/bilan-mandat" className="text-xs font-bold text-red-600">Bilan</Link></div>
            <p className="mb-5 text-xs leading-relaxed text-slate-500">Un mandat d’actions, de présence terrain et de défense collective.</p>
            <div className="mb-6 grid grid-cols-2 gap-3">
              {[
                { value: "745+", label: "Réclamations", icon: FileText },
                { value: "164", label: "Consultations", icon: Users },
                { value: "8", label: "Accords", icon: CheckCircle2 },
                { value: "18", label: "Expertises", icon: Eye },
              ].map((stat) => (
                <div key={stat.label} className="rounded-xl bg-slate-50 p-3 text-center"><stat.icon className="mx-auto mb-2 h-4 w-4 text-teal-600" /><div className="text-3xl font-extrabold text-red-600">{stat.value}</div><p className="mt-1 text-[10px] text-slate-500">{stat.label}</p></div>
              ))}
            </div>
            <div className="space-y-3">
              <ProgressBar label="Santé / sécurité / RPS" value={92} />
              <ProgressBar label="Pouvoir d’achat" value={85} />
              <ProgressBar label="Conditions de travail" value={90} />
              <ProgressBar label="Dialogue social" value={80} />
            </div>
          </section>

          <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm sm:p-6">
            <h2 className="mb-4 text-base font-extrabold text-slate-900">Nos combats, vos droits</h2>
            <div className="space-y-4">
              {[
                { icon: Shield, title: "Défendre", items: ["Respect des accords", "Santé & sécurité", "RPS"] },
                { icon: Handshake, title: "Négocier", items: ["Salaires & primes", "Astreintes", "Temps de travail"] },
                { icon: Heart, title: "Agir ensemble", items: ["Réclamations", "Expertises", "Mobilisations"] },
              ].map((block) => <div key={block.title}><div className="mb-2 flex items-center gap-2"><div className="flex h-8 w-8 items-center justify-center rounded-lg bg-teal-50 text-teal-600"><block.icon className="h-4 w-4" /></div><p className="font-bold text-slate-900">{block.title}</p></div><ul className="ml-10 space-y-1 text-xs text-slate-600">{block.items.map((item) => <li key={item}>• {item}</li>)}</ul></div>)}
            </div>
          </section>

          <div className="relative overflow-hidden rounded-3xl bg-gradient-to-br from-teal-700 via-teal-800 to-[#075e59] p-6 text-white shadow-lg shadow-teal-900/10">
            <div aria-hidden="true" className="pointer-events-none absolute -right-8 -top-8 h-32 w-32 rounded-full border-[18px] border-white/10" />
            <div className="relative">
              <div className="mb-4 flex h-14 w-14 items-center justify-center rounded-2xl border border-white/15 bg-white/10 shadow-inner">
                <Handshake className="h-7 w-7 text-teal-100" />
              </div>
              <p className="mb-2 text-[11px] font-extrabold uppercase tracking-[0.16em] text-teal-200">Solidarité</p>
              <h2 className="text-lg font-extrabold">À vos côtés, concrètement</h2>
              <p className="mt-2 text-sm leading-relaxed text-teal-50">Écouter chaque salarié, défendre les droits de tous et agir collectivement pour améliorer les conditions de travail.</p>
              <div className="mt-5 space-y-2 border-t border-white/15 pt-4 text-xs font-medium text-teal-50">
                <p className="flex items-center gap-2"><CheckCircle2 className="h-4 w-4 shrink-0 text-teal-200" /> Proximité et disponibilité</p>
                <p className="flex items-center gap-2"><CheckCircle2 className="h-4 w-4 shrink-0 text-teal-200" /> Défense collective des droits</p>
                <p className="flex items-center gap-2"><CheckCircle2 className="h-4 w-4 shrink-0 text-teal-200" /> Transparence, écoute et action</p>
              </div>
              <Link to="/le-syndicat" className="mt-5 inline-flex items-center gap-1 text-sm font-bold text-white transition hover:text-teal-200">Découvrir FO COM <ChevronRight className="h-4 w-4" /></Link>
            </div>
          </div>
        </div>
      </div>

      <section className="relative mt-10 overflow-hidden rounded-[2rem] bg-gradient-to-br from-slate-900 via-slate-900 to-[#13233A] p-6 shadow-xl shadow-slate-900/10 sm:p-9">
        <div className="pointer-events-none absolute inset-0 opacity-10"><div className="absolute -right-16 -top-16 h-64 w-64 rounded-full border-[40px] border-white" /><div className="absolute -left-8 -bottom-8 h-48 w-48 rounded-full border-[24px] border-white" /></div>
        <div className="relative flex flex-col gap-5 lg:flex-row lg:items-center">
          <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-xl bg-red-600"><Bell className="h-6 w-6 text-white" /></div>
          <div className="flex-1"><h2 className="text-lg font-bold text-white">Recevez les infos FO COM directement par email</h2><p className="mt-1 text-sm text-slate-400">NAO, droits, accords, alertes sociales et documents utiles.</p></div>
          <div className="w-full lg:w-auto">
            {nlStatus === "success" ? <div className="flex items-center gap-2 text-sm font-semibold text-teal-300"><CheckCircle2 className="h-5 w-5" /> Inscription confirmée !</div> : (
              <form onSubmit={handleSubscribe} className="flex flex-col gap-2 sm:flex-row"><Input type="email" required placeholder="votre@email.fr" value={nlEmail} onChange={(e) => { setNlEmail(e.target.value); setNlStatus("idle"); }} className="w-full border-white/20 bg-white/10 text-white placeholder:text-slate-400 focus-visible:ring-red-500 sm:w-64" /><Button type="submit" disabled={nlStatus === "loading"} className="bg-red-600 font-semibold text-white hover:bg-red-700">{nlStatus === "loading" ? "..." : "Je m’abonne"}</Button></form>
            )}
            {nlStatus === "duplicate" && <p className="mt-2 text-xs text-amber-300">Cette adresse est déjà abonnée.</p>}
            {nlStatus === "error" && <p className="mt-2 text-xs text-red-300">Une erreur est survenue, veuillez réessayer.</p>}
          </div>
        </div>
      </section>

      <section className="mt-6 rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
        <div className="grid gap-4 sm:grid-cols-3">
          <div className="flex items-center gap-3"><div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-teal-50"><HelpCircle className="h-5 w-5 text-teal-600" /></div><div><p className="text-sm font-semibold text-slate-900">Une question ?</p><p className="text-xs text-slate-500">Les élus FO COM sont à votre écoute.</p></div></div>
          <div className="flex items-center gap-3"><div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-red-50"><Phone className="h-5 w-5 text-red-600" /></div><div><p className="text-sm font-semibold text-slate-900">01 23 45 67 89</p><p className="text-xs text-slate-500">Appel non surtaxé</p></div></div>
          <div className="flex items-center gap-3 min-w-0"><div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-red-50"><Mail className="h-5 w-5 text-red-600" /></div><div className="min-w-0"><p className="truncate text-sm font-semibold text-slate-900">contact@focomues-iliad.fr</p><p className="text-xs text-slate-500">Nous vous répondons rapidement</p></div></div>
        </div>
      </section>

      <footer className="mt-10 border-t border-slate-200 py-8">
        <div className="flex flex-col items-center gap-6">
                    <div className="flex flex-col items-center gap-2">
            <p className="text-center text-sm text-slate-600">
              L'application Android de votre syndicat est disponible&nbsp;!
            </p>
            <a
              href={PLAY_STORE_URL}
              target="_blank"
              rel="noopener noreferrer"
              aria-label="Télécharger l'application FO COM UES ILIAD sur Google Play"
              className="inline-block transition-transform duration-200 hover:-translate-y-0.5"
            >
              <img
                loading="lazy"
                decoding="async"
                src={PLAY_STORE_BADGE_URL}
                alt="Disponible sur Google Play"
                width="150"
                height="44"
                className="h-auto w-[150px]"
              />
            </a>
          </div>
          <div className="flex w-full flex-col items-center justify-between gap-4 sm:flex-row">
            <p className="text-center text-xs text-slate-500 sm:text-left">© 2026 FO COM UES ILIAD – Tous droits réservés</p>
            <div className="flex flex-wrap justify-center gap-4 text-xs text-slate-500">
              <Link to="/mentions-legales" className="hover:text-red-600">Mentions légales</Link>
              <Link to="/rgpd" className="hover:text-red-600">RGPD</Link>
              <Link to="/contact" className="hover:text-red-600">Contact</Link>
            </div>
          </div>
        </div>
      </footer>
    </main>
  );
}
