import { NavLink } from "react-router-dom";
import { Bell, Calendar, FolderOpen, MessageSquare, User } from "lucide-react";

const PERSONAL_SPACE_LINKS = [
  { to: "/profil", label: "Mon profil", icon: User, end: true },
  { to: "/mes-reclamations", label: "Mes demandes", icon: MessageSquare },
  { to: "/mes-documents", label: "Mes documents", icon: FolderOpen },
  { to: "/notifications", label: "Notifications", icon: Bell },
  { to: "/permanences", label: "Permanences FO", icon: Calendar },
];

export function PersonalSpaceNav() {
  return (
    <nav
      aria-label="Navigation espace personnel"
      className="flex items-center gap-1.5 overflow-x-auto rounded-2xl border border-slate-200/80 bg-white p-1.5 shadow-sm shadow-slate-900/[0.03]"
    >
      {PERSONAL_SPACE_LINKS.map((item) => {
        const Icon = item.icon;
        return (
          <NavLink
            key={item.to}
            to={item.to}
            end={item.end}
            className={({ isActive }) =>
              `inline-flex shrink-0 items-center gap-2 rounded-xl px-3.5 py-2 text-xs font-semibold transition-colors sm:text-sm ${
                isActive
                  ? "bg-teal-700 text-white shadow-sm"
                  : "text-slate-600 hover:bg-slate-100 hover:text-slate-900"
              }`
            }
          >
            <Icon className="h-4 w-4 shrink-0" />
            <span>{item.label}</span>
          </NavLink>
        );
      })}
    </nav>
  );
}
