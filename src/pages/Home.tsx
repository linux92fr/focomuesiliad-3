import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import {
  ArrowRight,
  ChevronRight,
  FileText,
  Handshake,
  MessageCircle,
  Newspaper,
  ShieldCheck,
  UsersRound,
} from "lucide-react";
import { isSupabaseConfigured, supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/hooks/useAuth";
import { formatEditorialDate, getCategoryMeta } from "@/lib/editorial";

type LatestArticle = {
  id: string;
  title: string | null;
  slug: string | null;
  category: string | null;
  published_at: string | null;
  created_at: string | null;
};

type UpcomingEvent = {
  id: string;
  title: string;
  location: string | null;
  start_date: string;
  end_date: string | null;
  all_day: boolean;
  event_type: string | null;
};

type UpcomingPermanence = {
  id: string;
  titre: string;
  type: string;
  date_permanence: string;
  heure_debut: string;
  heure_fin: string;
  lieu: string | null;
  visio_lien: string | null;
};

const PILLARS = [
  {
    title: "Vos droits",
    detail: "Des réponses fiables",
    to: "/vos-droits",
    icon: ShieldCheck,
    tone: "bg-[#fff0f0] text-[#d22b36]",
  },
  {
    title: "Un accompagnement",
    detail: "À chaque étape",
    to: "/mes-reclamations",
    icon: MessageCircle,
    tone: "bg-[#e9f8f6] text-[#0b8d83]",
  },
  {
    title: "Vos ressources",
    detail: "Documents et accords",
    to: "/documents-utiles",
    icon: FileText,
    tone: "bg-[#eef3fb] text-[#5576a7]",
  },
];

const SHORTCUTS = [
  {
    title: "Faire une demande",
    detail: "Créer ou suivre un dossier",
    to: "/mes-reclamations",
    icon: MessageCircle,
    tone: "bg-[#e8f7f5] text-[#0d9488]",
  },
  {
    title: "Trouver un document",
    detail: "Accords, modèles et procès-verbaux",
    to: "/documents-utiles",
    icon: FileText,
    tone: "bg-[#edf2fa] text-[#5877a5]",
  },
  {
    title: "Consulter mes droits",
    detail: "Des repères pour agir",
    to: "/vos-droits",
    icon: ShieldCheck,
    tone: "bg-[#edf0f5] text-[#263d5a]",
  },
  {
    title: "Adhérer à FO COM",
    detail: "Rejoindre le collectif",
    to: "/adhesion",
    icon: Handshake,
    tone: "bg-[#fff0f0] text-[#d52c37]",
  },
];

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
  const utcMidnight = Date.UTC(Number(part("year")), Number(part("month")) - 1, Number(part("day")));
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
    value("second"),
  );
  return new Date(utcMidnight - (parisWallTimeAsUtc - utcMidnight)).toISOString();
};

const formatShortParisDate = (value: string) =>
  new Intl.DateTimeFormat("fr-FR", {
    timeZone: "Europe/Paris",
    day: "numeric",
    month: "short",
  }).format(new Date(value));

const formatEventMeta = (event: UpcomingEvent) => {
  const start = new Date(event.start_date);
  const end = event.end_date ? new Date(event.end_date) : null;
  const location = event.location?.trim();
  const hasUsefulLocation =
    Boolean(location) &&
    !/^(?:a *definir|à *définir|non défini|lieu à définir)$/i.test(location ?? "");

  const normalizedType = `${event.event_type ?? ""} ${event.title ?? ""}`.toLocaleLowerCase("fr");
  const typeLabel = normalizedType.includes("cssct")
    ? "Réunion CSSCT"
    : normalizedType.includes("cse")
      ? "Réunion CSE"
      : normalizedType.includes("réunion") || normalizedType.includes("reunion")
        ? "Réunion"
        : "Événement public";

  let scheduleLabel: string;
  if (event.all_day) {
    scheduleLabel =
      end && parisDateKey(start) !== parisDateKey(end)
        ? `Jusqu'au ${formatShortParisDate(end.toISOString())}`
        : "Toute la journée";
  } else {
    const startTime = new Intl.DateTimeFormat("fr-FR", {
      timeZone: "Europe/Paris",
      hour: "2-digit",
      minute: "2-digit",
    }).format(start);
    scheduleLabel =
      end && parisDateKey(start) === parisDateKey(end)
        ? `${startTime}–${new Intl.DateTimeFormat("fr-FR", {
            timeZone: "Europe/Paris",
            hour: "2-digit",
            minute: "2-digit",
          }).format(end)}`
        : startTime;
  }

  return [hasUsefulLocation ? location : typeLabel, scheduleLabel].filter(Boolean).join(" · ");
};

