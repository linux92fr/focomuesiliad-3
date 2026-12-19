import { Link, useLocation } from "react-router-dom";
import { ArrowRight, CircleHelp } from "lucide-react";
import { useAuth } from "@/hooks/useAuth";
import { useAdminAuth } from "@/contexts/AdminAuthContext";
import { getVisibleNavigationItems, publicNavigationSections } from "@/config/publicNavigation";
import type { PublicNavigationItem } from "@/config/publicNavigation";

function NavItem({ item }: { item: PublicNavigationItem }) {
  const location = useLocation();
  const Icon = item.icon;
  const isActive = item.end
    ? location.pathname === item.to
    : location.pathname === item.to || location.pathname.startsWith(`${item.to}/`);

  return (
    <Link
      to={item.to}
      aria-current={isActive ? "page" : undefined}
      className={`my-0.5 flex items-center gap-3 rounded-[9px] px-3 py-[10px] text-[13px] font-semibold transition-colors whitespace-nowrap ${
        isActive
          ? "bg-[#fff1f1] text-[#c91f2b]"
          : "text-[#68778a] hover:bg-[#fff1f1] hover:text-[#c91f2b]"
      }`}
    >
      <Icon className="h-[17px] w-[17px] shrink-0" strokeWidth={1.8} />
      <span className="truncate">{item.label}</span>
    </Link>
  );
}

const Sidebar = () => {
  const { user } = useAuth();
  const { isAuthenticated: isAdmin } = useAdminAuth();

  return (
    <aside
      aria-label="Navigation principale"
      className="hidden h-screen w-[252px] shrink-0 flex-col border-r border-[#e8edf2] bg-white px-[18px] py-[27px] lg:flex"
    >
      <Link to="/" className="flex items-center gap-[11px] px-[9px] pb-9" aria-label="FO COM - accueil">
        <span className="grid h-[42px] w-[42px] shrink-0 place-items-center rounded-tl-[12px] rounded-tr-[5px] rounded-br-[12px] rounded-bl-[5px] bg-[#dc2626] text-[16px] font-black tracking-tight text-white">
          FO
        </span>
        <span className="min-w-0">
          <strong className="block text-[15px] font-extrabold leading-tight tracking-[0.04em] text-[#17243a]">
            FO COM
          </strong>
          <small className="mt-[3px] block text-[9px] font-bold tracking-[0.18em] text-[#8995a5]">
            UES ILIAD
          </small>
        </span>
      </Link>

      <nav className="flex-1 overflow-y-auto" aria-label="Menu latéral">
        {publicNavigationSections.map((section, idx) => {
          const items = getVisibleNavigationItems(section.items, Boolean(user), isAdmin);
          if (items.length === 0) return null;
          return (
            <div key={section.label} className={idx > 0 ? "mt-7" : ""}>
              <p className="mb-[11px] px-[11px] text-[9px] font-extrabold uppercase tracking-[0.14em] text-[#9aa5b3]">
                {section.label}
              </p>
              {items.map((item) => (
                <NavItem key={item.to} item={item} />
              ))}
            </div>
          );
        })}
      </nav>

      <div className="mt-auto pt-6">
        <div className="flex gap-2.5 rounded-[12px] border border-[#edf0f3] px-2.5 py-3.5 text-[#0d9488]">
          <CircleHelp className="mt-0.5 h-[18px] w-[18px] shrink-0" />
          <span className="min-w-0">
            <strong className="block text-[11px] font-bold text-[#243247]">Besoin d'aide ?</strong>
            <small className="mt-1 block text-[10px] leading-[1.45] text-[#8792a0]">
              Les élus FO COM vous accompagnent.
            </small>
          </span>
        </div>
        <Link
          to="/contact"
          className="flex items-center justify-between px-[11px] pt-3.5 pb-0.5 text-[11px] font-bold text-[#c91f2b] transition-opacity hover:opacity-80"
        >
          <span>Contacter FO COM</span>
          <ArrowRight className="h-[15px] w-[15px]" />
        </Link>
      </div>
    </aside>
  );
};

export default Sidebar;
