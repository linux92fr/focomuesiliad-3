import { useState, useEffect } from "react";
import { useParams, Link } from "react-router-dom";
import DOMPurify from "dompurify";
import { isSupabaseConfigured, supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent } from "@/components/ui/card";
import { PageBreadcrumb } from "@/components/PageBreadcrumb";
import { AlertCircle, ArrowLeft, ArrowRight, Calendar, Clock, Loader2, Share2 } from "lucide-react";
import { toast } from "sonner";
import { ShareWhatsAppButton } from "@/components/ShareWhatsAppButton";
import { buildArticleShareText } from "@/lib/whatsapp";
import {
  estimateReadingMinutes,
  formatEditorialDate,
  getCategoryMeta,
  stripHtml,
} from "@/lib/editorial";
import type { Tables } from "@/integrations/supabase/types";

type Article = Tables<"articles">;

const PublicationDetail = () => {
  const { slug } = useParams<{ slug: string }>();
  const [article, setArticle] = useState<Article | null>(null);
  const [related, setRelated] = useState<Article[]>([]);
  const [loading, setLoading] = useState(isSupabaseConfigured && Boolean(slug));
  const [error, setError] = useState(false);

  useEffect(() => {
    if (!isSupabaseConfigured || !slug) return;

    let cancelled = false;
    const fetchArticle = async () => {
      setLoading(true);
      setError(false);
      try {
        const { data, error: queryError } = await supabase
          .from("articles")
          .select("*")
          .eq("slug", slug)
          .eq("is_published", true)
          .maybeSingle();

        if (queryError) throw queryError;
        if (!cancelled) setArticle(data);

        if (data && !cancelled) {
          const { data: recentData } = await supabase
            .from("articles")
            .select("*")
            .eq("is_published", true)
            .neq("id", data.id)
            .order("published_at", { ascending: false, nullsFirst: false })
            .limit(3);
          if (!cancelled && recentData) setRelated(recentData);
        }
      } catch (err) {
        console.error("Error fetching publication:", err);
        if (!cancelled) setError(true);
      } finally {
        if (!cancelled) setLoading(false);
      }
    };

    void fetchArticle();
    return () => {
      cancelled = true;
    };
  }, [slug]);

  const handleShare = async () => {
    if (!article) return;
    const shareText = article.excerpt || stripHtml(article.content).slice(0, 140);
    try {
      if (navigator.share) {
        await navigator.share({
          title: article.title,
          text: shareText,
          url: window.location.href,
        });
        return;
      }
    } catch {
      // Fallback to clipboard below
    }
    try {
      await navigator.clipboard.writeText(window.location.href);
      toast.success("Lien copié dans le presse-papiers");
    } catch {
      toast.error("Impossible de copier le lien");
    }
  };

  if (loading) {
    return (
      <main className="flex min-h-[60vh] items-center justify-center bg-slate-50 p-6">
        <Loader2 className="h-8 w-8 animate-spin text-primary" />
      </main>
    );
  }

  if (!isSupabaseConfigured || error) {
    return (
      <main className="flex min-h-[60vh] items-center justify-center bg-slate-50 p-6">
        <div className="max-w-md text-center">
          <AlertCircle className="mx-auto mb-3 h-10 w-10 text-red-500" />
          <h1 className="text-2xl font-bold text-slate-900">
            {!isSupabaseConfigured ? "Publications non connectées" : "Impossible de charger la publication"}
          </h1>
          <p className="mt-2 text-sm text-slate-500">
            {!isSupabaseConfigured
              ? "Configurez Supabase dans cet environnement pour afficher le contenu de cette publication."
              : "Une erreur est survenue lors du chargement. Veuillez réessayer."}
          </p>
          <Button asChild className="mt-5">
            <Link to="/publications">
              <ArrowLeft className="mr-2 h-4 w-4" /> Retour aux publications
            </Link>
          </Button>
        </div>
      </main>
    );
  }

  if (!article) {
    return (
      <main className="flex min-h-[60vh] items-center justify-center bg-slate-50 p-6">
        <div className="text-center">
          <h1 className="mb-4 text-2xl font-bold text-slate-900">Publication non trouvée</h1>
          <Button asChild>
            <Link to="/publications">
              <ArrowLeft className="mr-2 h-4 w-4" />
              Retour aux publications
            </Link>
          </Button>
        </div>
      </main>
    );
  }

  const cat = getCategoryMeta(article.category);
  const dateLabel = formatEditorialDate(article.published_at || article.created_at);
  const readingMinutes = estimateReadingMinutes(article.content);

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
        <div className="relative mx-auto max-w-3xl text-center">
          <PageBreadcrumb
            className="mb-4 [&_ol]:justify-center [&_a]:text-white/70 [&_a:hover]:text-white [&_span]:text-white/90 [&_li]:text-white/50"
            steps={[{ label: "Publications", href: "/publications" }, { label: article.title }]}
          />

          {cat && <Badge className={`mb-4 ${cat.badgeClass}`}>{cat.label}</Badge>}
          <h1 className="text-balance text-3xl font-extrabold leading-tight tracking-tight text-white sm:text-4xl lg:text-5xl">
            {article.title}
          </h1>
          <div className="mt-4 flex flex-wrap items-center justify-center gap-4 text-sm text-white/80">
            {dateLabel && (
              <span className="inline-flex items-center gap-1.5">
                <Calendar className="h-4 w-4 text-[#80d5ce]" /> {dateLabel}
              </span>
            )}
            <span className="inline-flex items-center gap-1.5">
              <Clock className="h-4 w-4 text-[#80d5ce]" /> {readingMinutes} min de lecture
            </span>
          </div>
        </div>
      </section>

      <section className="mt-6">
        <div className="mx-auto max-w-4xl">
          <Card className="overflow-hidden rounded-[13px] border-[#e9edf2] bg-white shadow-none">
            {article.image_url && (
              <div className="w-full overflow-hidden bg-slate-100">
                <img
                  src={article.image_url}
                  alt={article.title}
                  className="block h-auto max-h-none w-full object-contain object-center"
                  loading="eager"
                  decoding="async"
                />
              </div>
            )}
            <CardContent className="p-6 sm:p-8 lg:p-10">
              {article.excerpt && (
                <p className="mb-8 border-l-4 border-teal-600 pl-4 text-lg leading-relaxed text-slate-600">
                  {article.excerpt}
                </p>
              )}
              <div
                className="prose prose-lg max-w-none prose-headings:text-slate-900 prose-a:text-teal-700"
                dangerouslySetInnerHTML={{ __html: DOMPurify.sanitize(article.content || "") }}
              />

              <div className="mt-8 flex flex-col gap-3 border-t border-slate-100 pt-6 sm:flex-row sm:items-center sm:justify-between">
                <Button asChild variant="outline" size="sm">
                  <Link to="/publications">
                    <ArrowLeft className="mr-2 h-4 w-4" /> Retour aux publications
                  </Link>
                </Button>
                <div className="flex flex-wrap items-center gap-2">
                  <span className="mr-1 text-sm text-slate-500">Partager :</span>
                  <ShareWhatsAppButton
                    label="WhatsApp"
                    text={buildArticleShareText(
                      { title: article.title, excerpt: article.excerpt },
                      window.location.href,
                    )}
                  />
                  <Button variant="outline" size="sm" onClick={() => void handleShare()}>
                    <Share2 className="mr-2 h-4 w-4" />
                    Copier / Partager
                  </Button>
                </div>
              </div>
            </CardContent>
          </Card>

          {related.length > 0 && (
            <div className="mt-8">
              <div className="mb-4 flex items-center justify-between">
                <h2 className="text-xl font-extrabold text-slate-900">Autres publications</h2>
                <Link to="/publications" className="text-sm font-semibold text-teal-700 hover:text-teal-800">
                  Toutes les publications
                </Link>
              </div>
              <div className="grid gap-4 md:grid-cols-3">
                {related.map((item) => {
                  const itemCat = getCategoryMeta(item.category);
                  const itemDate = formatEditorialDate(item.published_at || item.created_at);
                  return (
                    <Link
                      key={item.id}
                      to={`/publications/${item.slug}`}
                      className="group flex flex-col rounded-2xl border border-slate-200 bg-white p-5 transition-all hover:border-teal-200 hover:shadow-md"
                    >
                      <div className="mb-2 flex flex-wrap items-center gap-2 text-xs text-slate-500">
                        {itemCat && <Badge className={itemCat.badgeClass}>{itemCat.label}</Badge>}
                        {itemDate && <span>{itemDate}</span>}
                      </div>
                      <h3 className="line-clamp-2 text-base font-bold text-slate-900 transition-colors group-hover:text-red-600">
                        {item.title}
                      </h3>
                      <span className="mt-auto inline-flex items-center gap-1 pt-3 text-xs font-semibold text-teal-700">
                        Lire <ArrowRight className="h-3.5 w-3.5 transition-transform group-hover:translate-x-0.5" />
                      </span>
                    </Link>
                  );
                })}
              </div>
            </div>
          )}
        </div>
      </section>
    </main>
  );
};

export default PublicationDetail;
