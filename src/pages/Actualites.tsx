import { useState, useEffect, useCallback, useMemo } from "react";
import { Link } from "react-router-dom";
import { isSupabaseConfigured, supabase } from "@/integrations/supabase/client";
import { Card, CardContent } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  Calendar,
  Search,
  ArrowRight,
  Newspaper,
  Mail,
  Megaphone,
  Trophy,
  Clock,
  RotateCcw,
  AlertCircle,
  FileText,
  X,
} from "lucide-react";
import { ShareWhatsAppButton } from "@/components/ShareWhatsAppButton";
import { buildArticleShareText } from "@/lib/whatsapp";
import {
  EDITORIAL_CATEGORY_LIST,
  estimateReadingMinutes,
  formatEditorialDate,
  getCategoryMeta,
  getEditorialExcerpt,
  stripHtml,
} from "@/lib/editorial";
import type { Tables } from "@/integrations/supabase/types";

type Article = Tables<"articles">;

const Actualites = () => {
  const [articles, setArticles] = useState<Article[]>([]);
  const [loading, setLoading] = useState(isSupabaseConfigured);
  const [error, setError] = useState(false);
  const [searchQuery, setSearchQuery] = useState("");
  const [selectedCategory, setSelectedCategory] = useState<string>("all");

  const fetchArticles = useCallback(async () => {
    if (!isSupabaseConfigured) {
      setLoading(false);
      return;
    }
    setLoading(true);
    setError(false);
    try {
      const { data, error: queryError } = await supabase
        .from("articles")
        .select("*")
        .eq("is_published", true)
        .order("published_at", { ascending: false, nullsFirst: false });

      if (queryError) throw queryError;
      setArticles(data || []);
    } catch (err) {
      console.error("Error fetching articles:", err);
      setError(true);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (!isSupabaseConfigured) return;
    let cancelled = false;
    const loadInitial = async () => {
      try {
        const { data, error: queryError } = await supabase
          .from("articles")
          .select("*")
          .eq("is_published", true)
          .order("published_at", { ascending: false, nullsFirst: false });

        if (queryError) throw queryError;
        if (!cancelled) setArticles(data || []);
      } catch (err) {
        console.error("Error fetching articles:", err);
        if (!cancelled) setError(true);
      } finally {
        if (!cancelled) setLoading(false);
      }
    };
    void loadInitial();
    return () => {
      cancelled = true;
    };
  }, []);

  const categoryCounts = useMemo(() => {
    const counts: Record<string, number> = { all: articles.length };
    for (const item of articles) {
      if (item.category) counts[item.category] = (counts[item.category] || 0) + 1;
    }
    return counts;
  }, [articles]);

  const filteredArticles = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return articles.filter((item) => {
      const matchesSearch =
        q === "" ||
        (item.title || "").toLowerCase().includes(q) ||
        (item.excerpt || "").toLowerCase().includes(q) ||
        stripHtml(item.content).toLowerCase().includes(q);
      const matchesCategory = selectedCategory === "all" || item.category === selectedCategory;
      return matchesSearch && matchesCategory;
    });
  }, [articles, searchQuery, selectedCategory]);

  const hasActiveFilters = searchQuery.trim() !== "" || selectedCategory !== "all";
  const featuredArticle = !hasActiveFilters && filteredArticles.length > 0 ? filteredArticles[0] : null;
  const gridArticles = featuredArticle ? filteredArticles.slice(1) : filteredArticles;

  const resetFilters = () => {
    setSearchQuery("");
    setSelectedCategory("all");
  };

  return (
    <main className="min-h-screen overflow-x-hidden bg-slate-50 p-3 sm:p-4 lg:p-8">
      <section className="relative overflow-hidden rounded-[18px] bg-[linear-gradient(112deg,#14243b_0%,#1d334c_66%,#0d615f_100%)] p-6 text-white sm:p-8 lg:p-10">
        <div
          aria-hidden="true"
          className="pointer-events-none absolute -right-[56px] -top-[90px] h-[280px] w-[280px] rounded-full border-[48px] border-white/[0.045]"
        />
        <div
          aria-hidden="true"
          className="pointer-events-none absolute -bottom-[110px] right-[120px] h-[240px] w-[240px] rounded-full border-[44px] border-white/[0.035]"
        />
        <div className="relative grid gap-8 lg:grid-cols-[1.15fr_0.85fr] lg:items-center">
          <div>
            <p className="mb-3 inline-flex items-center gap-2 text-[11px] font-bold uppercase tracking-[0.14em] text-[#80d5ce]">
              <Newspaper className="h-3.5 w-3.5" /> Actualités
            </p>
            <h1 className="text-balance text-3xl font-extrabold leading-tight tracking-tight sm:text-5xl lg:text-6xl">
              Actualités et communiqués FO COM
            </h1>
            <p className="mt-4 max-w-3xl text-sm leading-relaxed text-white/80 sm:text-lg">
              Suivez les dernières nouvelles, communiqués et victoires syndicales de FO COM UES ILIAD.
            </p>
            <div className="mt-7 flex flex-col gap-3 sm:flex-row sm:flex-wrap">
              <Button asChild className="rounded-lg bg-[#dc2626] text-white hover:bg-[#b91c1c]">
                <Link to="/adhesion">
                  <Newspaper className="mr-2 h-4 w-4" /> Adhérer
                </Link>
              </Button>
              <Button asChild variant="outline" className="rounded-lg border-white/25 bg-white/10 text-white hover:bg-white/20 hover:text-white">
                <Link to="/publications">
                  <FileText className="mr-2 h-4 w-4" /> Voir les publications
                </Link>
              </Button>
              <Button asChild variant="outline" className="rounded-lg border-white/25 bg-white/10 text-white hover:bg-white/20 hover:text-white">
                <Link to="/contact">
                  <Mail className="mr-2 h-4 w-4" /> Nous contacter
                </Link>
              </Button>
            </div>
          </div>

          <div className="grid gap-3 sm:grid-cols-3 lg:grid-cols-1">
            {[
              { icon: Newspaper, title: "Actualités", text: "L'essentiel de la vie syndicale FO COM." },
              { icon: Megaphone, title: "Communiqués", text: "Les prises de position officielles FO." },
              { icon: Trophy, title: "Victoires", text: "Les résultats obtenus pour les salariés." },
            ].map((item) => (
              <div key={item.title} className="rounded-[13px] border border-white/10 bg-white/[0.08] p-4 backdrop-blur-sm">
                <item.icon className="mb-3 h-5 w-5 text-[#80d5ce]" />
                <p className="font-bold">{item.title}</p>
                <p className="mt-1 text-xs leading-relaxed text-white/70">{item.text}</p>
              </div>
            ))}
          </div>
        </div>
      </section>

      <section className="mt-6 rounded-2xl border border-slate-200 bg-white p-4 shadow-sm sm:p-5">
        <div className="flex flex-col gap-4 lg:flex-row lg:items-center">
          <div className="relative flex-1">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
            <Input
              placeholder="Rechercher par titre, résumé ou contenu…"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              className="pl-10 pr-9"
              aria-label="Rechercher une actualité"
            />
            {searchQuery && (
              <button
                type="button"
                onClick={() => setSearchQuery("")}
                aria-label="Effacer la recherche"
                className="absolute right-2.5 top-1/2 -translate-y-1/2 rounded-md p-1 text-slate-400 transition-colors hover:bg-slate-100 hover:text-slate-700"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => setSelectedCategory("all")}
              className={`inline-flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs font-semibold transition-colors ${
                selectedCategory === "all"
                  ? "border-slate-900 bg-slate-900 text-white"
                  : "border-slate-200 bg-white text-slate-600 hover:border-slate-300 hover:bg-slate-50"
              }`}
            >
              Toutes
              <span className={selectedCategory === "all" ? "text-white/75" : "text-slate-400"}>
                {categoryCounts.all || 0}
              </span>
            </button>

            {EDITORIAL_CATEGORY_LIST.map((cat) => {
              const active = selectedCategory === cat.key;
              return (
                <button
                  key={cat.key}
                  type="button"
                  onClick={() => setSelectedCategory(cat.key)}
                  className={`inline-flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs font-semibold transition-colors ${
                    active
                      ? cat.chipActiveClass
                      : "border-slate-200 bg-white text-slate-600 hover:border-slate-300 hover:bg-slate-50"
                  }`}
                >
                  {cat.label}
                  <span className={active ? "text-white/80" : "text-slate-400"}>
                    {categoryCounts[cat.key] || 0}
                  </span>
                </button>
              );
            })}
          </div>
        </div>

        {!loading && !error && isSupabaseConfigured && (
          <div className="mt-3 flex flex-wrap items-center justify-between gap-2 border-t border-slate-100 pt-3 text-xs text-slate-500">
            <span>
              {filteredArticles.length} actualité{filteredArticles.length > 1 ? "s" : ""} publiée
              {filteredArticles.length > 1 ? "s" : ""}
              {hasActiveFilters ? " correspondant à vos critères" : ""}
            </span>
            {hasActiveFilters && (
              <button
                type="button"
                onClick={resetFilters}
                className="inline-flex items-center gap-1 font-semibold text-teal-700 hover:text-teal-800"
              >
                <RotateCcw className="h-3.5 w-3.5" />
                Réinitialiser les filtres
              </button>
            )}
          </div>
        )}
      </section>

      <section className="mt-6 space-y-6">
        {loading ? (
          <div className="grid gap-6 md:grid-cols-2 lg:grid-cols-3" aria-label="Chargement des actualités">
            {[1, 2, 3, 4, 5, 6].map((i) => (
              <Card key={i} className="overflow-hidden border-slate-200">
                <div className="aspect-[16/9] w-full animate-pulse bg-slate-200" />
                <CardContent className="space-y-3 p-6">
                  <div className="h-4 w-28 animate-pulse rounded bg-slate-200" />
                  <div className="h-6 w-5/6 animate-pulse rounded bg-slate-200" />
                  <div className="h-4 w-full animate-pulse rounded bg-slate-100" />
                  <div className="h-4 w-2/3 animate-pulse rounded bg-slate-100" />
                </CardContent>
              </Card>
            ))}
          </div>
        ) : !isSupabaseConfigured ? (
          <Card className="border-slate-200 bg-white">
            <CardContent className="flex flex-col items-center justify-center px-6 py-14 text-center">
              <div className="mb-4 flex h-12 w-12 items-center justify-center rounded-2xl bg-teal-50 text-teal-700">
                <Newspaper className="h-6 w-6" />
              </div>
              <h2 className="text-lg font-bold text-slate-900">Source d’actualités non connectée</h2>
              <p className="mt-2 max-w-md text-sm text-slate-500">
                Les actualités publiées s’afficheront automatiquement dès que la connexion Supabase sera configurée dans cet environnement.
              </p>
            </CardContent>
          </Card>
        ) : error ? (
          <Card className="border-red-200 bg-white">
            <CardContent className="flex flex-col items-center justify-center px-6 py-14 text-center">
              <div className="mb-4 flex h-12 w-12 items-center justify-center rounded-2xl bg-red-50 text-red-600">
                <AlertCircle className="h-6 w-6" />
              </div>
              <h2 className="text-lg font-bold text-slate-900">Impossible de charger les actualités</h2>
              <p className="mt-2 max-w-md text-sm text-slate-500">
                Une erreur temporaire est survenue lors de la récupération des articles publiés.
              </p>
              <Button onClick={() => void fetchArticles()} className="mt-5 bg-red-600 text-white hover:bg-red-700">
                <RotateCcw className="mr-2 h-4 w-4" /> Réessayer
              </Button>
            </CardContent>
          </Card>
        ) : filteredArticles.length === 0 ? (
          <Card className="border-slate-200 bg-white">
            <CardContent className="flex flex-col items-center justify-center px-6 py-14 text-center">
              <Newspaper className="mb-3 h-10 w-10 text-slate-300" />
              <h2 className="text-lg font-bold text-slate-900">
                {hasActiveFilters ? "Aucune actualité ne correspond" : "Aucune actualité publiée"}
              </h2>
              <p className="mt-1 max-w-md text-sm text-slate-500">
                {hasActiveFilters
                  ? "Essayez d’élargir votre recherche ou de changer de catégorie."
                  : "Les prochains communiqués et articles FO COM apparaîtront ici dès leur publication."}
              </p>
              {hasActiveFilters && (
                <Button variant="outline" onClick={resetFilters} className="mt-5">
                  <RotateCcw className="mr-2 h-4 w-4" /> Réinitialiser les filtres
                </Button>
              )}
            </CardContent>
          </Card>
        ) : (
          <>
            {featuredArticle && (() => {
              const cat = getCategoryMeta(featuredArticle.category);
              const excerpt = getEditorialExcerpt(featuredArticle, 240);
              const dateLabel = formatEditorialDate(featuredArticle.published_at || featuredArticle.created_at);
              const readingMinutes = estimateReadingMinutes(featuredArticle.content);
              return (
                <Card className="group overflow-hidden border-slate-200 bg-white shadow-sm transition-shadow hover:shadow-lg">
                  <div className="grid lg:grid-cols-[1.1fr_1fr]">
                    {featuredArticle.image_url ? (
                      <Link
                        to={`/actualites/${featuredArticle.slug}`}
                        className="flex aspect-[16/9] items-center justify-center overflow-hidden bg-slate-100 lg:aspect-auto lg:min-h-[300px]"
                      >
                        <img
                          src={featuredArticle.image_url}
                          alt={featuredArticle.title}
                          className="h-full w-full object-contain object-center transition-transform duration-300 group-hover:scale-[1.02]"
                          loading="eager"
                          decoding="async"
                        />
                      </Link>
                    ) : (
                      <div className="hidden items-center justify-center bg-[linear-gradient(112deg,#14243b_0%,#1d334c_66%,#0d615f_100%)] p-10 text-white lg:flex">
                        <Newspaper className="h-16 w-16 text-white/30" />
                      </div>
                    )}
                    <CardContent className="flex flex-col justify-between p-6 sm:p-8">
                      <div>
                        <div className="mb-3 flex flex-wrap items-center gap-2 text-xs text-slate-500">
                          <span className="font-bold uppercase tracking-wider text-red-600">À la une</span>
                          {cat && <Badge className={cat.badgeClass}>{cat.label}</Badge>}
                          {dateLabel && (
                            <span className="inline-flex items-center gap-1">
                              <Calendar className="h-3.5 w-3.5" /> {dateLabel}
                            </span>
                          )}
                          <span className="inline-flex items-center gap-1">
                            <Clock className="h-3.5 w-3.5" /> {readingMinutes} min
                          </span>
                        </div>
                        <Link to={`/actualites/${featuredArticle.slug}`}>
                          <h2 className="text-2xl font-extrabold leading-snug text-slate-900 transition-colors group-hover:text-red-600 sm:text-3xl">
                            {featuredArticle.title}
                          </h2>
                        </Link>
                        {excerpt && (
                          <p className="mt-3 line-clamp-4 text-sm leading-relaxed text-slate-600 sm:text-base">
                            {excerpt}
                          </p>
                        )}
                      </div>
                      <div className="mt-6 flex items-center justify-between gap-3 border-t border-slate-100 pt-4">
                        <Button asChild className="bg-red-600 text-white hover:bg-red-700">
                          <Link to={`/actualites/${featuredArticle.slug}`}>
                            Lire l’article <ArrowRight className="ml-2 h-4 w-4" />
                          </Link>
                        </Button>
                        <ShareWhatsAppButton
                          size="sm"
                          label="WhatsApp"
                          text={buildArticleShareText(
                            { title: featuredArticle.title, excerpt: featuredArticle.excerpt },
                            `${window.location.origin}/actualites/${featuredArticle.slug}`,
                          )}
                        />
                      </div>
                    </CardContent>
                  </div>
                </Card>
              );
            })()}

            {gridArticles.length > 0 && (
              <div className="grid gap-6 md:grid-cols-2 lg:grid-cols-3">
                {gridArticles.map((item) => {
                  const cat = getCategoryMeta(item.category);
                  const excerpt = getEditorialExcerpt(item, 150);
                  const dateLabel = formatEditorialDate(item.published_at || item.created_at);
                  const readingMinutes = estimateReadingMinutes(item.content);
                  return (
                    <Card
                      key={item.id}
                      className="group flex flex-col overflow-hidden border-slate-200 bg-white transition-all duration-200 hover:-translate-y-0.5 hover:shadow-lg"
                    >
                      {item.image_url && (
                        <Link
                          to={`/actualites/${item.slug}`}
                          className="flex aspect-[16/9] w-full items-center justify-center overflow-hidden bg-slate-100"
                        >
                          <img
                            src={item.image_url}
                            alt={item.title}
                            className="h-full w-full object-contain object-center transition-transform duration-300 group-hover:scale-[1.02]"
                            loading="lazy"
                            decoding="async"
                          />
                        </Link>
                      )}
                      <CardContent className="flex flex-1 flex-col p-6">
                        <div className="mb-3 flex flex-wrap items-center gap-2 text-xs text-slate-500">
                          {cat && <Badge className={cat.badgeClass}>{cat.label}</Badge>}
                          {dateLabel && (
                            <span className="inline-flex items-center gap-1">
                              <Calendar className="h-3 w-3" /> {dateLabel}
                            </span>
                          )}
                          <span className="inline-flex items-center gap-1">
                            <Clock className="h-3 w-3" /> {readingMinutes} min
                          </span>
                        </div>
                        <Link to={`/actualites/${item.slug}`}>
                          <h3 className="mb-2 line-clamp-2 text-xl font-bold leading-snug text-slate-900 transition-colors group-hover:text-red-600">
                            {item.title}
                          </h3>
                        </Link>
                        {excerpt && (
                          <p className="mb-5 line-clamp-3 text-sm leading-relaxed text-slate-600">
                            {excerpt}
                          </p>
                        )}
                        <div className="mt-auto flex items-center gap-2 border-t border-slate-100 pt-4">
                          <Link
                            to={`/actualites/${item.slug}`}
                            className="inline-flex items-center gap-1 text-sm font-semibold text-teal-700 transition-colors hover:text-teal-800"
                          >
                            Lire la suite
                            <ArrowRight className="h-4 w-4 transition-transform group-hover:translate-x-0.5" />
                          </Link>
                          <ShareWhatsAppButton
                            size="icon"
                            className="ml-auto shrink-0"
                            text={buildArticleShareText(
                              { title: item.title, excerpt: item.excerpt },
                              `${window.location.origin}/actualites/${item.slug}`,
                            )}
                          />
                        </div>
                      </CardContent>
                    </Card>
                  );
                })}
              </div>
            )}
          </>
        )}
      </section>
    </main>
  );
};

export default Actualites;
