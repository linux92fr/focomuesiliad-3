import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import { useAuth } from "@/hooks/useAuth";
import { PageBreadcrumb } from "@/components/PageBreadcrumb";
import { PortalPageHero } from "@/components/PortalPageHero";
import OnlyOfficeEditor from "@/components/onlyoffice/OnlyOfficeEditor";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { isSupabaseConfigured, supabase } from "@/integrations/supabase/client";
import { toast } from "sonner";
import {
  ClipboardList,
  ExternalLink,
  Eye,
  FilePenLine,
  FileText,
  FolderOpen,
  KeyRound,
  ListChecks,
  Loader2,
  Lock,
  LogOut,
  Search,
  Upload,
} from "lucide-react";

type Category = { id: string; name: string };

type Doc = {
  id: string;
  title: string;
  description: string | null;
  file_name: string;
  file_size: number | null;
  file_type: string | null;
  storage_provider: string;
  created_at: string;
  document_categories?: { name: string } | null;
};

const ONLYOFFICE_EXTENSIONS = new Set([
  "doc",
  "docx",
  "odt",
  "rtf",
  "txt",
  "xls",
  "xlsx",
  "ods",
  "csv",
  "ppt",
  "pptx",
  "odp",
  "pdf",
]);
const EDITOR_ROLES = ["admin", "representant", "gestionnaire_documents"];
const GUEST_STORAGE_KEY = "espace-documents-guest";
const ONLYOFFICE_API_URL = (import.meta.env.VITE_ONLYOFFICE_API_URL || "/api").replace(/\/+$/, "");
const NO_CATEGORY = "all";
const UNCATEGORIZED = "__none__";

const formatSize = (bytes?: number | null) =>
  !bytes
    ? "—"
    : bytes < 1024 * 1024
      ? `${Math.round(bytes / 1024)} Ko`
      : `${(bytes / 1024 / 1024).toFixed(1)} Mo`;

const formatDate = (iso: string) =>
  new Date(iso).toLocaleDateString("fr-FR", { day: "2-digit", month: "short", year: "numeric" });

const fileExtension = (fileName: string) => fileName.split(".").pop()?.toLowerCase() ?? "";

const canOpenInOnlyOffice = (doc: Doc) => ONLYOFFICE_EXTENSIONS.has(fileExtension(doc.file_name));

