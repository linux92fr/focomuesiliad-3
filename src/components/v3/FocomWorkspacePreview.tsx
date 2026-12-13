import {
  ArrowDownRight,
  ArrowRight,
  Bell,
  CalendarDays,
  ChevronRight,
  CircleHelp,
  FileText,
  FolderOpen,
  Handshake,
  Home,
  Menu,
  MessageCircle,
  Newspaper,
  Search,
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
  { label: "Accueil", href: "#focom-accueil", icon: Home },
  { label: "Actualités", href: "#focom-actualites", icon: Newspaper },
  { label: "Documents", href: "#focom-documents", icon: FolderOpen },
  { label: "Agenda", href: "#focom-agenda", icon: CalendarDays },
  { label: "Vos droits", href: "#focom-droits", icon: ShieldCheck },
];

const memberNavigation: NavItem[] = [
  { label: "Mes demandes", href: "#focom-demandes", icon: MessageCircle, badge: "2" },
  { label: "Permanences", href: "#focom-agenda", icon: CalendarDays },
  { label: "Espace adhérent", href: "#focom-espace", icon: UsersRound },
];

const quickLinks = [
  { label: "Faire une demande", detail: "Créer ou suivre un dossier", href: "#focom-demandes", icon: MessageCircle, tone: "teal" },
  { label: "Trouver un document", detail: "Accords, modèles et PV", href: "#focom-documents", icon: FileText, tone: "teal" },
  { label: "Consulter mes droits", detail: "Des réponses pour agir", href: "#focom-droits", icon: ShieldCheck, tone: "navy" },
  { label: "Adhérer à FO COM", detail: "Rejoindre le collectif", href: "#focom-espace", icon: Handshake, tone: "red" },
];

const latestNews = [
  { category: "Négociations", title: "Pouvoir d’achat : les priorités portées par FO COM", date: "12 déc. 2026", tone: "red" },
  { category: "Vie de l’entreprise", title: "Organisation du temps de travail : vos questions, nos réponses", date: "10 déc. 2026", tone: "teal" },
  { category: "Vos droits", title: "Égalité professionnelle : les avancées et les prochaines actions", date: "6 déc. 2026", tone: "navy" },
];

function NavigationLinks({ items }: { items: NavItem[] }) {
  return (
    <ul className="focom-preview__nav-list">
      {items.map(({ label, href, icon: Icon, badge }) => (
        <li key={label}>
          <a
            className={`focom-preview__nav-link${label === "Accueil" ? " is-active" : ""}`}
            href={href}
            aria-current={label === "Accueil" ? "page" : undefined}
          >
            <Icon aria-hidden="true" size={18} strokeWidth={1.8} />
            <span>{label}</span>
            {badge && <span className="focom-preview__nav-badge" aria-label={`${badge} demandes à suivre`}>{badge}</span>}
          </a>
        </li>
      ))}
    </ul>
  );
}

/**
 * A self-contained, data-free presentation of the proposed FOCOM member portal.
 * Static sample content is intentionally visible so the visual direction can be
 * reviewed before any live Supabase data or authorization rules are connected.
 */
