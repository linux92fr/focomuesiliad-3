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
  FileText,
  Clock,
  RotateCcw,
  AlertCircle,
  Newspaper,
  FolderOpen,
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

const Publications = () => {
  const [articles, setArticles] = useState<Article[]>([]);
  const [loading, setLoading] = useState(isSupabaseConfigured);
  const [error, setError] = useState(false);
  const [searchQuery, setSearchQuery] = useState("");
  const [selectedCategory, setSelectedCategory] = useState<string>("all");

  const fetchPublications = useCallback(async () => {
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
      console.error("Error fetching publications:", err);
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
        console.error("Error fetching publications:", err);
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
        <div className="relative flex flex-col gap-6 lg:flex-row lg:items-center lg:justify-between">
          <div className="max-w-3xl">
            <p className="mb-3 inline-flex items-center gap-2 text-[11px] font-bold uppercase tracking-[0.14em] text-[#80d5ce]">
              <FileText className="h-3.5 w-3.5" /> Publications
            </p>
            <h1 className="text-balance text-3xl font-extrabold leading-tight tracking-tight sm:text-5xl">
              Tracts, communiqués et publications
            </h1>
            <p className="mt-4 text-sm leading-relaxed text-white/80 sm:text-lg">
              Retrouvez l’ensemble des prises de position et documents éditoriaux publiés par FO COM UES ILIAD.
            </p>
            <div className="mt-6 flex flex-col gap-3 sm:flex-row sm:flex-wrap">
              <Button asChild className="rounded-lg bg-[#dc2626] text-white hover:bg-[#b91c1c]">
                <Link to="/actualites">
                  <Newspaper className="mr-2 h-4 w-4" /> Actualités
                </Link>
              </Button>
              <Button asChild variant="outline" className="rounded-lg border-white/25 bg-white/10 text-white hover:bg-white/20 hover:text-white">
                <Link to="/documents-utiles">
                  <FolderOpen className="mr-2 h-4 w-4" /> Documents utiles
                </Link>
              </Button>
            </div>
          </div>
        </div>
      </section>

      <section className="mt-6 rounded-[13px] border border-[#e9edf2] bg-white p-4 sm:p-5">
        <div className="flex flex-col gap-4 lg:flex-row lg:items-center">
          <div className="relative flex-1">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
            <Input
              placeholder="Rechercher une publication…"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              className="pl-10 pr-9"
              aria-label="Rechercher une publication"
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
              {filteredArticles.length} publication{filteredArticles.length > 1 ? "s" : ""}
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

      <section className="mt-6">
        {loading ? (
          <div className="space-y-4" aria-label="Chargement des publications">
            {[1, 2, 3].map((i) => (
              <Card key={i} className="border-slate-200 bg-white">
                <CardContent className="flex flex-col gap-5 p-6 md:flex-row">
                  <div className="h-32 w-full animate-pulse rounded-xl bg-slate-200 md:w-52 md:shrink-0" />
                  <div className="flex-1 space-y-3">
                    <div className="h-4 w-36 animate-pulse rounded bg-slate-200" />
                    <div className="h-6 w-3/4 animate-pulse rounded bg-slate-200" />
                    <div className="h-4 w-full animate-pulse rounded bg-slate-100" />
                  </div>
                </CardContent>
              </Card>
            ))}
          </div>
        ) : !isSupabaseConfigured ? (
          <Card className="border-slate-200 bg-white">
            <CardContent className="flex flex-col items-center justify-center px-6 py-14 text-center">
              <div className="mb-4 flex h-12 w-12 items-center justify-center rounded-2xl bg-teal-50 text-teal-700">
                <FileText className="h-6 w-6" />
              </div>
              <h2 className="text-lg font-bold text-slate-900">Publications non connectées</h2>
              <p className="mt-2 max-w-md text-sm text-slate-500">
                Les publications s’afficheront automatiquement dès que la connexion Supabase sera configurée dans cet environnement.
              </p>
            </CardContent>
          </Card>
        ) : error ? (
          <Card className="border-red-200 bg-white">
            <CardContent className="flex flex-col items-center justify-center px-6 py-14 text-center">
              <div className="mb-4 flex h-12 w-12 items-center justify-center rounded-2xl bg-red-50 text-red-600">
                <AlertCircle className="h-6 w-6" />
              </div>
              <h2 className="text-lg font-bold text-slate-900">Impossible de charger les publications</h2>
              <p className="mt-2 max-w-md text-sm text-slate-500">
                Une erreur temporaire est survenue. Veuillez réessayer.
              </p>
              <Button onClick={() => void fetchPublications()} className="mt-5 bg-red-600 text-white hover:bg-red-700">
                <RotateCcw className="mr-2 h-4 w-4" /> Réessayer
              </Button>
            </CardContent>
          </Card>
        ) : filteredArticles.length === 0 ? (
          <Card className="border-slate-200 bg-white">
            <CardContent className="flex flex-col items-center justify-center px-6 py-14 text-center">
              <FileText className="mb-3 h-10 w-10 text-slate-300" />
              <h2 className="text-lg font-bold text-slate-900">
                {hasActiveFilters ? "Aucune publication ne correspond" : "Aucune publication disponible"}
              </h2>
              <p className="mt-1 max-w-md text-sm text-slate-500">
                {hasActiveFilters
                  ? "Modifiez vos critères de recherche ou réinitialisez les filtres."
                  : "Les prochains tracts et communiqués FO COM apparaîtront ici."}
              </p>
              {hasActiveFilters && (
                <Button variant="outline" onClick={resetFilters} className="mt-5">
                  <RotateCcw className="mr-2 h-4 w-4" /> Réinitialiser les filtres
                </Button>
              )}
            </CardContent>
          </Card>
        ) : (
          <div className="space-y-4">
            {filteredArticles.map((article) => {
              const cat = getCategoryMeta(article.category);
              const excerpt = getEditorialExcerpt(article, 200);
              const dateLabel = formatEditorialDate(article.published_at || article.created_at);
              const readingMinutes = estimateReadingMinutes(article.content);
              return (
                <Card
                  key={article.id}
                  className="group overflow-hidden border-slate-200 bg-white transition-all duration-200 hover:border-teal-200 hover:shadow-md"
                >
                  <CardContent className="p-5 sm:p-6">
                    <div className="flex flex-col gap-5 md:flex-row">
                      {article.image_url && (
                        <Link
                          to={`/publications/${article.slug}`}
                          className="h-44 w-full shrink-0 overflow-hidden rounded-xl bg-slate-100 md:h-36 md:w-52"
                        >
                          <img
                            src={article.image_url}
                            alt={article.title}
                            className="h-full w-full object-contain object-center transition-transform duration-300 group-hover:scale-[1.03]"
                            loading="lazy"
                            decoding="async"
                          />
                        </Link>
                      )}
                      <div className="flex flex-1 flex-col">
                        <div className="mb-2.5 flex flex-wrap items-center gap-2 text-xs text-slate-500">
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
                        <Link to={`/publications/${article.slug}`}>
                          <h2 className="mb-2 text-xl font-bold text-slate-900 transition-colors group-hover:text-red-600">
                            {article.title}
                          </h2>
                        </Link>
                        {excerpt && (
                          <p className="mb-4 line-clamp-2 text-sm leading-relaxed text-slate-600">
                            {excerpt}
                          </p>
                        )}
                        <div className="mt-auto flex items-center gap-2">
                          <Link
                            to={`/publications/${article.slug}`}
                            className="inline-flex items-center gap-1 text-sm font-semibold text-teal-700 hover:text-teal-800"
                          >
                            Lire la publication
                            <ArrowRight className="h-4 w-4 transition-transform group-hover:translate-x-0.5" />
                          </Link>
                          <ShareWhatsAppButton
                            size="icon"
                            className="ml-auto shrink-0"
                            text={buildArticleShareText(
                              { title: article.title, excerpt: article.excerpt },
                              `${window.location.origin}/publications/${article.slug}`,
                            )}
                          />
                        </div>
                      </div>
                    </div>
                  </CardContent>
                </Card>
              );
            })}
          </div>
        )}
      </section>
    </main>
  );
};

export default Publications;
