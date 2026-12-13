import { useEffect, useState } from "react";
import { Link, useLocation } from "react-router-dom";
import type { ReactNode } from "react";
import { supabase } from "@/integrations/supabase/client";
import type { Tables } from "@/integrations/supabase/types";
import logoFocom from "@/assets/logo-focom.png";
import {
  ArrowDownRight,
  ArrowRight,
  Search,
  CalendarDays,
  ChevronRight,
  CircleHelp,
  FileText,
  FolderOpen,
  Handshake,
  Home,
  MessageCircle,
  Newspaper,
  ShieldCheck,
  UsersRound,
} from "lucide-react";
import "./focom-workspace-preview.css";

type NavItem = {
  label: string;
  href: string;
  icon: typeof Home;
  badge?: string;
};

const primaryNavigation: NavItem[] = [
  { label: "Accueil", href: "/", icon: Home },
  { label: "Actualités", href: "/actualites", icon: Newspaper },
  { label: "Documents", href: "/documents-utiles", icon: FolderOpen },
  { label: "Agenda", href: "/agenda", icon: CalendarDays },
  { label: "Vos droits", href: "/vos-droits", icon: ShieldCheck },
];

const memberNavigation: NavItem[] = [
  { label: "Mes demandes", href: "/mes-reclamations", icon: MessageCircle },
  { label: "Permanences", href: "/permanences", icon: CalendarDays },
  { label: "Espace adhérent", href: "/profil", icon: UsersRound },
];

const quickLinks = [
  { label: "Faire une demande", detail: "Créer ou suivre un dossier", href: "/mes-reclamations", icon: MessageCircle, tone: "teal" },
  { label: "Trouver un document", detail: "Accords, modèles et PV", href: "/documents-utiles", icon: FileText, tone: "teal" },
  { label: "Consulter mes droits", detail: "Des réponses pour agir", href: "/vos-droits", icon: ShieldCheck, tone: "navy" },
  { label: "Adhérer à FO COM", detail: "Rejoindre le collectif", href: "/adhesion", icon: Handshake, tone: "red" },
];

type Article = Pick<Tables<"articles">, "id" | "title" | "slug" | "excerpt" | "content" | "category" | "published_at" | "created_at">;
const categoryLabels: Record<string, string> = { actualite: "Actualité", communique: "Communiqué", evenement: "Événement", victoire: "Victoire syndicale" };
const stripHtml = (html: string) => html.replace(/<[^>]*>/g, " ").replace(/\s+/g, " ").trim();
const formatDate = (date: string | null) => date ? new Date(date).toLocaleDateString("fr-FR", { day: "numeric", month: "long", year: "numeric" }) : "";

function NavigationLinks({ items, activePath }: { items: NavItem[]; activePath: string }) {
  return (
    <ul className="focom-preview__nav-list">
      {items.map(({ label, href, icon: Icon, badge }) => {
        const active = href === "/" ? activePath === "/" : activePath === href || activePath.startsWith(`${href}/`);
        return (
        <li key={label}>
          <Link
            className={`focom-preview__nav-link${active ? " is-active" : ""}`}
            to={href}
            aria-current={active ? "page" : undefined}
          >
            <Icon aria-hidden="true" size={18} strokeWidth={1.8} />
            <span>{label}</span>
            {badge && <span className="focom-preview__nav-badge" aria-label={`${badge} demandes à suivre`}>{badge}</span>}
          </Link>
        </li>
        );
      })}
    </ul>
  );
}

/**
 * Shared FO COM workspace shell and data-driven home dashboard. Public routes
 * render inside the same shell so navigation and identity stay consistent.
 */