export default function FocomWorkspacePreview() {
  return (
    <main className="focom-preview" id="focom-accueil" aria-label="Aperçu du nouvel espace FO COM">
      <a className="focom-preview__skip-link" href="#focom-contenu">Aller au contenu</a>

      <aside className="focom-preview__sidebar" aria-label="Navigation principale">
        <a className="focom-preview__brand" href="#focom-accueil" aria-label="FO COM UES ILIAD, accueil">
          <span className="focom-preview__brand-mark" aria-hidden="true">FO</span>
          <span className="focom-preview__brand-copy"><strong>FOCOM</strong><small>UES ILIAD</small></span>
        </a>

        <div className="focom-preview__sidebar-group">
          <p className="focom-preview__eyebrow">Mon espace</p>
          <NavigationLinks items={primaryNavigation} />
        </div>

        <div className="focom-preview__sidebar-separator" />

        <div className="focom-preview__sidebar-group">
          <p className="focom-preview__eyebrow">Mes services</p>
          <NavigationLinks items={memberNavigation} />
        </div>

        <a className="focom-preview__help-link" href="#focom-aide">
          <CircleHelp aria-hidden="true" size={18} />
          <span>Aide &amp; contact</span>
          <ArrowDownRight aria-hidden="true" size={15} />
        </a>

        <div className="focom-preview__profile" id="focom-profil">
          <span className="focom-preview__avatar" aria-hidden="true">MV</span>
          <span className="focom-preview__profile-copy"><strong>Marie Vasseur</strong><small>Espace adhérent</small></span>
          <span className="focom-preview__profile-dot" aria-label="Connectée" />
        </div>
      </aside>

      <div className="focom-preview__workspace">
        <header className="focom-preview__topbar">
          <div className="focom-preview__breadcrumb" aria-label="Fil d’Ariane">
            <span>FOCOM</span><ChevronRight aria-hidden="true" size={15} /><strong>Accueil</strong>
          </div>
          <div className="focom-preview__topbar-actions">
            <label className="focom-preview__search">
              <Search aria-hidden="true" size={17} />
              <span className="focom-preview__sr-only">Recherche (aperçu statique)</span>
              <input type="search" placeholder="Rechercher une info, un document…" readOnly aria-readonly="true" />
              <kbd aria-hidden="true">⌘ K</kbd>
            </label>
            <button type="button" className="focom-preview__icon-button" aria-label="Notifications (exemple)">
              <Bell aria-hidden="true" size={18} /><span className="focom-preview__notification-dot" />
            </button>
            <button type="button" className="focom-preview__mobile-menu" aria-label="Ouvrir le menu (aperçu)">
              <Menu aria-hidden="true" size={20} />
            </button>
          </div>
        </header>

        <div className="focom-preview__content" id="focom-contenu">
          <div className="focom-preview__demo-note" role="note">
            <span className="focom-preview__demo-dot" />
            Aperçu de la nouvelle identité · données fictives
          </div>

          <section className="focom-preview__welcome" aria-labelledby="focom-welcome-title">
            <div className="focom-preview__welcome-copy">
              <p className="focom-preview__date">VENDREDI 13 DÉCEMBRE 2026 <span>·</span> VOTRE ESPACE FO COM</p>
              <h1 id="focom-welcome-title">Bonjour, Marie<span>.</span></h1>
              <p className="focom-preview__welcome-intro">Les informations et les démarches utiles, réunies au même endroit.</p>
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

          <section className="focom-preview__summary-grid" aria-label="Votre activité récente">
            <article className="focom-preview__summary-card">
              <span className="focom-preview__summary-icon is-teal"><Newspaper aria-hidden="true" size={20} /></span>
              <div><strong>3</strong><span>Actualités récentes</span></div>
              <span className="focom-preview__summary-trend">À lire</span>
            </article>
            <article className="focom-preview__summary-card" id="focom-demandes">
              <span className="focom-preview__summary-icon is-amber"><MessageCircle aria-hidden="true" size={20} /></span>
              <div><strong>2</strong><span>Demandes suivies</span></div>
              <span className="focom-preview__status-pill">En cours</span>
            </article>
            <article className="focom-preview__summary-card" id="focom-agenda">
              <span className="focom-preview__summary-icon is-teal"><CalendarDays aria-hidden="true" size={20} /></span>
              <div><strong>1</strong><span>Prochain rendez-vous</span></div>
              <span className="focom-preview__summary-trend">18 déc.</span>
            </article>
          </section>

          <section className="focom-preview__feature-grid" aria-label="À la une et rendez-vous">
            <article className="focom-preview__feature-card focom-preview__news-feature" id="focom-actualites">
              <div className="focom-preview__section-heading">
                <div><p className="focom-preview__eyebrow focom-preview__eyebrow--light">LE POINT FO COM</p><h2>À la une</h2></div>
                <a className="focom-preview__text-link" href="#focom-actualites-liste">Toutes les actualités <ArrowRight aria-hidden="true" size={15} /></a>
              </div>
              <div className="focom-preview__featured-story">
                <div className="focom-preview__story-art" aria-hidden="true">
                  <div className="focom-preview__story-art-glow" />
                  <div className="focom-preview__story-signal signal-one" />
                  <div className="focom-preview__story-signal signal-two" />
                  <div className="focom-preview__story-person"><span /></div>
                  <span className="focom-preview__story-caption">LE COLLECTIF EN ACTION</span>
                </div>
                <div className="focom-preview__story-copy">
                  <span className="focom-preview__category"><span />NÉGOCIATIONS</span>
                  <h3>Pouvoir d’achat : les priorités portées par FO COM</h3>
                  <p>Les points essentiels à retenir et les prochaines étapes du dialogue social.</p>
                  <div className="focom-preview__story-meta"><time dateTime="2026-12-13">13 décembre 2026</time><a href="#focom-actualites-liste" aria-label="Lire l’article sur le pouvoir d’achat">Lire l’article <ArrowRight aria-hidden="true" size={14} /></a></div>
                </div>
              </div>
            </article>

            <article className="focom-preview__feature-card focom-preview__appointment-card">
              <div className="focom-preview__section-heading">
                <div><p className="focom-preview__eyebrow focom-preview__eyebrow--light">À NOTER</p><h2>Prochain rendez-vous</h2></div>
                <span className="focom-preview__calendar-icon"><CalendarDays aria-hidden="true" size={17} /></span>
              </div>
              <div className="focom-preview__appointment">
                <div className="focom-preview__date-tile"><strong>18</strong><span>DÉC</span></div>
                <div><span className="focom-preview__appointment-type">PERMANENCE EN LIGNE</span><h3>Permanence juridique</h3><p>Jeudi · 12:30 <span>·</span> 30 min</p></div>
              </div>
              <a className="focom-preview__appointment-link" href="#focom-agenda">Voir l’agenda <ArrowRight aria-hidden="true" size={16} /></a>
              <p className="focom-preview__appointment-hint">Réservation et horaires à confirmer dans l’espace adhérent.</p>
            </article>
          </section>

          <section className="focom-preview__quick-section" aria-labelledby="focom-quick-title">
            <div className="focom-preview__section-heading focom-preview__quick-heading">
              <div><p className="focom-preview__eyebrow focom-preview__eyebrow--light">EN UN GESTE</p><h2 id="focom-quick-title">Accès rapides</h2></div>
              <span className="focom-preview__quick-hint">Vos services essentiels</span>
            </div>
            <div className="focom-preview__quick-grid">
              {quickLinks.map(({ label, detail, href, icon: Icon, tone }) => (
                <a
                  key={label}
                  id={label === "Trouver un document" ? "focom-documents" : label === "Consulter mes droits" ? "focom-droits" : label === "Adhérer à FO COM" ? "focom-espace" : undefined}
                  className="focom-preview__quick-link"
                  href={href}
                >
                  <span className={`focom-preview__quick-icon is-${tone}`}><Icon aria-hidden="true" size={19} strokeWidth={1.8} /></span>
                  <span className="focom-preview__quick-copy"><strong>{label}</strong><small>{detail}</small></span>
                  <ChevronRight className="focom-preview__quick-chevron" aria-hidden="true" size={17} />
                </a>
              ))}
            </div>
          </section>

          <section className="focom-preview__latest" id="focom-actualites-liste" aria-labelledby="focom-latest-title">
            <div className="focom-preview__section-heading focom-preview__latest-heading">
              <div><p className="focom-preview__eyebrow focom-preview__eyebrow--light">RESTER INFORMÉE</p><h2 id="focom-latest-title">Dernières actualités</h2></div>
              <a className="focom-preview__text-link" href="#focom-actualites">Voir tout <ArrowRight aria-hidden="true" size={15} /></a>
            </div>
            <ul className="focom-preview__news-list">
              {latestNews.map((item) => (
                <li key={item.title}>
                  <a className="focom-preview__news-row" href="#focom-actualites">
                    <span className={`focom-preview__news-marker is-${item.tone}`}><FileText aria-hidden="true" size={16} /></span>
                    <span className="focom-preview__news-copy"><small>{item.category}</small><strong>{item.title}</strong></span>
                    <time>{item.date}</time><ChevronRight className="focom-preview__news-chevron" aria-hidden="true" size={16} />
                  </a>
                </li>
              ))}
            </ul>
          </section>

          <footer className="focom-preview__footer" id="focom-aide">
            <span><span className="focom-preview__footer-mark">FO</span> FO COM UES ILIAD <span>·</span> À vos côtés, concrètement.</span>
            <a href="#focom-aide">Une question ? Contactez vos élus <ArrowRight aria-hidden="true" size={14} /></a>
          </footer>
        </div>

        <nav className="focom-preview__mobile-nav" aria-label="Navigation mobile">
          {primaryNavigation.slice(0, 4).map(({ label, href, icon: Icon }) => (
            <a key={label} href={href} aria-current={label === "Accueil" ? "page" : undefined}>
              <Icon aria-hidden="true" size={19} strokeWidth={1.8} /><span>{label === "Documents" ? "Docs" : label}</span>
            </a>
          ))}
        </nav>
      </div>
    </main>
  );
}