const formatPermanenceDate = (value: string) =>
  new Intl.DateTimeFormat("fr-FR", {
    timeZone: "Europe/Paris",
    day: "numeric",
    month: "short",
  }).format(new Date(`${value}T12:00:00Z`));

export default function Home() {
  const { user } = useAuth();
  const [heroSubtitle, setHeroSubtitle] = useState(
    "Vos informations, vos droits et les services FO COM réunis dans un espace plus simple.",
  );
  const [articles, setArticles] = useState<LatestArticle[]>([]);
  const [articlesLoading, setArticlesLoading] = useState(isSupabaseConfigured);
  const [articlesError, setArticlesError] = useState(false);
  const [events, setEvents] = useState<UpcomingEvent[]>([]);
  const [eventsLoading, setEventsLoading] = useState(isSupabaseConfigured);
  const [eventsError, setEventsError] = useState(false);
  const [permanences, setPermanences] = useState<UpcomingPermanence[]>([]);
  const [permanencesLoading, setPermanencesLoading] = useState(isSupabaseConfigured);
  const [permanencesError, setPermanencesError] = useState(false);

  useEffect(() => {
    if (!isSupabaseConfigured) return;
    let cancelled = false;

    const loadHomeData = async () => {
      const now = new Date();
      const nowIso = now.toISOString();
      const todayStart = parisStartOfDayIso(now);
      const todayKey = parisDateKey(now);

      const [heroRes, articlesRes, eventsRes, permanencesRes] = await Promise.all([
        supabase.from("site_content").select("value").eq("key", "home_hero").maybeSingle(),
        supabase
          .from("articles")
          .select("id,title,slug,category,published_at,created_at")
          .eq("is_published", true)
          .order("published_at", { ascending: false, nullsFirst: false })
          .limit(3),
        supabase
          .from("events")
          .select("id,title,location,start_date,end_date,all_day,event_type")
          .eq("is_public", true)
          .or(
            `start_date.gte.${nowIso},end_date.gte.${nowIso},and(all_day.eq.true,end_date.gte.${todayStart}),and(all_day.eq.true,end_date.is.null,start_date.gte.${todayStart})`,
          )
          .order("start_date", { ascending: true })
          .limit(3),
        supabase
          .from("permanences")
          .select("id,titre,type,date_permanence,heure_debut,heure_fin,lieu,visio_lien")
          .eq("published", true)
          .neq("statut", "annulee")
          .gte("date_permanence", todayKey)
          .order("date_permanence", { ascending: true })
          .limit(3),
      ]);

      if (cancelled) return;

      if (heroRes.data?.value) {
        try {
          const parsed = JSON.parse(heroRes.data.value) as { subtitle?: string };
          if (parsed.subtitle?.trim()) setHeroSubtitle(parsed.subtitle.trim());
        } catch {
          // conserver le texte par défaut
        }
      }

      if (articlesRes.error) {
        setArticlesError(true);
      } else {
        setArticles((articlesRes.data ?? []) as LatestArticle[]);
      }
      setArticlesLoading(false);

      if (eventsRes.error) {
        setEventsError(true);
      } else {
        setEvents((eventsRes.data ?? []) as UpcomingEvent[]);
      }
      setEventsLoading(false);

      if (permanencesRes.error) {
        setPermanencesError(true);
      } else {
        setPermanences((permanencesRes.data ?? []) as UpcomingPermanence[]);
      }
      setPermanencesLoading(false);
    };

    void loadHomeData().catch(() => {
      if (cancelled) return;
      setArticlesError(true);
      setEventsError(true);
      setPermanencesError(true);
      setArticlesLoading(false);
      setEventsLoading(false);
      setPermanencesLoading(false);
    });

    return () => {
      cancelled = true;
    };
  }, []);

  const firstName =
    typeof user?.user_metadata?.display_name === "string"
      ? user.user_metadata.display_name.trim().split(/\s+/)[0]
      : "";

  return (
    <div className="mx-auto w-full max-w-[1450px] px-4 pt-6 pb-8 sm:px-6 md:px-[clamp(22px,4vw,60px)] md:pt-7">
      {/* Welcome hero matching /nouvel-espace-preview */}
      <section
        aria-labelledby="home-welcome-title"
        className="relative flex min-h-[190px] items-center justify-between overflow-hidden rounded-[18px] bg-[linear-gradient(112deg,#14243b_0%,#1d334c_66%,#0d615f_100%)] px-6 py-7 text-white sm:min-h-[215px] sm:px-9 sm:py-8 md:min-h-[225px] md:px-10 md:py-9"
      >
        <div
          aria-hidden="true"
          className="pointer-events-none absolute right-[7%] -top-[180px] hidden h-[330px] w-[330px] rounded-full border border-white/10 shadow-[0_0_0_35px_rgba(255,255,255,0.03),0_0_0_75px_rgba(255,255,255,0.02)] md:block"
        />
        <div className="relative z-10 max-w-2xl">
          <p className="mb-2.5 text-[10px] font-extrabold uppercase tracking-[0.15em] text-[#80d5ce]">
            FO COM UES ILIAD · À vos côtés
          </p>
          <h1
            id="home-welcome-title"
            className="text-balance text-[clamp(28px,3.4vw,43px)] font-extrabold leading-[1.08] tracking-[-0.04em] text-white"
          >
            {firstName ? `Bonjour ${firstName},` : "Bonjour,"}
            <br />
            <span className="text-[#f5b5b8]">bienvenue dans votre espace.</span>
          </h1>
          <p className="mt-4 max-w-[520px] text-[13px] leading-[1.65] text-[#d0d9e3]">
            {heroSubtitle}
          </p>
        </div>

        <div
          aria-hidden="true"
          className="relative mr-2 hidden h-[160px] w-[190px] shrink-0 place-items-center sm:grid md:mr-8"
        >
          <div className="absolute h-[110px] w-[110px] rounded-full border border-white/30 shadow-[0_0_0_16px_rgba(255,255,255,0.04),0_0_0_34px_rgba(255,255,255,0.03)] md:h-[150px] md:w-[150px]" />
          <div className="grid h-[70px] w-[70px] -rotate-[8deg] place-items-center rounded-[22px] bg-[linear-gradient(145deg,#dc2626,#a51e2b)] text-white shadow-[0_15px_35px_rgba(8,15,28,0.4)] md:h-[88px] md:w-[88px] md:rounded-[26px]">
            <UsersRound className="h-9 w-9 md:h-12 md:w-12" strokeWidth={1.7} />
          </div>
          <span className="absolute top-3 right-9 h-3 w-3 rounded-full border-[3px] border-[#19384a] bg-[#54c6ba]" />
          <span className="absolute bottom-4 left-7 h-3 w-3 rounded-full border-[3px] border-[#19384a] bg-[#f3b1b2]" />
        </div>
      </section>

      {/* 3-column services strip */}
      <section aria-label="Services FO COM" className="mt-4 mb-8 grid grid-cols-1 gap-3 sm:grid-cols-3">
        {PILLARS.map(({ title, detail, to, icon: Icon, tone }) => (
          <Link
            key={title}
            to={to}
            className="flex min-h-[72px] items-center gap-3 rounded-[12px] border border-[#e9edf2] bg-white p-3.5 transition-colors hover:border-[#b9ded9]"
          >
            <span className={`grid h-[39px] w-[39px] shrink-0 place-items-center rounded-[10px] ${tone}`}>
              <Icon className="h-[19px] w-[19px]" strokeWidth={1.9} />
            </span>
            <span className="min-w-0">
              <strong className="block text-[12px] font-bold text-[#17243a]">{title}</strong>
              <small className="mt-0.5 block text-[11px] text-[#8a96a5]">{detail}</small>
            </span>
            <ChevronRight className="ml-auto h-[17px] w-[17px] shrink-0 text-[#b6c0cb]" />
          </Link>
        ))}
      </section>

      {/* Quick actions */}
      <section aria-labelledby="home-shortcuts-title" className="mb-8">
        <div className="mb-3.5 flex items-end justify-between gap-4">
          <div>
            <p className="mb-1 text-[9px] font-extrabold uppercase tracking-[0.15em] text-[#0d9488]">
              Accès directs
            </p>
            <h2
              id="home-shortcuts-title"
              className="text-[19px] font-extrabold tracking-[-0.025em] text-[#17243a]"
            >
              Comment pouvons-nous vous aider ?
            </h2>
          </div>
          <span className="hidden text-[11px] text-[#929eac] sm:inline">Services FO COM</span>
        </div>

        <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
          {SHORTCUTS.map(({ title, detail, to, icon: Icon, tone }) => (
            <Link
              key={title}
              to={to}
              className="group flex min-h-[75px] items-center gap-3.5 rounded-[12px] border border-[#e9edf2] bg-white p-3.5 transition-all duration-150 hover:-translate-y-0.5 hover:border-[#b9ded9] hover:shadow-[0_8px_20px_rgba(28,52,64,0.05)]"
            >
              <span className={`grid h-10 w-10 shrink-0 place-items-center rounded-[11px] ${tone}`}>
                <Icon className="h-5 w-5" strokeWidth={1.9} />
              </span>
              <span className="min-w-0 flex-1">
                <strong className="block text-[13px] font-bold text-[#17243a]">{title}</strong>
                <small className="mt-0.5 block text-[11px] text-[#8a96a5]">{detail}</small>
              </span>
              <ArrowRight className="h-[17px] w-[17px] shrink-0 text-[#aab4c0] transition-transform group-hover:translate-x-0.5 group-hover:text-[#0d9488]" />
            </Link>
          ))}
        </div>
      </section>

      {/* Agenda & Permanences */}
      <section aria-label="Agenda et permanences publiques" className="mb-8 grid grid-cols-1 gap-3.5 md:grid-cols-2">
        <div className="min-w-0 rounded-[13px] border border-[#e9edf2] bg-white p-5">
          <div className="mb-2.5 flex items-end justify-between gap-3">
            <div>
              <p className="mb-1 text-[9px] font-extrabold uppercase tracking-[0.15em] text-[#0d9488]">
                À venir
              </p>
              <h2 className="text-[18px] font-extrabold tracking-[-0.025em] text-[#17243a]">
                Prochains événements
              </h2>
            </div>
            <Link
              to="/agenda"
              className="inline-flex shrink-0 items-center gap-1 whitespace-nowrap text-[11px] font-bold text-[#c92832] hover:opacity-80"
            >
              Agenda <ArrowRight className="h-3.5 w-3.5" />
            </Link>
          </div>

          {eventsLoading ? (
            <div className="space-y-3 pt-2">
              {[0, 1].map((n) => (
                <div key={n} className="h-12 animate-pulse rounded-lg bg-[#f5f7fa]" />
              ))}
            </div>
          ) : !isSupabaseConfigured ? (
            <p className="border-t border-[#f0f2f5] py-4 text-[12px] text-[#8a96a5]">
              L'agenda en ligne sera affiché dès que la connexion aux données publiques sera active.
            </p>
          ) : eventsError ? (
            <p className="border-t border-[#f0f2f5] py-4 text-[12px] text-[#8a96a5]">
              Impossible de charger les prochains événements pour le moment.
            </p>
          ) : events.length === 0 ? (
            <p className="border-t border-[#f0f2f5] py-4 text-[12px] text-[#8a96a5]">
              Aucun événement public à venir.
            </p>
          ) : (
            events.map((event) => (
              <Link
                key={event.id}
                to="/agenda"
                className="flex items-center gap-3.5 border-t border-[#f0f2f5] py-3 transition-colors hover:bg-[#fafbfc]"
              >
                <time className="tabular-nums w-12 shrink-0 text-[12px] font-extrabold capitalize text-[#0d817a]">
                  {formatShortParisDate(event.start_date)}
                </time>
                <span className="min-w-0 flex-1">
                  <strong className="block truncate text-[12px] font-bold leading-snug text-[#17243a]">
                    {event.title}
                  </strong>
                  <small className="mt-0.5 block truncate text-[11px] text-[#8a96a5]">
                    {formatEventMeta(event)}
                  </small>
                </span>
              </Link>
            ))
          )}
        </div>

        <div className="min-w-0 rounded-[13px] border border-[#e9edf2] bg-white p-5">
          <div className="mb-2.5 flex items-end justify-between gap-3">
            <div>
              <p className="mb-1 text-[9px] font-extrabold uppercase tracking-[0.15em] text-[#0d9488]">
                Rendez-vous
              </p>
              <h2 className="text-[18px] font-extrabold tracking-[-0.025em] text-[#17243a]">
                Permanences FO COM
              </h2>
            </div>
            <Link
              to="/permanences"
              className="inline-flex shrink-0 items-center gap-1 whitespace-nowrap text-[11px] font-bold text-[#c92832] hover:opacity-80"
            >
              Détails <ArrowRight className="h-3.5 w-3.5" />
            </Link>
          </div>

          {permanencesLoading ? (
            <div className="space-y-3 pt-2">
              {[0, 1].map((n) => (
                <div key={n} className="h-12 animate-pulse rounded-lg bg-[#f5f7fa]" />
              ))}
            </div>
          ) : !isSupabaseConfigured ? (
            <p className="border-t border-[#f0f2f5] py-4 text-[12px] text-[#8a96a5]">
              Les permanences seront affichées dès que la connexion aux données publiques sera active.
            </p>
          ) : permanencesError ? (
            <p className="border-t border-[#f0f2f5] py-4 text-[12px] text-[#8a96a5]">
              Impossible de charger les permanences pour le moment.
            </p>
          ) : permanences.length === 0 ? (
            <p className="border-t border-[#f0f2f5] py-4 text-[12px] text-[#8a96a5]">
              Aucune permanence publiée à venir.
            </p>
          ) : (
            permanences.map((item) => {
              const place =
                item.lieu ||
                (item.visio_lien
                  ? "Visioconférence"
                  : item.type === "collective"
                    ? "Permanence collective"
                    : "Permanence individuelle");
              return (
                <Link
                  key={item.id}
                  to="/permanences"
                  className="flex items-center gap-3.5 border-t border-[#f0f2f5] py-3 transition-colors hover:bg-[#fafbfc]"
                >
                  <time className="tabular-nums w-12 shrink-0 text-[12px] font-extrabold capitalize text-[#0d817a]">
                    {formatPermanenceDate(item.date_permanence)}
                  </time>
                  <span className="min-w-0 flex-1">
                    <strong className="block truncate text-[12px] font-bold leading-snug text-[#17243a]">
                      {item.titre}
                    </strong>
                    <small className="mt-0.5 block truncate text-[11px] text-[#8a96a5]">
                      {item.heure_debut.slice(0, 5)}–{item.heure_fin.slice(0, 5)} · {place}
                    </small>
                  </span>
                </Link>
              );
            })
          )}
        </div>
      </section>

      {/* Latest news & solidarity card */}
      <section className="grid grid-cols-1 gap-3.5 lg:grid-cols-[minmax(0,1.55fr)_minmax(260px,0.8fr)]">
        <div className="min-w-0 rounded-[13px] border border-[#e9edf2] bg-white p-5">
          <div className="mb-2.5 flex items-end justify-between gap-3">
            <div>
              <p className="mb-1 text-[9px] font-extrabold uppercase tracking-[0.15em] text-[#0d9488]">
                À la une
              </p>
              <h2 className="text-[18px] font-extrabold tracking-[-0.025em] text-[#17243a]">
                Les dernières actualités
              </h2>
            </div>
            <Link
              to="/actualites"
              className="inline-flex shrink-0 items-center gap-1 whitespace-nowrap text-[11px] font-bold text-[#c92832] hover:opacity-80"
            >
              Tout voir <ArrowRight className="h-3.5 w-3.5" />
            </Link>
          </div>

          {articlesLoading ? (
            <div className="space-y-3 pt-2">
              {[0, 1, 2].map((n) => (
                <div key={n} className="h-14 animate-pulse rounded-lg bg-[#f5f7fa]" />
              ))}
            </div>
          ) : !isSupabaseConfigured ? (
            <p className="border-t border-[#f0f2f5] py-4 text-[12px] text-[#8a96a5]">
              Les dernières actualités seront affichées dès que la connexion aux données publiques sera active.
            </p>
          ) : articlesError ? (
            <p className="border-t border-[#f0f2f5] py-4 text-[12px] text-[#8a96a5]">
              Impossible de charger les actualités pour le moment.
            </p>
          ) : articles.length === 0 ? (
            <p className="border-t border-[#f0f2f5] py-4 text-[12px] text-[#8a96a5]">
              Aucune actualité publiée pour le moment.
            </p>
          ) : (
            articles.map((article) => {
              const cat = getCategoryMeta(article.category);
              const dateLabel = formatEditorialDate(article.published_at || article.created_at);
              return (
                <Link
                  key={article.id}
                  to={article.slug ? `/actualites/${article.slug}` : "/actualites"}
                  className="group flex items-center gap-3 border-t border-[#f0f2f5] py-3 transition-colors hover:bg-[#fafbfc]"
                >
                  <span className="grid h-[37px] w-[37px] shrink-0 place-items-center rounded-[9px] bg-[#f1f5f8] text-[#637c91]">
                    <Newspaper className="h-[18px] w-[18px]" strokeWidth={1.8} />
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="block text-[10px] font-bold text-[#0d9488]">
                      {cat?.label ?? "Actualité"}
                    </span>
                    <strong className="mt-0.5 block truncate text-[12px] font-bold leading-snug text-[#17243a] group-hover:text-[#c91f2b]">
                      {article.title || "Publication FO COM"}
                    </strong>
                    {dateLabel && (
                      <time className="mt-0.5 block text-[10px] text-[#8a96a5]">{dateLabel}</time>
                    )}
                  </span>
                  <ChevronRight className="h-4 w-4 shrink-0 text-[#b4bdc8]" />
                </Link>
              );
            })
          )}
        </div>

        <aside className="flex flex-col justify-between rounded-[13px] bg-[linear-gradient(145deg,#0e756f,#104d58)] p-6 text-white">
          <div>
            <span className="mb-4 grid h-[43px] w-[43px] place-items-center rounded-[12px] bg-white/15">
              <Handshake className="h-[22px] w-[22px]" strokeWidth={1.8} />
            </span>
            <p className="mb-2 text-[9px] font-extrabold uppercase tracking-[0.15em] text-[#a4e1d9]">
              Collectif · Proximité · Action
            </p>
            <h2 className="text-balance text-[21px] font-extrabold leading-[1.2] tracking-[-0.02em] text-white">
              Ensemble, faisons avancer vos droits.
            </h2>
            <p className="mt-3 text-[12px] leading-[1.65] text-[#d0e7e4]">
              Écouter, informer et défendre chaque salarié : c'est l'engagement de FO COM au quotidien.
            </p>
          </div>
          <Link
            to="/le-syndicat"
            className="mt-5 inline-flex items-center gap-2 text-[12px] font-extrabold text-white hover:underline"
          >
            Découvrir FO COM <ArrowRight className="h-[15px] w-[15px]" />
          </Link>
        </aside>
      </section>

      {/* Clean footer */}
      <footer className="mt-6 flex flex-col justify-between gap-3 border-t border-[#e9edf2] pt-5 text-[11px] text-[#8792a0] sm:flex-row sm:items-center">
        <span>© 2026 FO COM UES ILIAD · À vos côtés, concrètement.</span>
        <nav aria-label="Liens utiles" className="flex flex-wrap items-center gap-x-4 gap-y-1.5">
          <Link to="/nao2026" className="hover:text-[#17243a]">NAO 2026</Link>
          <Link to="/bilan-mandat" className="hover:text-[#17243a]">Bilan</Link>
          <Link to="/newsletter" className="hover:text-[#17243a]">Newsletter</Link>
          <Link to="/rgpd" className="hover:text-[#17243a]">RGPD</Link>
          <Link to="/mentions-legales" className="hover:text-[#17243a]">Mentions légales</Link>
          <Link to="/contact" className="font-semibold text-[#0d817a] hover:underline">Contact</Link>
        </nav>
      </footer>
    </div>
  );
}
