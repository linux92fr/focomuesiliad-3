import { useState } from "react";
import { NavLink, useLocation } from "react-router-dom";
import { LogIn } from "lucide-react";
import logoFocom from "@/assets/logo-focom.png";
import { useAuth } from "@/hooks/useAuth";
import { useAdminAuth } from "@/contexts/AdminAuthContext";
import AuthModal from "@/components/AuthModal";
import { getVisibleNavigationItems, publicNavigationSections } from "@/config/publicNavigation";
import type { PublicNavigationItem } from "@/config/publicNavigation";

function NavItem({ item, onNavigate }: { item: PublicNavigationItem; onNavigate?: () => void }) {
  const location = useLocation();
  const Icon = item.icon;
  const isActive = item.end ? location.pathname === item.to : location.pathname.startsWith(item.to);

  return (
    <NavLink
      to={item.to}
      end={item.end}
      onClick={onNavigate}
      className={`flex items-center gap-3 rounded-lg px-4 py-3 text-sm font-medium transition-colors ${
        isActive
          ? "bg-secondary text-secondary-foreground"
          : item.highlight
            ? "bg-primary/10 text-primary hover:bg-primary hover:text-primary-foreground"
            : "text-foreground hover:bg-muted"
      }`}
    >
      <Icon className="h-5 w-5 shrink-0" />
      <span className="truncate">{item.label}</span>
    </NavLink>
  );
}

function SidebarContent({ onNavigate }: { onNavigate?: () => void }) {
  const { user } = useAuth();
  const { isAuthenticated: isAdmin } = useAdminAuth();
  const [authOpen, setAuthOpen] = useState(false);

  return (
    <>
      <div className="border-b border-border p-5">
        <div className="flex items-center gap-3">
          <img loading="lazy" src={logoFocom} alt="FOCOM" className="h-12 w-12 object-contain" />
          <div className="min-w-0">
            <div className="font-display text-lg font-black leading-none text-primary">FOCOM</div>
            <div className="mt-1 font-display text-base font-black leading-none text-secondary">UES ILIAD</div>
            <div className="mt-1 text-[9px] font-bold tracking-wider text-muted-foreground">NOTRE FORCE, VOS DROITS</div>
          </div>
        </div>
      </div>

      <nav aria-label="Navigation principale" className="flex-1 space-y-5 overflow-y-auto p-3">
        {publicNavigationSections.map((section) => {
          const items = getVisibleNavigationItems(section.items, Boolean(user), isAdmin);
          if (items.length === 0) return null;
          return (
            <div key={section.label} className="space-y-1">
              <p className="px-4 pb-1 text-[10px] font-black uppercase tracking-wider text-muted-foreground">{section.label}</p>
              {items.map((item) => <NavItem key={item.label} item={item} onNavigate={onNavigate} />)}
            </div>
          );
        })}
        {!user && (
          <button
            type="button"
            onClick={() => { setAuthOpen(true); onNavigate?.(); }}
            className="flex w-full items-center gap-3 rounded-lg px-4 py-3 text-sm font-medium text-foreground hover:bg-muted"
          >
            <LogIn className="h-5 w-5 shrink-0" />
            <span className="truncate">Se connecter</span>
          </button>
        )}
      </nav>

      <div className="border-t border-border bg-muted/30 p-5">
        <p className="text-xs italic leading-relaxed text-muted-foreground">Seul on va plus vite,<br />ensemble on va plus loin.</p>
        <div className="mt-3 text-xs font-black tracking-wider text-primary">FOCOM UES ILIAD</div>
      </div>

      <AuthModal open={authOpen} onOpenChange={setAuthOpen} />
    </>
  );
}

const Sidebar = () => (
  <aside className="hidden h-screen w-64 shrink-0 flex-col border-r border-border bg-card lg:flex">
    <SidebarContent />
  </aside>
);

export default Sidebar;