export default function FocomWorkspacePreview({ children, pageTitle }: { children?: ReactNode; pageTitle?: string } = {}) {
  const location = useLocation();
  const currentPageTitle = pageTitle || primaryNavigation.concat(memberNavigation).find(({ href }) => href !== "/" && (location.pathname === href || location.pathname.startsWith(`${href}/`)))?.label || (location.pathname === "/" ? "Accueil" : "Services FO COM");
  const [articles, setArticles] = useState<Article[]>([]);
  const [articlesLoading, setArticlesLoading] = useState(true);

  useEffect(() => {
    if (children) return;
    let active = true;
    supabase.from("articles")
      .select("id,title,slug,excerpt,content,category,published_at,created_at")
      .eq("is_published", true)
      .order("published_at", { ascending: false, nullsFirst: false })
      .limit(4)
      .then(({ data, error }) => {
        if (!active) return;
        if (error) console.error("Chargement des actualités impossible", error);
        setArticles(data ?? []);
        setArticlesLoading(false);
      })
      .catch((error: unknown) => {
        if (!active) return;
        console.error("Chargement des actualités impossible", error);
        setArticlesLoading(false);
      });
    return () => { active = false; };
  }, [children]);
  const featuredArticle = articles[0];
  const displayDate = new Intl.DateTimeFormat("fr-FR", { weekday: "long", day: "numeric", month: "long", year: "numeric" }).format(new Date());

  return (
    <main className="focom-preview" id="focom-accueil" aria-label="Espace FO COM UES ILIAD">
      <a className="focom-preview__skip-link" href="#focom-contenu">Aller au contenu</a>

      <aside className="focom-preview__sidebar" aria-label="Navigation principale">
        <Link className="focom-preview__brand" to="/" aria-label="FO COM UES ILIAD, accueil">
          <span className="focom-preview__brand-mark"><img src={logoFocom} alt="" /></span>
          <span className="focom-preview__brand-copy"><strong>FOCOM</strong><small>UES ILIAD</small></span>
        </Link>

        <div className="focom-preview__sidebar-group">
          <p className="focom-preview__eyebrow">Mon espace</p>
          <NavigationLinks items={primaryNavigation} activePath={location.pathname} />
        </div>

        <div className="focom-preview__sidebar-separator" />

        <div className="focom-preview__sidebar-group">
          <p className="focom-preview__eyebrow">Mes services</p>
          <NavigationLinks items={memberNavigation} activePath={location.pathname} />
        </div>

        <Link className="focom-preview__help-link" to="/contact">
          <CircleHelp aria-hidden="true" size={18} />
          <span>Aide &amp; contact</span>
          <ArrowDownRight aria-hidden="true" size={15} />
        </Link>

        <Link className="focom-preview__profile" id="focom-profil" to="/profil">
            <span className="focom-preview__avatar" aria-hidden="true">FO</span>
          <span className="focom-preview__profile-copy"><strong>Mon espace</strong><small>Espace adhérent</small></span>
          <span className="focom-preview__profile-dot" aria-hidden="true" />
        </Link>
      </aside>

      <div className="focom-preview__workspace">
        <header className="focom-preview__topbar">
          <div className="focom-preview__breadcrumb" aria-label="Fil d’Ariane">
            <span>FOCOM</span><ChevronRight aria-hidden="true" size={15} /><strong>{currentPageTitle}</strong>
          </div>
          <div className="focom-preview__topbar-actions">
            <Link to="/actualites" className="focom-preview__search" aria-label="Rechercher dans les actualités">
              <Search aria-hidden="true" size={17} /><span>Actualités et informations</span><ArrowRight aria-hidden="true" size={15} />
            </Link>
          </div>
        </header>

        <div className="focom-preview__content" id="focom-contenu">
          {children ? children : <>
          <section className="focom-preview__welcome" aria-labelledby="focom-welcome-title">
            <div className="focom-preview__welcome-copy">
              <p className="focom-preview__date">{displayDate} <span>·</span> FO COM UES ILIAD</p>
              <h1 id="focom-welcome-title">Informer. Défendre.<br />Agir ensemble<span>.</span></h1>
              <p className="focom-preview__welcome-intro">Les informations et démarches utiles aux salariés du groupe, réunies au même endroit.</p>
            </div>
            <div className="focom-preview__solidarity-card" aria-label="À vos côtés, chaque jour">
              <div className="focom-preview__solidarity-orbit focom-preview__solidarity-orbit--one" />
              <div className="focom-preview__solidarity-orbit focom-preview__solidarity-orbit--two" />
              <p>À vos côtés</p>
              <span className="focom-preview__solidarity-rule" />
              <div className="focom-preview__people" aria-hidden="true"><i /><i /><i /></div>
              <span className="focom-preview__mini-flag" aria-hidden="true">FO</span>
            </div>
          </section>

          <section className="focom-preview__summary-grid" aria-label="Accès essentiels">
            <Link to="/actualites" className="focom-preview__summary-card"><span className="focom-preview__summary-icon is-teal"><Newspaper aria-hidden="true" size={20} /></span><div><strong>Actualités</strong><span>Les dernières informations</span></div><span className="focom-preview__summary-trend">Lire</span></Link>
            <Link to="/mes-reclamations" className="focom-preview__summary-card"><span className="focom-preview__summary-icon is-amber"><MessageCircle aria-hidden="true" size={20} /></span><div><strong>Mes demandes</strong><span>Déposer ou suivre un dossier</span></div><span className="focom-preview__status-pill">Accéder</span></Link>
            <Link to="/agenda" className="focom-preview__summary-card"><span className="focom-preview__summary-icon is-teal"><CalendarDays aria-hidden="true" size={20} /></span><div><strong>Agenda</strong><span>Dates et rendez-vous FO COM</span></div><span className="focom-preview__summary-trend">Voir</span></Link>
          </section>

          <section className="focom-preview__feature-grid" aria-label="À la une et rendez-vous">
            <article className="focom-preview__feature-card focom-preview__news-feature" id="focom-actualites">
              <div className="focom-preview__section-heading">
                <div><p className="focom-preview__eyebrow focom-preview__eyebrow--light">LE POINT FO COM</p><h2>À la une</h2></div>
                <Link className="focom-preview__text-link" to="/actualites">Toutes les actualités <ArrowRight aria-hidden="true" size={15} /></Link>
              </div>
              {featuredArticle ? <div className="focom-preview__featured-story">
                <div className="focom-preview__story-art" aria-hidden="true">
                  <div className="focom-preview__story-art-glow" />
                  <div className="focom-preview__story-signal signal-one" />
                  <div className="focom-preview__story-signal signal-two" />
                  <div className="focom-preview__story-person"><span /></div>
                  <span className="focom-preview__story-caption">LE COLLECTIF EN ACTION</span>
                </div>
                <div className="focom-preview__story-copy">
                  <span className="focom-preview__category"><span />{categoryLabels[featuredArticle.category ?? ""] ?? "FO COM"}</span>
                  <h3>{featuredArticle.title || "Actualité FO COM"}</h3>
                  <p>{stripHtml(featuredArticle.excerpt || featuredArticle.content || "Consultez cette actualité pour en savoir plus.").slice(0, 180)}</p>
                  <div className="focom-preview__story-meta"><time>{formatDate(featuredArticle.published_at || featuredArticle.created_at)}</time><Link to={featuredArticle.slug ? `/actualites/${featuredArticle.slug}` : "/actualites"} aria-label={`Lire ${featuredArticle.title ?? "l’actualité"}`}>Lire l’article <ArrowRight aria-hidden="true" size={14} /></Link></div>
                </div>
              </div> : <div className="focom-preview__empty-news" role="status">{articlesLoading ? "Chargement des actualités…" : "Aucune actualité publiée pour le moment."}</div>}
            </article>

            <article className="focom-preview__feature-card focom-preview__appointment-card">
              <div className="focom-preview__section-heading">
                <div><p className="focom-preview__eyebrow focom-preview__eyebrow--light">RESTER EN LIEN</p><h2>Agenda &amp; permanences</h2></div>
                <span className="focom-preview__calendar-icon"><CalendarDays aria-hidden="true" size={17} /></span>
              </div>
              <div className="focom-preview__appointment">
                <div className="focom-preview__date-tile"><CalendarDays aria-hidden="true" size={24} /></div>
                <div><span className="focom-preview__appointment-type">VOS RENDEZ-VOUS FO COM</span><h3>Consultez les dates à venir</h3><p>Agenda social et permanences syndicales</p></div>
              </div>
              <Link className="focom-preview__appointment-link" to="/agenda">Voir l’agenda <ArrowRight aria-hidden="true" size={16} /></Link>
              <p className="focom-preview__appointment-hint">Les informations sont actualisées dans les rubriques dédiées.</p>
            </article>
          </section>

          <section className="focom-preview__quick-section" aria-labelledby="focom-quick-title">
            <div className="focom-preview__section-heading focom-preview__quick-heading">
              <div><p className="focom-preview__eyebrow focom-preview__eyebrow--light">EN UN GESTE</p><h2 id="focom-quick-title">Accès rapides</h2></div>
              <span className="focom-preview__quick-hint">Vos services essentiels</span>
            </div>
            <div className="focom-preview__quick-grid">
              {quickLinks.map(({ label, detail, href, icon: Icon, tone }) => (
                <Link
                  key={label}
                  className="focom-preview__quick-link"
                  to={href}
                >
                  <span className={`focom-preview__quick-icon is-${tone}`}><Icon aria-hidden="true" size={19} strokeWidth={1.8} /></span>
                  <span className="focom-preview__quick-copy"><strong>{label}</strong><small>{detail}</small></span>
                  <ChevronRight className="focom-preview__quick-chevron" aria-hidden="true" size={17} />
                </Link>
              ))}
            </div>
          </section>

          <section className="focom-preview__latest" id="focom-actualites-liste" aria-labelledby="focom-latest-title">
            <div className="focom-preview__section-heading focom-preview__latest-heading">
              <div><p className="focom-preview__eyebrow focom-preview__eyebrow--light">RESTER INFORMÉE</p><h2 id="focom-latest-title">Dernières actualités</h2></div>
              <Link className="focom-preview__text-link" to="/actualites">Voir tout <ArrowRight aria-hidden="true" size={15} /></Link>
            </div>
            <ul className="focom-preview__news-list">
              {articles.slice(1).map((item, index) => (
                <li key={item.id}>
                  <Link className="focom-preview__news-row" to={item.slug ? `/actualites/${item.slug}` : "/actualites"}>
                    <span className={`focom-preview__news-marker is-${["red", "teal", "navy"][index % 3]}`}><FileText aria-hidden="true" size={16} /></span>
                    <span className="focom-preview__news-copy"><small>{categoryLabels[item.category ?? ""] ?? "FO COM"}</small><strong>{item.title}</strong></span>
                    <time>{formatDate(item.published_at || item.created_at)}</time><ChevronRight className="focom-preview__news-chevron" aria-hidden="true" size={16} />
                  </Link>
                </li>
              ))}
              {!articlesLoading && articles.length === 0 && <li className="focom-preview__empty-news">Les prochaines actualités apparaîtront ici.</li>}
            </ul>
          </section>

          <footer className="focom-preview__footer" id="focom-aide">
            <span><span className="focom-preview__footer-mark">FO</span> FO COM UES ILIAD <span>·</span> À vos côtés, concrètement.</span>
            <Link to="/contact">Une question ? Contactez vos élus <ArrowRight aria-hidden="true" size={14} /></Link>
          </footer>
          </>}
        </div>

        <nav className="focom-preview__mobile-nav" aria-label="Navigation mobile">
          {primaryNavigation.slice(0, 4).map(({ label, href, icon: Icon }) => (
            <Link key={label} to={href} aria-current={href === "/" ? location.pathname === "/" ? "page" : undefined : location.pathname === href ? "page" : undefined}>
              <Icon aria-hidden="true" size={19} strokeWidth={1.8} /><span>{label === "Documents" ? "Docs" : label}</span>
            </Link>
          ))}
        </nav>
      </div>
    </main>
  );
}