export default function EspaceDocuments() {
  const { user, loading: authLoading } = useAuth();
  const navigate = useNavigate();
  const [documents, setDocuments] = useState<Doc[]>([]);
  const [categories, setCategories] = useState<Category[]>([]);
  const [roles, setRoles] = useState<string[]>([]);
  const [loading, setLoading] = useState(true);
  const [searchQuery, setSearchQuery] = useState("");
  const [selectedCategory, setSelectedCategory] = useState<string>(NO_CATEGORY);
  const [editor, setEditor] = useState<{ doc: Doc; mode: "view" | "edit" } | null>(null);
  const [migratingId, setMigratingId] = useState<string | null>(null);
  const [guest, setGuest] = useState<{ token: string; name: string } | null>(null);
  const [guestCode, setGuestCode] = useState("");
  const [guestName, setGuestName] = useState("");
  const [guestLoading, setGuestLoading] = useState(false);
  const fetchSeqRef = useRef(0);
  const guestSeqRef = useRef(0);

  const canUseEditor = !!guest || roles.some((role) => EDITOR_ROLES.includes(role));

  const fetchData = useCallback(async () => {
    const requestId = ++fetchSeqRef.current;
    if (!isSupabaseConfigured || (!user && !guest)) {
      setLoading(false);
      return;
    }
    setLoading(true);
    const [docsResult, catsResult, rolesResult] = await Promise.all([
      supabase
        .from("documents")
        .select(
          "id,title,description,file_name,file_size,file_type,storage_provider,created_at,is_archived,document_categories(name)",
        )
        .eq("is_archived", false)
        .order("created_at", { ascending: false }),
      supabase.from("document_categories").select("id,name").order("name"),
      user
        ? supabase.from("user_roles").select("role").eq("user_id", user.id)
        : Promise.resolve({ data: [] as { role: string }[], error: null }),
    ]);
    if (requestId !== fetchSeqRef.current) return;
    if (docsResult.error) {
      toast.error("Impossible de charger les documents.");
    } else {
      setDocuments((docsResult.data ?? []) as Doc[]);
    }
    if (!catsResult.error) setCategories((catsResult.data ?? []) as Category[]);
    if (rolesResult && !rolesResult.error) {
      setRoles(((rolesResult.data ?? []) as { role: string }[]).map((row) => row.role));
    }
    setLoading(false);
  }, [user, guest]);

  useEffect(() => {
    if (authLoading) return;
    let cancelled = false;
    const run = async () => {
      await Promise.resolve();
      if (cancelled) return;
      await fetchData();
    };
    void run();
    return () => {
      cancelled = true;
      fetchSeqRef.current += 1;
    };
  }, [authLoading, fetchData]);

  const connectGuest = async (code: string, name: string, silent = false) => {
    const cleanCode = code.trim().toUpperCase();
    const cleanName = name.trim();
    if (!cleanCode || !cleanName) {
      if (!silent) toast.error("Code d'accès et nom requis.");
      return;
    }
    const requestId = ++guestSeqRef.current;
    setGuestLoading(true);
    try {
      const response = await fetch(`${ONLYOFFICE_API_URL}/onlyoffice/guest-session`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ code: cleanCode, name: cleanName }),
      });
      if (requestId !== guestSeqRef.current) return;
      const payload = (await response.json().catch(() => ({}))) as {
        token?: string;
        name?: string;
        error?: string;
      };
      if (requestId !== guestSeqRef.current) return;
      if (!response.ok || !payload.token || !payload.name) {
        throw new Error(payload.error || "Connexion impossible.");
      }
      window.localStorage.setItem(
        GUEST_STORAGE_KEY,
        JSON.stringify({ code: cleanCode, name: payload.name }),
      );
      setGuest({ token: payload.token, name: payload.name });
      if (!silent) toast.success(`Bienvenue ${payload.name}`);
    } catch (error) {
      if (requestId !== guestSeqRef.current) return;
      window.localStorage.removeItem(GUEST_STORAGE_KEY);
      setGuest(null);
      if (!silent) {
        toast.error(error instanceof Error ? error.message : "Connexion impossible.");
      }
    } finally {
      if (requestId === guestSeqRef.current) {
        setGuestLoading(false);
      }
    }
  };

  // Reconnexion silencieuse d'un invité déjà identifié (code mémorisé localement).
  useEffect(() => {
    if (authLoading || user) return;
    const stored = window.localStorage.getItem(GUEST_STORAGE_KEY);
    if (!stored) return;
    let parsed: { code?: string; name?: string };
    try {
      parsed = JSON.parse(stored) as { code?: string; name?: string };
    } catch {
      window.localStorage.removeItem(GUEST_STORAGE_KEY);
      return;
    }
    if (!parsed?.code || !parsed?.name) return;
    let cancelled = false;
    const code = parsed.code;
    const name = parsed.name;
    void Promise.resolve().then(() => {
      if (cancelled) return;
      void connectGuest(code, name, true);
    });
    return () => {
      cancelled = true;
      guestSeqRef.current += 1;
    };
  }, [authLoading, user]);

  const handleGuestLogout = () => {
    guestSeqRef.current += 1;
    window.localStorage.removeItem(GUEST_STORAGE_KEY);
    setGuest(null);
    toast.success("Accès invité terminé.");
  };

  const filtered = useMemo(() => {
    const query = searchQuery.trim().toLowerCase();
    return documents.filter((doc) => {
      if (selectedCategory !== NO_CATEGORY) {
        const name = doc.document_categories?.name ?? "";
        if (selectedCategory === UNCATEGORIZED) {
          if (name) return false;
        } else if (name !== selectedCategory) {
          return false;
        }
      }
      if (!query) return true;
      return (
        doc.title.toLowerCase().includes(query) ||
        (doc.file_name || "").toLowerCase().includes(query) ||
        (doc.description || "").toLowerCase().includes(query)
      );
    });
  }, [documents, searchQuery, selectedCategory]);

  const handleOpenInKdrive = async (doc: Doc) => {
    if (!isSupabaseConfigured) return;
    const { data, error } = await supabase.functions.invoke("documents-kdrive?action=weburl", {
      body: { documentId: doc.id },
    });
    if (error || !data?.url) return toast.error("Lien kDrive indisponible");
    const link = document.createElement("a");
    link.href = data.url as string;
    link.target = "_blank";
    link.rel = "noopener noreferrer";
    document.body.appendChild(link);
    link.click();
    link.remove();
  };

  const handleMigrateKdrive = async (doc: Doc) => {
    setMigratingId(doc.id);
    const { data, error } = await supabase.functions.invoke("documents-kdrive?action=migrate", {
      body: { documentId: doc.id },
    });
    setMigratingId(null);
    if (error || !data?.success) return toast.error(data?.error || "Migration impossible");
    toast.success("Document migré : édition en ligne disponible");
    await fetchData();
  };

  if (authLoading) {
    return (
      <main className="flex min-h-screen items-center justify-center bg-slate-50 p-6">
        <div className="flex items-center gap-3 rounded-2xl border border-slate-200 bg-white px-5 py-4 text-sm font-medium text-slate-500 shadow-sm">
          <Loader2 className="h-5 w-5 animate-spin text-red-600" />
          Chargement de l'espace documents…
        </div>
      </main>
    );
  }

  if (!user && !guest) {
    return (
      <div className="mx-auto w-full max-w-[1450px] space-y-6 px-4 pt-6 pb-8 sm:px-6 md:px-[clamp(22px,4vw,60px)]">
          <PageBreadcrumb steps={[{ label: "Espace documents" }]} />
          <PortalPageHero
            eyebrow="Espace de travail"
            title="Les documents du syndicat, modifiables en ligne."
            description="Connectez-vous pour consulter et modifier les documents partagés directement dans votre navigateur, sans rien installer."
            icon={Lock}
          />
          <section className="rounded-[13px] border border-[#e9edf2] bg-white p-7 text-center sm:p-10">
            <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-[11px] bg-[#f5f7fa] text-[#68778a]">
              <Lock className="h-6 w-6" />
            </div>
            <h2 className="mt-4 text-xl font-extrabold text-[#17243a]">Connexion requise</h2>
            <p className="mx-auto mt-2 max-w-md text-sm leading-relaxed text-[#68778a]">
              L'édition en ligne est réservée aux membres connectés (administrateurs, représentants
              et gestionnaires de documents).
            </p>
          </section>

          <section className="rounded-[13px] border border-[#e9edf2] bg-white p-7 text-center sm:p-10">
            <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-2xl bg-teal-50 text-teal-600">
              <KeyRound className="h-7 w-7" />
            </div>
            <h2 className="mt-5 text-xl font-extrabold text-slate-900">Accès invité avec code</h2>
            <p className="mx-auto mt-2 max-w-md text-sm leading-relaxed text-slate-600">
              Vous avez reçu un code d'accès individuel ? Saisissez-le avec votre nom complet pour
              consulter et modifier les documents en ligne. Vos modifications sont enregistrées
              automatiquement et nominatives.
            </p>
            <form
              className="mx-auto mt-6 grid max-w-md gap-3"
              onSubmit={(event) => {
                event.preventDefault();
                void connectGuest(guestCode, guestName);
              }}
            >
              <Input
                value={guestCode}
                onChange={(event) => setGuestCode(event.target.value.toUpperCase())}
                placeholder="Code d'accès (ex. A7K2M9QP)"
                autoCapitalize="characters"
                autoCorrect="off"
                spellCheck={false}
              />
              <Input
                value={guestName}
                onChange={(event) => setGuestName(event.target.value)}
                placeholder="Votre nom complet"
              />
              <Button
                type="submit"
                disabled={guestLoading}
                className="gap-2 bg-teal-600 text-white hover:bg-teal-700"
              >
                {guestLoading && <Loader2 className="h-4 w-4 animate-spin" />}
                Accéder aux documents
              </Button>
            </form>
          </section>
      </div>
    );
  }

  return (
    <div className="mx-auto w-full max-w-[1450px] space-y-6 px-4 pt-6 pb-8 sm:px-6 md:px-[clamp(22px,4vw,60px)]">
        <PageBreadcrumb steps={[{ label: "Espace documents" }]} />
        <PortalPageHero
          eyebrow="Espace de travail"
          title="Les documents du syndicat, modifiables en ligne."
          description="Consultez et modifiez les documents partagés directement dans votre navigateur avec ONLYOFFICE, sans rien installer."
          icon={FilePenLine}
        />

        {guest && (
          <section className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-teal-200 bg-teal-50 p-4">
            <p className="text-sm font-semibold text-teal-900">
              Accès invité : {guest.name} — modifications enregistrées sous ce nom.
            </p>
            <Button
              type="button"
              variant="outline"
              size="sm"
              className="gap-2"
              onClick={handleGuestLogout}
            >
              <LogOut className="h-4 w-4" />
              Quitter l'accès invité
            </Button>
          </section>
        )}

        {!canUseEditor && (
          <section className="rounded-2xl border border-amber-200 bg-amber-50 p-4 text-sm leading-relaxed text-amber-900">
            L'édition en ligne est réservée aux administrateurs, représentants et gestionnaires de
            documents. Vous pouvez parcourir la liste ci-dessous.
          </section>
        )}

        <section className="flex flex-col gap-3 sm:flex-row sm:items-center">
          <div className="relative flex-1">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
            <Input
              value={searchQuery}
              onChange={(event) => setSearchQuery(event.target.value)}
              placeholder="Rechercher un document…"
              className="pl-9"
            />
          </div>
          <Select value={selectedCategory} onValueChange={setSelectedCategory}>
            <SelectTrigger className="w-full sm:w-52">
              <SelectValue placeholder="Catégorie" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value={NO_CATEGORY}>Toutes les catégories</SelectItem>
              <SelectItem value={UNCATEGORIZED}>Sans catégorie</SelectItem>
              {categories.map((category) => (
                <SelectItem key={category.id} value={category.name}>
                  {category.name}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </section>

        {loading ? (
          <div className="flex items-center justify-center gap-3 rounded-2xl border border-slate-200/80 bg-white py-16 text-slate-400 shadow-sm">
            <Loader2 className="h-5 w-5 animate-spin" />
            Chargement…
          </div>
        ) : filtered.length === 0 ? (
          <div className="rounded-2xl border border-slate-200/80 bg-white py-16 text-center shadow-sm">
            <FolderOpen className="mx-auto mb-3 h-12 w-12 text-slate-300" />
            <p className="text-slate-500">Aucun document trouvé</p>
          </div>
        ) : (
          <section className="grid gap-4 sm:grid-cols-2">
            {filtered.map((doc) => (
              <article
                key={doc.id}
                className="flex flex-col gap-3 rounded-[13px] border border-[#e9edf2] bg-white p-5"
              >
                <div className="flex items-start gap-3">
                  <div className="mt-0.5 rounded-xl bg-slate-100 p-2 text-slate-500">
                    <FileText className="h-5 w-5" />
                  </div>
                  <div className="min-w-0 flex-1">
                    <h2 className="truncate text-sm font-extrabold text-slate-900">
                      {doc.title}
                    </h2>
                    <p className="truncate text-xs text-slate-400">{doc.file_name}</p>
                  </div>
                  <Badge variant="secondary" className="shrink-0 text-[10px]">
                    {doc.document_categories?.name || "Sans catégorie"}
                  </Badge>
                </div>

                <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-slate-500">
                  <span>{formatDate(doc.created_at)}</span>
                  <span>{formatSize(doc.file_size)}</span>
                  <span className="font-medium text-slate-400">
                    {doc.storage_provider === "kdrive" ? "kDrive" : "Stockage syndicat"}
                  </span>
                </div>

                <div className="mt-auto flex flex-wrap gap-2">
                  {doc.file_name === "Suivi_EP_FO.xlsx" && (
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      className="gap-2"
                      onClick={() => navigate("/declarer-ep")}
                    >
                      <ClipboardList className="h-4 w-4" />
                      Saisir un EP
                    </Button>
                  )}
                  {doc.file_name === "Sondage_Reunion_FO_CSE2027.xlsx" && (
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      className="gap-2"
                      onClick={() => navigate("/sondage-cse")}
                    >
                      <ListChecks className="h-4 w-4" />
                      Indiquer ma participation
                    </Button>
                  )}
                  {doc.storage_provider === "supabase" && canOpenInOnlyOffice(doc) && canUseEditor && (
                    <>
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        className="gap-2"
                        onClick={() => setEditor({ doc, mode: "view" })}
                      >
                        <Eye className="h-4 w-4" />
                        Consulter
                      </Button>
                      <Button
                        type="button"
                        size="sm"
                        className="gap-2 rounded-lg bg-[#0e756f] text-white hover:bg-[#0b5e59]"
                        onClick={() => setEditor({ doc, mode: "edit" })}
                      >
                        <FilePenLine className="h-4 w-4" />
                        Modifier en ligne
                      </Button>
                    </>
                  )}
                  {doc.storage_provider === "kdrive" && canUseEditor && (
                    <Button
                      type="button"
                      size="sm"
                      className="gap-2 bg-teal-600 hover:bg-teal-700 text-white"
                      disabled={migratingId === doc.id}
                      onClick={() => handleMigrateKdrive(doc)}
                    >
                      {migratingId === doc.id ? (
                        <Loader2 className="h-4 w-4 animate-spin" />
                      ) : (
                        <Upload className="h-4 w-4" />
                      )}
                      Migrer vers OnlyOffice
                    </Button>
                  )}
                  {doc.storage_provider === "kdrive" && (
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      className="gap-2"
                      onClick={() => handleOpenInKdrive(doc)}
                    >
                      <ExternalLink className="h-4 w-4" />
                      Ouvrir dans kDrive
                    </Button>
                  )}
                </div>
              </article>
            ))}
          </section>
        )}
      {editor && (
        <OnlyOfficeEditor
          documentId={editor.doc.id}
          title={editor.doc.title || editor.doc.file_name}
          mode={editor.mode}
          onClose={() => setEditor(null)}
          accessToken={guest?.token ?? undefined}
        />
      )}
    </div>
  );
}
