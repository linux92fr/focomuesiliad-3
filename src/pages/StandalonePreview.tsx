import { useEffect, useMemo, useState } from "react";
import { supabase } from "@/integrations/supabase/client";
import { Link, useLocation } from "react-router-dom";
import type { ReactNode } from "react";
import {
  ArrowRight, CalendarDays, ChevronRight, CircleHelp, FileText,
  FolderOpen, Handshake, Home, Menu, MessageCircle, Newspaper, Search,
  ShieldCheck, UsersRound, X,
} from "lucide-react";
import "./standalone-preview.css";

const navigation = [
  { label: "Accueil", href: "/nouvel-espace-preview", icon: Home },
  { label: "Actualités", href: "/actualites", icon: Newspaper },
  { label: "Documents utiles", href: "/documents-utiles", icon: FolderOpen },
  { label: "Agenda", href: "/agenda", icon: CalendarDays },
  { label: "Vos droits", href: "/vos-droits", icon: ShieldCheck },
];
const memberNavigation = [
  { label: "Mes demandes", href: "/mes-reclamations", icon: MessageCircle },
  { label: "Permanences", href: "/permanences", icon: CalendarDays },
  { label: "Espace adhérent", href: "/profil", icon: UsersRound },
];
const shortcuts = [
  { label: "Faire une demande", detail: "Créer ou suivre un dossier", href: "/mes-reclamations", icon: MessageCircle, tone: "teal" },
  { label: "Trouver un document", detail: "Accords, modèles et procès-verbaux", href: "/documents-utiles", icon: FileText, tone: "blue" },
  { label: "Consulter mes droits", detail: "Des repères pour agir", href: "/vos-droits", icon: ShieldCheck, tone: "navy" },
  { label: "Adhérer à FO COM", detail: "Rejoindre le collectif", href: "/adhesion", icon: Handshake, tone: "red" },
];
const fallbackNews = [
  { category: "Négociations", title: "NAO 2026 : les revendications FO COM et la suite des échanges", date: "Exemple de publication", href: "/nao2026" },
  { category: "Vie syndicale", title: "Élections CSE : retrouvez les résultats et vos élus", date: "Exemple de publication", href: "/elections" },
  { category: "Droits", title: "Santé au travail : les ressources utiles pour vous accompagner", date: "Exemple de publication", href: "/vos-droits" },
];

function NavLinks({ items, active, getHref }: { items: typeof navigation; active?: string; getHref: (href: string) => string }) {
  return <>{items.map(({ label, href, icon: Icon }) => (
    <Link key={label} to={getHref(href)} className={`fp-demo-navlink ${active === label ? "is-active" : ""}`}>
      <Icon size={17} strokeWidth={1.8} /><span>{label}</span>
    </Link>
  ))}</>;
}

type PreviewNews = { id: string; category: string | null; title: string; published_at: string | null; slug: string };
type PreviewEvent = { id: string; title: string; start_date: string; all_day: boolean | null; location: string | null; event_type: string };
type PreviewPermanence = { id: string; titre: string; type: string; date_permanence: string; heure_debut: string; heure_fin: string; lieu: string | null; visio_lien: string | null };
const formatDate = (value: string, options?: Intl.DateTimeFormatOptions) => new Intl.DateTimeFormat("fr-FR", options ?? { day: "numeric", month: "long", year: "numeric" }).format(new Date(value));
const getEventDetails = (event: PreviewEvent) => {
  const location = event.location?.trim();
  const normalizedLocation = location?.toLocaleLowerCase("fr");
  const hasUsefulLocation = Boolean(location) && !/^(?:a *definir|à *définir|non défini|lieu à définir)$/i.test(normalizedLocation ?? "");
  const normalizedType = `${event.event_type ?? ""} ${event.title ?? ""}`.toLocaleLowerCase("fr");
  const eventTypeLabel = normalizedType.includes("cssct")
    ? "Réunion CSSCT"
    : normalizedType.includes("cse")
      ? "Réunion CSE"
      : normalizedType.includes("réunion") || normalizedType.includes("reunion")
        ? "Réunion"
        : "Événement public";
  return [
    hasUsefulLocation ? location : eventTypeLabel,
    event.all_day ? "Toute la journée" : null,
  ].filter(Boolean).join(" · ");
};

