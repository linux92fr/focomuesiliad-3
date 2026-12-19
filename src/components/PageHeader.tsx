import { useEffect, useMemo, useRef, useState } from "react";
import { Link, useLocation, useNavigate } from "react-router-dom";
import {
  ArrowRight,
  Bell,
  ChevronRight,
  Folder,
  Lock,
  LogOut,
  Menu,
  Search,
  Settings,
  User,
  X,
} from "lucide-react";
import { isSupabaseConfigured, supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/hooks/useAuth";
import { useAdminAuth } from "@/contexts/AdminAuthContext";
import { adminPath } from "@/lib/adminPath";
import AuthModal from "@/components/AuthModal";
import {
  getRouteTitle,
  getVisibleNavigationItems,
  publicNavigationSections,
  publicSearchLinks,
} from "@/config/publicNavigation";

export default function PageHeader() {
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [searchFocused, setSearchFocused] = useState(false);
  const [unreadCount, setUnreadCount] = useState(0);
  const [userMenuOpen, setUserMenuOpen] = useState(false);
  const [authOpen, setAuthOpen] = useState(false);
  const [avatarUrl, setAvatarUrl] = useState<string | null>(null);
  const searchContainerRef = useRef<HTMLDivElement>(null);
  const searchInputRef = useRef<HTMLInputElement>(null);
  const userMenuRef = useRef<HTMLDivElement>(null);
  const navigate = useNavigate();
  const location = useLocation();
  const { user, signOut } = useAuth();
  const { isAuthenticated: isAdmin } = useAdminAuth();

  const currentTitle = getRouteTitle(location.pathname);

  const initials = user
    ? (user.user_metadata?.display_name?.substring(0, 1) || user.email?.substring(0, 1) || "A").toUpperCase()
    : "A";

  useEffect(() => {
    if (!isSupabaseConfigured || !user?.email) {
      return;
    }
    let cancelled = false;
    const fetchAvatar = async () => {
      const { data } = await supabase
        .from("profiles")
        .select("avatar_url")
        .eq("email", user.email!)
        .maybeSingle();
      if (!cancelled) setAvatarUrl(data?.avatar_url || null);
    };
    void fetchAvatar();
    return () => {
      cancelled = true;
    };
  }, [user]);

  useEffect(() => {
    if (!isSupabaseConfigured) return;
    let channel: ReturnType<typeof supabase.channel> | null = null;
    const fetchUnread = async () => {
      const {
        data: { session },
      } = await supabase.auth.getSession();
      if (!session?.user) {
        setUnreadCount(0);
        return;
      }
      const { count, error } = await supabase
        .from("notifications")
        .select("id", { count: "exact" })
        .eq("user_id", session.user.id)
        .eq("is_read", false)
        .eq("archived", false)
        .limit(1);

      if (error) {
        console.warn("Impossible de compter les notifications non lues", error);
        setUnreadCount(0);
        return;
      }
      setUnreadCount(count ?? 0);
    };
    void fetchUnread();
    channel = supabase
      .channel("notifications-header")
      .on("postgres_changes", { event: "*", schema: "public", table: "notifications" }, () => {
        void fetchUnread();
      })
      .subscribe();
    const {
      data: { subscription },
    } = supabase.auth.onAuthStateChange(() => {
      void fetchUnread();
    });
    return () => {
      subscription.unsubscribe();
      if (channel) supabase.removeChannel(channel);
    };
  }, []);

  useEffect(() => {
    const handler = (e: MouseEvent) => {
      if (userMenuRef.current && !userMenuRef.current.contains(e.target as Node)) {
        setUserMenuOpen(false);
      }
      if (searchContainerRef.current && !searchContainerRef.current.contains(e.target as Node)) {
        setSearchFocused(false);
      }
    };
    document.addEventListener("mousedown", handler);
    return () => document.removeEventListener("mousedown", handler);
  }, []);

  useEffect(() => {
    const handler = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        searchInputRef.current?.focus();
        setSearchFocused(true);
      }
      if (e.key === "Escape") {
        setSearchFocused(false);
        setUserMenuOpen(false);
        setMobileMenuOpen(false);
        searchInputRef.current?.blur();
      }
    };
    window.addEventListener("keydown", handler);
    return () => window.removeEventListener("keydown", handler);
  }, []);

  const searchResults = useMemo(() => {
    const normalized = query.trim().toLocaleLowerCase("fr");
    if (!normalized) return publicSearchLinks.slice(0, 6);
    return publicSearchLinks.filter((link) =>
      link.label.toLocaleLowerCase("fr").includes(normalized),
    );
  }, [query]);

  const handleSelectResult = (href: string) => {
    setQuery("");
    setSearchFocused(false);
    navigate(href);
  };

  const handleSignOut = async () => {
    setUserMenuOpen(false);
    setAvatarUrl(null);
    await signOut();
    navigate("/");
  };

  return (
    <>
      <header className="sticky top-0 z-40 shrink-0 border-b border-[#e9edf2] bg-white/95 backdrop-blur-md">
        <div className="flex h-[60px] items-center justify-between gap-3 px-4 md:h-[70px] md:gap-5 md:px-[clamp(22px,4vw,60px)]">
          <div className="flex min-w-0 items-center gap-2.5">
            <button
              type="button"
              onClick={() => setMobileMenuOpen((v) => !v)}
              aria-label={mobileMenuOpen ? "Fermer le menu" : "Ouvrir le menu"}
              className="grid h-9 w-9 shrink-0 place-items-center rounded-lg text-[#26364b] hover:bg-[#f5f7fa] lg:hidden"
            >
              {mobileMenuOpen ? <X className="h-5 w-5" /> : <Menu className="h-5 w-5" />}
            </button>

            <nav aria-label="Fil d'Ariane" className="flex min-w-0 items-center gap-2 text-[11px] text-[#9aa5b3] md:text-[12px]">
              <Link to="/" className="shrink-0 whitespace-nowrap font-medium hover:text-[#17243a]">
                FO COM
              </Link>
              <ChevronRight className="h-3.5 w-3.5 shrink-0 text-[#b4bdc8]" />
              <strong className="truncate font-semibold text-[#26364b]">{currentTitle}</strong>
            </nav>
          </div>

          <div className="flex shrink-0 items-center gap-2 md:gap-3">
            <div ref={searchContainerRef} className="relative">
              <label className="flex h-[34px] w-[min(42vw,220px)] items-center gap-2 rounded-[9px] border border-[#e7ebf0] bg-[#fafbfc] px-2.5 text-[#99a3b0] transition-colors focus-within:border-[#0d9488] focus-within:bg-white sm:h-[37px] sm:w-[min(38vw,340px)] sm:px-3">
                <Search className="h-4 w-4 shrink-0" />
                <input
                  ref={searchInputRef}
                  type="search"
                  aria-label="Rechercher un accès rapide"
                  placeholder="Rechercher un accès rapide…"
                  value={query}
                  onFocus={() => setSearchFocused(true)}
                  onChange={(e) => {
                    setQuery(e.target.value);
                    setSearchFocused(true);
                  }}
                  onKeyDown={(e) => {
                    if (e.key === "Enter" && searchResults.length > 0) {
                      e.preventDefault();
                      handleSelectResult(searchResults[0].href);
                    }
                  }}
                  className="min-w-0 flex-1 bg-transparent text-[11px] text-[#26364b] outline-none placeholder:text-[#99a3b0] sm:text-[12px]"
                />
                {query ? (
                  <button
                    type="button"
                    aria-label="Effacer la recherche"
                    onClick={() => {
                      setQuery("");
                      searchInputRef.current?.focus();
                    }}
                    className="grid h-5 w-5 shrink-0 place-items-center rounded text-[#8792a0] hover:text-[#17243a]"
                  >
                    <X className="h-3.5 w-3.5" />
                  </button>
                ) : (
                  <kbd className="hidden shrink-0 rounded border border-[#e5e9ee] bg-white px-1.5 py-0.5 text-[9px] font-semibold text-[#9aa5b3] sm:inline-block">
                    ⌘ K
                  </kbd>
                )}
              </label>

              {searchFocused && (
                <div
                  role="listbox"
                  aria-label="Accès rapides"
                  className="absolute right-0 top-[calc(100%+8px)] z-50 w-[min(90vw,360px)] overflow-hidden rounded-[12px] border border-[#e8edf2] bg-white shadow-[0_14px_38px_rgba(15,23,42,0.08)]"
                >
                  <p className="border-b border-[#f0f2f5] px-3.5 py-2 text-[10px] font-bold uppercase tracking-[0.1em] text-[#8a96a5]">
                    {query.trim() ? "Résultats" : "Accès rapides"}
                  </p>
                  {searchResults.length > 0 ? (
                    <ul className="max-h-72 overflow-y-auto py-1">
                      {searchResults.map((item) => (
                        <li key={item.href}>
                          <button
                            type="button"
                            onClick={() => handleSelectResult(item.href)}
                            className="flex w-full items-center justify-between gap-3 px-3.5 py-2.5 text-left text-[12px] font-medium text-[#26364b] transition-colors hover:bg-[#f5f7fa] hover:text-[#c91f2b]"
                          >
                            <span className="truncate">{item.label}</span>
                            <ArrowRight className="h-3.5 w-3.5 shrink-0 text-[#b4bdc8]" />
                          </button>
                        </li>
                      ))}
                    </ul>
                  ) : (
                    <p className="px-3.5 py-5 text-center text-[12px] text-[#8a96a5]">
                      Aucun accès ne correspond à « {query} ».
                    </p>
                  )}
                </div>
              )}
            </div>

            {user && (
              <Link
                to="/notifications"
                aria-label={`Notifications${unreadCount > 0 ? ` (${unreadCount} non lues)` : ""}`}
                className="relative grid h-8 w-8 shrink-0 place-items-center rounded-full text-[#68778a] transition-colors hover:bg-[#f5f7fa] hover:text-[#17243a]"
              >
                <Bell className="h-4 w-4" />
                {unreadCount > 0 && (
                  <span className="tabular-nums absolute -top-0.5 -right-0.5 flex h-4 min-w-[16px] items-center justify-center rounded-full bg-[#dc2626] px-1 text-[9px] font-bold text-white ring-2 ring-white">
                    {unreadCount > 99 ? "99+" : unreadCount}
                  </span>
                )}
              </Link>
            )}

            {isAdmin && (
              <Link
                to={adminPath()}
                aria-label="Administration"
                className="hidden h-8 w-8 shrink-0 place-items-center rounded-full text-[#68778a] transition-colors hover:bg-[#f5f7fa] hover:text-[#17243a] sm:grid"
              >
                <Settings className="h-4 w-4" />
              </Link>
            )}

            <div ref={userMenuRef} className="relative">
              <button
                type="button"
                onClick={() => (user ? setUserMenuOpen((v) => !v) : setAuthOpen(true))}
                aria-label={user ? "Menu du compte" : "Se connecter à l'espace adhérent"}
                className="grid h-8 w-8 shrink-0 place-items-center overflow-hidden rounded-full bg-[#e4f4f2] text-[12px] font-extrabold text-[#0d817a] transition-opacity hover:opacity-90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0d9488]"
              >
                {user && avatarUrl ? (
                  <img src={avatarUrl} alt="Avatar" className="h-full w-full object-cover" referrerPolicy="no-referrer" />
                ) : (
                  initials
                )}
              </button>

              {user && userMenuOpen && (
                <div className="absolute right-0 top-[calc(100%+8px)] z-50 w-56 overflow-hidden rounded-[12px] border border-[#e8edf2] bg-white shadow-[0_14px_38px_rgba(15,23,42,0.08)]">
                  <div className="border-b border-[#f0f2f5] px-4 py-3">
                    <p className="text-xs font-bold text-[#17243a]">Mon compte</p>
                    <p className="truncate text-[11px] text-[#8792a0]">{user.email}</p>
                  </div>
                  <div className="py-1">
                    <button
                      type="button"
                      onClick={() => {
                        setUserMenuOpen(false);
                        navigate("/profil");
                      }}
                      className="flex w-full items-center gap-3 px-4 py-2 text-left text-xs font-medium text-[#26364b] hover:bg-[#f5f7fa]"
                    >
                      <User className="h-4 w-4 text-[#8792a0]" /> Mon profil
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setUserMenuOpen(false);
                        navigate("/mes-documents");
                      }}
                      className="flex w-full items-center gap-3 px-4 py-2 text-left text-xs font-medium text-[#26364b] hover:bg-[#f5f7fa]"
                    >
                      <Folder className="h-4 w-4 text-[#8792a0]" /> Mes documents
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setUserMenuOpen(false);
                        navigate("/notifications");
                      }}
                      className="flex w-full items-center gap-3 px-4 py-2 text-left text-xs font-medium text-[#26364b] hover:bg-[#f5f7fa]"
                    >
                      <Bell className="h-4 w-4 text-[#8792a0]" /> Notifications
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setUserMenuOpen(false);
                        navigate("/parametres");
                      }}
                      className="flex w-full items-center gap-3 px-4 py-2 text-left text-xs font-medium text-[#26364b] hover:bg-[#f5f7fa]"
                    >
                      <Lock className="h-4 w-4 text-[#8792a0]" /> Sécurité &amp; paramètres
                    </button>
                  </div>
                  <div className="border-t border-[#f0f2f5] py-1">
                    <button
                      type="button"
                      onClick={() => {
                        void handleSignOut();
                      }}
                      className="flex w-full items-center gap-3 px-4 py-2 text-left text-xs font-medium text-[#c91f2b] hover:bg-[#fff1f1]"
                    >
                      <LogOut className="h-4 w-4" /> Se déconnecter
                    </button>
                  </div>
                </div>
              )}
            </div>
          </div>
        </div>

        {mobileMenuOpen && (
          <div className="grid grid-cols-2 gap-1 border-t border-[#e9edf2] bg-white px-4 py-3 lg:hidden">
            {publicNavigationSections.flatMap((section) =>
              getVisibleNavigationItems(section.items, Boolean(user), isAdmin).map((item) => {
                const Icon = item.icon;
                const isActive = item.end
                  ? location.pathname === item.to
                  : location.pathname === item.to || location.pathname.startsWith(`${item.to}/`);
                return (
                  <Link
                    key={item.to}
                    to={item.to}
                    onClick={() => setMobileMenuOpen(false)}
                    className={`flex items-center gap-2.5 rounded-[9px] px-3 py-2.5 text-[11px] font-semibold transition-colors ${
                      isActive ? "bg-[#fff1f1] text-[#c91f2b]" : "text-[#68778a] hover:bg-[#f5f7fa]"
                    }`}
                  >
                    <Icon className="h-4 w-4 shrink-0" strokeWidth={1.8} />
                    <span className="truncate">{item.label}</span>
                  </Link>
                );
              }),
            )}
          </div>
        )}
      </header>

      <AuthModal open={authOpen} onOpenChange={setAuthOpen} />
    </>
  );
}
