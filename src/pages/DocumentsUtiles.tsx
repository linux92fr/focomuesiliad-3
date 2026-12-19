import { useEffect, useMemo, useState } from "react";
import IndiceAvent from "@/components/IndiceAvent";
import { Link } from "react-router-dom";
import { Button } from "@/components/ui/button";
import { PageBreadcrumb } from "@/components/PageBreadcrumb";
import { PortalPageHero } from "@/components/PortalPageHero";
import { isSupabaseConfigured, supabase } from "@/integrations/supabase/client";
import {
  BookOpen,
  Download,
  FileBadge,
  FileCheck,
  FileSpreadsheet,
  FileText,
  FolderOpen,
  Handshake,
  Loader2,
  Mail,
  RotateCcw,
  Search,
  Shield,
  Trophy,
  UserPlus,
} from "lucide-react";

const BUCKET = "documents";

type DocumentRow = {
  id: string;
  title: string;
  description: string | null;
  file_name: string;
  file_path: string;
  file_size: number | null;
  file_type: string | null;
  created_at: string;
  storage_provider: string;
  document_categories?: { name: string } | null;
};

type CategoryRow = { id: string; name: string };

const types = ["Tous", "PDF", "Excel", "Word", "Autres"];

const defaultCategories = [
  { icon: Handshake, title: "Accords collectifs", text: "Accords UES, temps de travail, prévoyance, mutuelle, GEPP." },
  { icon: Trophy, title: "CSE / élections", text: "Résultats, communications CSE, bilans et documents électoraux." },
  { icon: UserPlus, title: "Adhésion", text: "Bulletins, informations pratiques et documents à transmettre." },
  { icon: Shield, title: "Droits salariés", text: "Repères, modèles et ressources utiles pour vos démarches." },
];