const previewPageTitles: Record<string, string> = {
  "/accueil-historique": "Accueil historique",
  "/adhesion": "Adhésion",
  "/ai": "Assistant IA",
  "/agenda": "Agenda",
  "/actualites": "Actualités",
  "/assistant-juridique": "Assistant juridique",
  "/accords/gepp": "Accord GEPP",
  "/bilan-mandat": "Bilan de mandat",
  "/don": "Faire un don",
  "/don-merci": "Merci pour votre don",
  "/documents-utiles": "Documents utiles",
  "/contact": "Contact",
  "/elections": "Élections",
  "/elections/premier-tour": "Résultats du premier tour",
  "/faq": "FAQ",
  "/judilibre": "Judilibre",
  "/legifrance": "Légifrance",
  "/le-syndicat": "Le syndicat",
  "/mentions-legales": "Mentions légales",
  "/mes-reclamations": "Mes demandes",
  "/newsletter": "Newsletter",
  "/newsletter/unsubscribe": "Désinscription newsletter",
  "/nao2026": "NAO 2026",
  "/permanences": "Permanences",
  "/publications": "Publications",
  "/profil": "Espace adhérent",
  "/rgpd": "Confidentialité",
  "/simulateur-mobilite": "Simulateur mobilité",
  "/simulateur-prime-variable": "Simulateur de prime",
  "/sondages": "Sondages",
  "/vos-droits": "Vos droits",
};

