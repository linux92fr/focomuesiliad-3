import {
  AlertCircle,
  BarChart3,
  Calendar,
  FileText,
  Folder,
  FolderOpen,
  LayoutDashboard,
  Mail,
  Newspaper,
  Scale,
  Settings,
  Shield,
  UserCircle,
  UserPlus,
  Users,
} from "lucide-react";
import { adminPath } from "@/lib/adminPath";

export type PublicNavigationItem = {
  to: string;
  label: string;
  icon: typeof LayoutDashboard;
  end?: boolean;
  highlight?: boolean;
  requiresAuth?: boolean;
  requiresAdmin?: boolean;
};

export const publicNavigationSections = [
  {
    label: "Principal",
    items: [
      { to: "/", label: "Accueil", icon: LayoutDashboard, end: true },
      { to: "/le-syndicat", label: "Le syndicat", icon: Users },
      { to: "/actualites", label: "Actualités", icon: Newspaper },
      { to: "/nao2026", label: "NAO 2026", icon: Scale },
      { to: "/bilan-mandat", label: "Bilan", icon: BarChart3 },
      { to: "/vos-droits", label: "Vos droits", icon: Shield },
    ],
  },
  {
    label: "Agir",
    items: [
      { to: "/adhesion", label: "Adhérer", icon: UserPlus, highlight: true },
      { to: "/mes-reclamations", label: "Mes demandes", icon: AlertCircle, requiresAuth: true },
      { to: "/permanences", label: "Permanences FO", icon: Calendar, highlight: true },
      { to: "/mes-documents", label: "Mes documents", icon: Folder, requiresAuth: true },
      { to: "/espace-documents", label: "Espace documents", icon: FileText, requiresAuth: true },
      { to: "/profil", label: "Espace adhérent", icon: UserCircle },
    ],
  },
  {
    label: "Plus",
    items: [
      { to: "/agenda", label: "Agenda", icon: Calendar },
      { to: "/documents-utiles", label: "Documents", icon: FolderOpen },
      { to: "/contact", label: "Contact", icon: Mail },
      { to: "/newsletter", label: "Newsletter", icon: Mail, highlight: true },
      { to: adminPath(), label: "Admin", icon: Settings, requiresAdmin: true },
    ],
  },
] satisfies { label: string; items: PublicNavigationItem[] }[];

export const publicNavigationItems = publicNavigationSections.flatMap((section) => section.items);

export function getVisibleNavigationItems<T extends PublicNavigationItem>(
  items: T[],
  isAuthenticated: boolean,
  isAdmin: boolean,
) {
  return items.filter((item) =>
    (!item.requiresAuth || isAuthenticated) && (!item.requiresAdmin || isAdmin)
  );
}

export const publicSearchLinks = [
  { label: "Le syndicat", href: "/le-syndicat" },
  { label: "Élections CSE 2026", href: "/elections" },
  { label: "Négociation Annuelle (NAO 2026)", href: "/nao2026" },
  { label: "Bilan de mandat 2022–2026", href: "/bilan-mandat" },
  { label: "Vos droits", href: "/vos-droits" },
  { label: "Documents utiles", href: "/documents-utiles" },
  { label: "Adhésion — Nous rejoindre", href: "/adhesion" },
  { label: "FAQ", href: "/faq" },
  { label: "Contact", href: "/contact" },
  { label: "Actualités", href: "/actualites" },
  { label: "Accord GEPP", href: "/accords/gepp" },
  { label: "Simulateur mobilité", href: "/simulateur-mobilite" },
  { label: "Simulateur prime variable", href: "/simulateur-prime-variable" },
  { label: "Sondages", href: "/sondages" },
  { label: "Agenda", href: "/agenda" },
  { label: "Mon profil", href: "/profil" },
  { label: "Mes documents", href: "/mes-documents" },
  { label: "Notifications", href: "/notifications" },
  { label: "Permanences FO", href: "/permanences" },
  { label: "Newsletter", href: "/newsletter" },
];