const formatSize = (bytes?: number | null) => {
  if (!bytes) return "—";
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} Ko`;
  return `${(bytes / 1024 / 1024).toFixed(1)} Mo`;
};

const formatDate = (iso: string) =>
  new Date(iso).toLocaleDateString("fr-FR", {
    timeZone: "Europe/Paris",
    day: "2-digit",
    month: "long",
    year: "numeric",
  });

const getDocType = (fileType?: string | null, fileName = "") => {
  const value = `${fileType || ""} ${fileName}`.toLowerCase();
  if (value.includes("pdf")) return "PDF";
  if (value.includes("excel") || value.includes("spreadsheet") || value.includes("xlsx") || value.includes("xls")) return "Excel";
  if (value.includes("word") || value.includes("docx") || value.includes("doc")) return "Word";
  return "Autres";
};

const getIcon = (type: string) => {
  if (type === "PDF") return FileCheck;
  if (type === "Excel") return FileSpreadsheet;
  if (type === "Word") return FileBadge;
  return FileText;
};

const openSafeDownload = (url: string, fileName?: string) => {
  const link = document.createElement("a");
  link.href = url;
  link.target = "_blank";
  link.rel = "noopener noreferrer";
  if (fileName) link.download = fileName;
  document.body.appendChild(link);
  link.click();
  link.remove();
};

export default function DocumentsUtiles() {
  const [documents, setDocuments] = useState<DocumentRow[]>([]);
  const [categories, setCategories] = useState<CategoryRow[]>([]);
  const [loading, setLoading] = useState(isSupabaseConfigured);
  const [loadError, setLoadError] = useState(false);
  const [selectedCategory, setSelectedCategory] = useState("Toutes");
  const [selectedType, setSelectedType] = useState("Tous");
  const [searchQuery, setSearchQuery] = useState("");

  useEffect(() => {
    if (!isSupabaseConfigured) return;
    let cancelled = false;
    const loadDocuments = async () => {
      const [docsRes, catsRes] = await Promise.all([
        supabase
          .from("documents")
          .select("*, document_categories(name)")
          .order("created_at", { ascending: false }),
        supabase
          .from("document_categories")
          .select("id, name")
          .order("display_order", { ascending: true }),
      ]);

      if (cancelled) return;
      if (docsRes.error) {
        console.error("Erreur chargement documents", docsRes.error);
        setLoadError(true);
      } else {
        setDocuments((docsRes.data as DocumentRow[]) || []);
      }

      if (!catsRes.error) setCategories((catsRes.data as CategoryRow[]) || []);
      setLoading(false);
    };

    void loadDocuments();
    return () => {
      cancelled = true;
    };
  }, []);

  const categoryFilters = useMemo(() => ["Toutes", ...categories.map((cat) => cat.name)], [categories]);

  const filteredDocuments = useMemo(
    () =>
      documents.filter((doc) => {
        const category = doc.document_categories?.name || "Sans catégorie";
        const type = getDocType(doc.file_type, doc.file_name);
        const q = searchQuery.trim().toLowerCase();
        return (
          (selectedCategory === "Toutes" || category === selectedCategory) &&
          (selectedType === "Tous" || type === selectedType) &&
          (q === "" ||
            doc.title.toLowerCase().includes(q) ||
            (doc.description || "").toLowerCase().includes(q) ||
            doc.file_name.toLowerCase().includes(q))
        );
      }),
    [documents, selectedCategory, selectedType, searchQuery],
  );

  const hasFilters = selectedCategory !== "Toutes" || selectedType !== "Tous" || searchQuery.trim() !== "";

  const downloadDocument = async (doc: DocumentRow) => {
    if (!isSupabaseConfigured) return;
    if (doc.storage_provider !== "kdrive") {
      const { data } = supabase.storage.from(BUCKET).getPublicUrl(doc.file_path);
      if (data.publicUrl) openSafeDownload(data.publicUrl, doc.file_name);
      return;
    }
    const { data, error } = await supabase.functions.invoke("documents-kdrive?action=download", {
      body: { documentId: doc.id },
    });
    if (error || !data?.url) return;
    openSafeDownload(data.url as string, doc.file_name);
  };

  return (
    <div className="mx-auto w-full max-w-[1450px] space-y-6 px-4 pt-6 pb-8 sm:px-6 md:px-[clamp(22px,4vw,60px)]">
      <PageBreadcrumb steps={[{ label: "Documents utiles" }]} />

      <PortalPageHero
        eyebrow="Documents utiles"
        title="Accords, ressources et documents FO COM."
        description="Retrouvez les documents importants : accords collectifs, ressources CSE, tracts, bulletins, modèles et guides pratiques."
        icon={FolderOpen}
        actions={
          <>
            <Button asChild className="bg-[#dc2626] text-white hover:bg-[#b91c1c]">
              <Link to="/adhesion">
                <UserPlus className="mr-2 h-4 w-4" /> Adhérer
              </Link>
            </Button>
            <Button asChild variant="outline" className="border-white/25 bg-white/10 text-white hover:bg-white/20 hover:text-white">
              <Link to="/contact">
                <Mail className="mr-2 h-4 w-4" /> Demander un document
              </Link>
            </Button>
          </>
        }
        aside={
          <div className="grid grid-cols-2 gap-2.5">
            {defaultCategories.map((item) => (
              <div key={item.title} className="rounded-[12px] border border-white/15 bg-white/10 p-3 backdrop-blur-sm">
                <item.icon className="mb-2 h-4 w-4 text-[#80d5ce]" />
                <p className="text-[12px] font-bold leading-tight text-white">{item.title}</p>
                <p className="mt-1 text-[10px] leading-snug text-white/70">{item.text}</p>
              </div>
            ))}
          </div>
        }
      />

      <section className="rounded-[13px] border border-[#e9edf2] bg-white p-4 sm:p-5">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
          <div className="relative flex-1">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[#99a3b0]" />
            <input
              type="search"
              aria-label="Rechercher un document"
              placeholder="Rechercher un accord, un modèle ou un fichier…"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              className="w-full rounded-[9px] border border-[#e5e9ee] bg-[#fafbfc] py-2.5 pl-10 pr-4 text-[13px] text-[#17243a] outline-none transition-colors focus:border-[#0d9488] focus:bg-white"
            />
          </div>
          {hasFilters && (
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => {
                setSelectedCategory("Toutes");
                setSelectedType("Tous");
                setSearchQuery("");
              }}
              className="shrink-0 gap-1.5 border-[#e5e9ee] text-[#26364b]"
            >
              <RotateCcw className="h-3.5 w-3.5" />
              Réinitialiser
            </Button>
          )}
        </div>

        <div className="mt-3 flex flex-wrap gap-1.5">
          {categoryFilters.map((cat) => (
            <button
              key={cat}
              type="button"
              onClick={() => setSelectedCategory(cat)}
              className={`rounded-lg px-3 py-1.5 text-[12px] font-semibold transition-colors ${
                selectedCategory === cat
                  ? "bg-[#0d817a] text-white"
                  : "bg-[#f5f7fa] text-[#68778a] hover:bg-[#e9edf2] hover:text-[#17243a]"
              }`}
            >
              {cat}
            </button>
          ))}
        </div>
        <div className="mt-2 flex flex-wrap gap-1.5">
          {types.map((type) => (
            <button
              key={type}
              type="button"
              onClick={() => setSelectedType(type)}
              className={`rounded-lg px-3 py-1.5 text-[12px] font-semibold transition-colors ${
                selectedType === type
                  ? "bg-[#dc2626] text-white"
                  : "bg-[#f5f7fa] text-[#68778a] hover:bg-[#e9edf2] hover:text-[#17243a]"
              }`}
            >
              {type}
            </button>
          ))}
        </div>
      </section>

      <section>
        {!isSupabaseConfigured ? (
          <div className="rounded-[13px] border border-[#e9edf2] bg-white px-6 py-12 text-center">
            <BookOpen className="mx-auto mb-3 h-10 w-10 text-[#b4bdc8]" />
            <p className="text-[13px] font-semibold text-[#17243a]">Bibliothèque hors ligne</p>
            <p className="mt-1 text-[12px] text-[#68778a]">
              Les documents publiés s’afficheront dès que la connexion aux données publiques sera active.
            </p>
          </div>
        ) : loading ? (
          <div className="flex items-center justify-center gap-3 rounded-[13px] border border-[#e9edf2] bg-white py-16 text-[13px] text-[#8a96a5]">
            <Loader2 className="h-5 w-5 animate-spin text-[#0d9488]" /> Chargement des documents…
          </div>
        ) : loadError ? (
          <div className="rounded-[13px] border border-red-200 bg-[#fff1f1] px-6 py-10 text-center text-[13px] text-[#c91f2b]">
            Impossible de charger les documents pour le moment. Merci de réessayer ultérieurement.
          </div>
        ) : filteredDocuments.length > 0 ? (
          <div className="grid gap-2.5">
            {filteredDocuments.map((doc) => {
              const type = getDocType(doc.file_type, doc.file_name);
              const Icon = getIcon(type);
              return (
                <article
                  key={doc.id}
                  className="flex flex-col gap-4 rounded-[13px] border border-[#e9edf2] bg-white p-4 transition-colors hover:border-[#b9ded9] sm:flex-row sm:items-center"
                >
                  <div className="grid h-11 w-11 shrink-0 place-items-center rounded-[10px] bg-[#e9f8f6] text-[#0d817a]">
                    <Icon className="h-5 w-5" />
                  </div>
                  <div className="min-w-0 flex-1">
                    <h3 className="truncate text-[14px] font-bold text-[#17243a]">{doc.title}</h3>
                    <p className="mt-0.5 truncate text-[12px] text-[#68778a]">
                      {doc.description || doc.file_name}
                    </p>
                    <p className="tabular-nums mt-1.5 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[11px] text-[#8a96a5]">
                      <span className="font-semibold text-[#0d817a]">
                        {doc.document_categories?.name || "Sans catégorie"}
                      </span>
                      <span aria-hidden="true">·</span>
                      <span>{type}</span>
                      <span aria-hidden="true">·</span>
                      <span>{formatDate(doc.created_at)}</span>
                      <span aria-hidden="true">·</span>
                      <span>{formatSize(doc.file_size)}</span>
                    </p>
                  </div>
                  <Button
                    type="button"
                    onClick={() => {
                      void downloadDocument(doc);
                    }}
                    className="shrink-0 bg-[#0d817a] text-white hover:bg-[#0f766e]"
                  >
                    <Download className="mr-2 h-4 w-4" /> Télécharger
                  </Button>
                </article>
              );
            })}
          </div>
        ) : (
          <div className="rounded-[13px] border border-[#e9edf2] bg-white py-12 text-center">
            <BookOpen className="mx-auto mb-3 h-10 w-10 text-[#b4bdc8]" />
            <p className="text-[13px] text-[#68778a]">Aucun document trouvé</p>
          </div>
        )}
      </section>

      <section className="rounded-[13px] border border-amber-300/70 bg-amber-50/40 p-6">
        <h2 className="text-lg font-extrabold text-amber-900">🕯️ Les indices du calendrier de l'Avent</h2>
        <p className="mt-1 text-sm text-muted-foreground">
          Chaque jour de décembre, l'indice du quiz se cache ici. Ouvrez la case du jour sur le calendrier de l'Avent, puis revenez le dévoiler.
        </p>
        <div className="mt-4 grid gap-3 md:grid-cols-2">
          <IndiceAvent day={2}>
            Article L3141-3 : 2,5 jours ouvrables par mois travaillé, soit cinq semaines de congés payés par an.
          </IndiceAvent>
          <IndiceAvent day={11}>
            Chaque 1er janvier, le SMIC est revalorisé automatiquement, en même temps que les bonnes résolutions.
          </IndiceAvent>
        </div>
      </section>
    </div>
  );
}