export default function StandalonePreview({ children }: { children?: ReactNode } = {}) {
  const location = useLocation();
  const hasPageContent = Boolean(children);
  const integratedPreview = location.pathname === "/nouvel-espace-preview"
    || new URLSearchParams(location.search).get("preview") === "maquette";
  const homeHref = location.pathname === "/nouvel-espace-preview" ? "/nouvel-espace-preview" : integratedPreview ? "/" : "/nouvel-espace-preview";
  const getHref = (href: string) => {
    if (!integratedPreview) return href;
    const hashIndex = href.indexOf("#");
    const route = hashIndex < 0 ? href : href.slice(0, hashIndex);
    const hash = hashIndex < 0 ? "" : href.slice(hashIndex);
    const [pathname, query = ""] = route.split("?");
    const params = new URLSearchParams(query);
    params.set("preview", "maquette");
    return `${pathname}?${params.toString()}${hash}`;
  };
  const visibleNavigation = navigation.map((item) => item.label === "Accueil" ? { ...item, href: homeHref } : item);
  const pageTitle = hasPageContent
    ? previewPageTitles[location.pathname]
      ?? (location.pathname.startsWith("/actualites/") ? "Actualité" : location.pathname.startsWith("/publications/") ? "Publication" : "Services FO COM")
    : "Accueil";
  const activePageTitle = location.pathname.startsWith("/actualites/")
    ? "Actualités"
    : location.pathname.startsWith("/publications/")
      ? "Publications"
      : pageTitle;
  const isCurrentPath = (href: string) => location.pathname === href
    || (href !== "/" && location.pathname.startsWith(`${href}/`));
  const [query, setQuery] = useState("");
  const [mobileOpen, setMobileOpen] = useState(false);
  const [liveNews, setLiveNews] = useState<PreviewNews[]>([]);
  const [events, setEvents] = useState<PreviewEvent[]>([]);
  const [permanences, setPermanences] = useState<PreviewPermanence[]>([]);
  const [dataStatus, setDataStatus] = useState<"loading" | "live" | "fallback">(hasPageContent ? "live" : "loading");
  const [newsStatus, setNewsStatus] = useState<"loading" | "live" | "fallback">(hasPageContent ? "live" : "loading");
  useEffect(() => {
    if (hasPageContent) return;
    let active = true;
    const load = async () => {
      const now = new Date().toISOString(); const today = now.slice(0, 10);
      const [n, e, p] = await Promise.all([
        supabase.from("articles").select("id,title,slug,category,published_at").eq("is_published", true).eq("status", "publie").or("published_at.is.null,published_at.lte." + now).order("published_at", { ascending: false }).limit(3),
        supabase.from("events").select("id,title,start_date,all_day,location,event_type").eq("is_public", true).gte("start_date", now).order("start_date").limit(3),
        supabase.from("permanences").select("id,titre,type,date_permanence,heure_debut,heure_fin,lieu,visio_lien").eq("published", true).neq("statut", "annulee").gte("date_permanence", today).order("date_permanence").limit(3),
      ]);
      if (!active) return;
      if (!n.error) {
        setLiveNews((n.data ?? []) as PreviewNews[]);
        setNewsStatus("live");
      } else {
        setNewsStatus("fallback");
      }
      if (!e.error) setEvents((e.data ?? []) as PreviewEvent[]);
      if (!p.error) setPermanences((p.data ?? []) as PreviewPermanence[]);
      setDataStatus(!n.error && !e.error && !p.error ? "live" : "fallback");
    };
    void load().catch(() => {
      if (active) {
        setDataStatus("fallback");
        setNewsStatus("fallback");
      }
    });
    return () => { active = false; };
  }, [hasPageContent]);
  const displayedNews = newsStatus === "fallback"
    ? fallbackNews
    : liveNews.map((item) => ({ category: item.category || "Actualité", title: item.title, date: item.published_at ? formatDate(item.published_at) : "Publication FO COM", href: "/actualites/" + item.slug }));
  const filteredShortcuts = useMemo(() => shortcuts.filter((item) =>
    `${item.label} ${item.detail}`.toLocaleLowerCase("fr").includes(query.toLocaleLowerCase("fr"))
  ), [query]);

  return (
    <div className="fp-demo">
      <aside className="fp-demo-sidebar">
        <Link to={getHref(homeHref)} className="fp-demo-brand" aria-label="FO COM - accueil">
          <span className="fp-demo-brand-mark">FO</span><span><strong>FO COM</strong><small>UES ILIAD</small></span>
        </Link>
        <div className="fp-demo-side-label">ESPACE SYNDICAL</div>
        <nav aria-label="Navigation principale"><NavLinks items={visibleNavigation} active={activePageTitle} getHref={getHref} /></nav>
        <div className="fp-demo-side-label fp-demo-member-label">MON ESPACE</div>
        <nav aria-label="Espace adhérent"><NavLinks items={memberNavigation} active={activePageTitle} getHref={getHref} /></nav>
        <div className="fp-demo-sidebar-bottom">
          <div className="fp-demo-help"><CircleHelp size={18}/><span><strong>Besoin d'aide ?</strong><small>Les élus FO COM vous accompagnent.</small></span></div>
          <Link to={getHref("/contact")} className="fp-demo-contact">Contacter FO COM <ArrowRight size={15}/></Link>
        </div>
      </aside>

      <div className="fp-demo-main">
        <header className="fp-demo-topbar">
          <button className="fp-demo-mobile-toggle" onClick={() => setMobileOpen(!mobileOpen)} aria-label={mobileOpen ? "Fermer le menu" : "Ouvrir le menu"}>
            {mobileOpen ? <X size={20}/> : <Menu size={20}/>}
          </button>
          <div className="fp-demo-breadcrumb">FO COM <ChevronRight size={14}/> <strong>{pageTitle}</strong></div>
          <label className="fp-demo-search"><Search size={16}/><input aria-label="Rechercher un accès rapide" placeholder="Rechercher un accès rapide…" value={query} onChange={(e) => setQuery(e.target.value)}/><kbd>⌘ K</kbd></label>
          <Link to={getHref("/profil")} className="fp-demo-avatar" aria-label="Espace adhérent">A</Link>
        </header>
        {mobileOpen && <div className="fp-demo-mobile-panel"><NavLinks items={visibleNavigation} active={activePageTitle} getHref={getHref}/><NavLinks items={memberNavigation} active={activePageTitle} getHref={getHref}/></div>}

        <div className="fp-demo-content">
          <div className="fp-demo-demo-banner"><span/> PRÉVISUALISATION — {dataStatus === "loading" ? "CHARGEMENT DES CONTENUS PUBLICS" : dataStatus === "live" ? "DONNÉES PUBLIQUES EN LECTURE SEULE" : "DONNÉES PARTIELLES — CERTAINS CONTENUS DE SECOURS"} <span className="fp-demo-demo-badge">{dataStatus === "live" ? "LECTURE SEULE" : dataStatus === "loading" ? "APERÇU" : "APERÇU PARTIEL"}</span></div>
          {hasPageContent ? <div className="fp-demo-page-slot min-w-0">{children}</div> : <main className="fp-demo-dashboard">
          <section className="fp-demo-welcome">
            <div><p className="fp-demo-eyebrow">FO COM UES ILIAD · À VOS CÔTÉS</p><h1>Bonjour,<br/><em>bienvenue dans votre espace.</em></h1><p>Vos informations, vos droits et les services FO COM réunis dans un espace plus simple.</p></div>
            <div className="fp-demo-welcome-art" aria-hidden="true"><div className="fp-demo-art-ring"/><div className="fp-demo-art-core"><UsersRound size={48}/></div><span className="fp-demo-art-dot dot-one"/><span className="fp-demo-art-dot dot-two"/></div>
          </section>

          <section className="fp-demo-stat-grid" aria-label="Services FO COM">
            <article className="fp-demo-stat"><span className="fp-demo-stat-icon red"><ShieldCheck size={19}/></span><div><strong>Vos droits</strong><small>Des réponses fiables</small></div><ChevronRight size={17}/></article>
            <article className="fp-demo-stat"><span className="fp-demo-stat-icon teal"><MessageCircle size={19}/></span><div><strong>Un accompagnement</strong><small>À chaque étape</small></div><ChevronRight size={17}/></article>
            <article className="fp-demo-stat"><span className="fp-demo-stat-icon blue"><FileText size={19}/></span><div><strong>Vos ressources</strong><small>Documents et accords</small></div><ChevronRight size={17}/></article>
          </section>

          <section className="fp-demo-section">
            <div className="fp-demo-section-heading"><div><p className="fp-demo-eyebrow">ACCÈS DIRECTS</p><h2>Comment pouvons-nous vous aider ?</h2></div><span>Services FO COM</span></div>
            <div className="fp-demo-shortcuts">
              {filteredShortcuts.map(({label,detail,href,icon:Icon,tone}) => <Link key={label} to={getHref(href)} className="fp-demo-shortcut"><span className={`fp-demo-shortcut-icon ${tone}`}><Icon size={20}/></span><span><strong>{label}</strong><small>{detail}</small></span><ArrowRight size={17}/></Link>)}
              {filteredShortcuts.length === 0 && <p className="fp-demo-empty">Aucun accès rapide ne correspond à « {query} ».</p>}
            </div>
          </section>

          <section className="fp-demo-public-grid" aria-label="Agenda et permanences publiques">
            <div className="fp-demo-public-card"><div className="fp-demo-section-heading"><div><p className="fp-demo-eyebrow">À VENIR</p><h2>Prochains événements</h2></div><Link to={getHref("/agenda")}>Agenda <ArrowRight size={14}/></Link></div>
              {events.length ? events.map((event) => <article className="fp-demo-public-item" key={event.id}><time>{formatDate(event.start_date, { day: "numeric", month: "short" })}</time><span><strong>{event.title}</strong><small>{getEventDetails(event)}</small></span></article>) : <p className="fp-demo-public-empty">{dataStatus === "loading" ? "Chargement…" : "Aucun événement public à venir."}</p>}
            </div>
            <div className="fp-demo-public-card"><div className="fp-demo-section-heading"><div><p className="fp-demo-eyebrow">RENDEZ-VOUS</p><h2>Permanences FO COM</h2></div><Link to={getHref("/permanences")}>Détails <ArrowRight size={14}/></Link></div>
              {permanences.length ? permanences.map((item) => <article className="fp-demo-public-item" key={item.id}><time>{formatDate(item.date_permanence, { day: "numeric", month: "short" })}</time><span><strong>{item.titre}</strong><small>{item.heure_debut.slice(0, 5)}–{item.heure_fin.slice(0, 5)} · {item.lieu || (item.visio_lien ? "Visioconférence" : item.type === "collective" ? "Permanence collective" : "Permanence individuelle")}</small></span></article>) : <p className="fp-demo-public-empty">{dataStatus === "loading" ? "Chargement…" : "Aucune permanence publiée à venir."}</p>}
            </div>
          </section>
          <section className="fp-demo-lower-grid">
            <div className="fp-demo-news-card">
              <div className="fp-demo-section-heading"><div><p className="fp-demo-eyebrow">À LA UNE</p><h2>Les dernières actualités</h2></div><Link to={getHref("/actualites")}>Tout voir <ArrowRight size={14}/></Link></div>
              {displayedNews.map((item) => <Link key={item.title} to={getHref(item.href)} className="fp-demo-news"><span className="fp-demo-news-mark"><Newspaper size={18}/></span><span><small>{item.category}</small><strong>{item.title}</strong><time>{item.date}</time></span><ChevronRight size={16}/></Link>)}
              {newsStatus === "loading" && <p className="fp-demo-news-empty">Chargement des actualités…</p>}
              {newsStatus === "live" && displayedNews.length === 0 && <p className="fp-demo-news-empty">Aucune actualité publiée pour le moment.</p>}
            </div>
            <aside className="fp-demo-solidarity"><span className="fp-demo-solidarity-icon"><Handshake size={23}/></span><p className="fp-demo-eyebrow">COLLECTIF · PROXIMITÉ · ACTION</p><h2>Ensemble, faisons avancer vos droits.</h2><p>Écouter, informer et défendre chaque salarié : c'est l'engagement de FO COM au quotidien.</p><Link to={getHref("/le-syndicat")}>Découvrir FO COM <ArrowRight size={15}/></Link></aside>
          </section>
          <footer className="fp-demo-footer"><span>© 2026 FO COM UES ILIAD</span><span>Aperçu de la nouvelle interface · {dataStatus === "live" ? "Contenus publics en lecture seule" : dataStatus === "loading" ? "Chargement des contenus publics" : "Certains contenus de démonstration peuvent être affichés"}</span><Link to={getHref("/mentions-legales")}>Mentions légales</Link></footer>
          </main>}
        </div>
      </div>
      <nav className="fp-demo-mobile-nav" aria-label="Navigation mobile"><Link to={getHref(homeHref)} aria-current={isCurrentPath(homeHref) ? "page" : undefined} style={{ color: isCurrentPath(homeHref) ? "#0d817a" : "#758397" }}><Home size={18}/><span>Accueil</span></Link><Link to={getHref("/actualites")} aria-current={isCurrentPath("/actualites") ? "page" : undefined} style={{ color: isCurrentPath("/actualites") ? "#0d817a" : "#758397" }}><Newspaper size={18}/><span>Actus</span></Link><Link to={getHref("/mes-reclamations")} aria-current={isCurrentPath("/mes-reclamations") ? "page" : undefined} style={{ color: isCurrentPath("/mes-reclamations") ? "#0d817a" : "#758397" }}><MessageCircle size={18}/><span>Demandes</span></Link><Link to={getHref("/profil")} aria-current={isCurrentPath("/profil") ? "page" : undefined} style={{ color: isCurrentPath("/profil") ? "#0d817a" : "#758397" }}><UsersRound size={18}/><span>Mon espace</span></Link></nav>
    </div>
  );
}
