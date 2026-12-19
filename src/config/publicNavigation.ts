import {
  CalendarDays,
  FolderOpen,
  Folder,
  Home,
  MessageCircle,
  Newspaper,
  Settings,
  ShieldCheck,
  UsersRound,
} from "lucide-react";
import { adminPath } from "@/lib/adminPath";

export type PublicNavigationItem = {
  to: string;
  label: string;
  icon: typeof Home;
  end?: boolean;
  requiresAuth?: boolean;
  requiresAdmin?: boolean;
};

export const publicNavigationSections: { label: string; items: PublicNavigationItem[] }[] = [
  {
    label: "Espace syndical",
    items: [
      { to: "/", label: "Accueil", icon: Home, end: true },
      { to: "/actualites", label: "Actualités", icon: Newspaper },
      { to: "/documents-utiles", label: "Documents utiles", icon: FolderOpen },
      { to: "/agenda", label: "Agenda", icon: CalendarDays },
      { to: "/vos-droits", label: "Vos droits", icon: ShieldCheck },
    ],
  },
  {
    label: "Mon espace",
    items: [
      { to: "/mes-reclamations", label: "Mes demandes", icon: MessageCircle },
      { to: "/permanences", label: "Permanences", icon: CalendarDays },
      { to: "/mes-documents", label: "Mes documents", icon: Folder, requiresAuth: true },
      { to: "/profil", label: "Espace adhérent", icon: UsersRound },
      { to: adminPath(), label: "Administration", icon: Settings, requiresAdmin: true },
    ],
  },
];

export const publicNavigationItems = publicNavigationSections.flatMap((section) => section.items);

export const mobileBottomNavigationItems: { to: string; label: string; icon: typeof Home; end?: boolean }[] = [
  { to: "/", label: "Accueil", icon: Home, end: true },
  { to: "/actualites", label: "Actus", icon: Newspaper },
  { to: "/mes-reclamations", label: "Demandes", icon: MessageCircle },
  { to: "/profil", label: "Mon espace", icon: UsersRound },
];

export function getVisibleNavigationItems<T extends PublicNavigationItem>(
  items: T[],
  isAuthenticated: boolean,
  isAdmin: boolean,
) {
  return items.filter(
    (item) => (!item.requiresAuth || isAuthenticated) && (!item.requiresAdmin || isAdmin),
  );
}

const ROUTE_TITLES: { match: (path: string) => boolean; label: string }[] = [
  { match: (p) => p === "/" || p === "/accueil-historique", label: "Accueil" },
  { match: (p) => p.startsWith("/actualites"), label: "Actualités" },
  { match: (p) => p.startsWith("/publications"), label: "Publications" },
  { match: (p) => p.startsWith("/documents-utiles"), label: "Documents utiles" },
  { match: (p) => p.startsWith("/agenda"), label: "Agenda" },
  { match: (p) => p.startsWith("/vos-droits"), label: "Vos droits" },
  { match: (p) => p.startsWith("/mes-reclamations"), label: "Mes demandes" },
  { match: (p) => p.startsWith("/permanences"), label: "Permanences" },
  { match: (p) => p.startsWith("/mes-documents"), label: "Mes documents" },
  { match: (p) => p.startsWith("/espace-documents"), label: "Espace documents" },
  { match: (p) => p.startsWith("/notifications"), label: "Notifications" },
  { match: (p) => p.startsWith("/profil"), label: "Espace adhérent" },
  { match: (p) => p.startsWith("/parametres"), label: "Paramètres" },
  { match: (p) => p.startsWith("/le-syndicat"), label: "Le syndicat" },
  { match: (p) => p.startsWith("/adhesion"), label: "Adhérer à FO COM" },
  { match: (p) => p.startsWith("/nao2026"), label: "NAO 2026" },
  { match: (p) => p.startsWith("/bilan-mandat"), label: "Bilan de mandat" },
  { match: (p) => p.startsWith("/elections"), label: "Élections CSE" },
  { match: (p) => p.startsWith("/accords/gepp"), label: "Accord GEPP" },
  { match: (p) => p.startsWith("/simulateur-mobilite"), label: "Simulateur mobilité" },
  { match: (p) => p.startsWith("/simulateur-prime-variable"), label: "Simulateur prime variable" },
  { match: (p) => p.startsWith("/sondages") || p.startsWith("/sondage-cse"), label: "Sondages" },
  { match: (p) => p.startsWith("/newsletter"), label: "Newsletter" },
  { match: (p) => p.startsWith("/assistant-juridique") || p === "/ai", label: "Assistant juridique" },
  { match: (p) => p.startsWith("/legifrance"), label: "Légifrance" },
  { match: (p) => p.startsWith("/judilibre"), label: "Judilibre" },
  { match: (p) => p.startsWith("/faq"), label: "FAQ" },
  { match: (p) => p.startsWith("/contact"), label: "Contact" },
  { match: (p) => p.startsWith("/don"), label: "Soutenir FO COM" },
  { match: (p) => p.startsWith("/mentions-legales"), label: "Mentions légales" },
  { match: (p) => p.startsWith("/rgpd"), label: "RGPD" },
  { match: (p) => p.startsWith("/suppression-donnees"), label: "Suppression des données" },
];

export function getRouteTitle(pathname: string): string {
  return ROUTE_TITLES.find((entry) => entry.match(pathname))?.label ?? "FO COM";
}

export const publicSearchLinks = [
  { label: "Accueil", href: "/" },
  { label: "Actualités", href: "/actualites" },
  { label: "Publications", href: "/publications" },
  { label: "Documents utiles", href: "/documents-utiles" },
  { label: "Agenda", href: "/agenda" },
  { label: "Permanences FO", href: "/permanences" },
  { label: "Vos droits", href: "/vos-droits" },
  { label: "Mes demandes", href: "/mes-reclamations" },
  { label: "Mes documents", href: "/mes-documents" },
  { label: "Notifications", href: "/notifications" },
  { label: "Mon profil / Espace adhérent", href: "/profil" },
  { label: "Adhésion — Nous rejoindre", href: "/adhesion" },
  { label: "Le syndicat", href: "/le-syndicat" },
  { label: "Élections CSE 2026", href: "/elections" },
  { label: "Négociation Annuelle (NAO 2026)", href: "/nao2026" },
  { label: "Bilan de mandat 2022–2026", href: "/bilan-mandat" },
  { label: "Accord GEPP", href: "/accords/gepp" },
  { label: "Simulateur mobilité", href: "/simulateur-mobilite" },
  { label: "Simulateur prime variable", href: "/simulateur-prime-variable" },
  { label: "Assistant juridique", href: "/assistant-juridique" },
  { label: "Sondages", href: "/sondages" },
  { label: "Newsletter", href: "/newsletter" },
  { label: "FAQ", href: "/faq" },
  { label: "Contact", href: "/contact" },
  { label: "Mentions légales", href: "/mentions-legales" },
  { label: "RGPD", href: "/rgpd" },
];
