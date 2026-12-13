import { useEffect, useId, useRef, useState } from "react";
import { AlertCircle, Loader2, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { supabase } from "@/integrations/supabase/client";

declare global {
  interface Window {
    DocsAPI?: {
      DocEditor: new (
        elementId: string,
        config: Record<string, unknown>,
      ) => {
        destroyEditor?: () => void;
      };
    };
  }
}

interface OnlyOfficeEditorProps {
  documentId: string;
  title: string;
  mode?: "edit" | "view";
  onClose: () => void;
  accessToken?: string | null;
}

const DOCUMENT_SERVER_URL = (
  import.meta.env.VITE_ONLYOFFICE_DOCUMENT_SERVER_URL ||
  "https://docs.focomues-iliad.fr"
).replace(/\/+$/, "");
const ONLYOFFICE_API_URL = (
  import.meta.env.VITE_ONLYOFFICE_API_URL ||
  "/api"
).replace(/\/+$/, "");

// Sur téléphone, le service signe une config "mobile" (lecture seule) et
// DocsAPI fixe l'iframe en plein écran : le rendu doit être adapté.
const isMobileDevice = () =>
  typeof navigator !== "undefined" &&
  /Mobi|Android|iPhone|iPad|iPod/i.test(navigator.userAgent);

let scriptPromise: Promise<void> | null = null;

function loadOnlyOfficeApi() {
  if (window.DocsAPI) return Promise.resolve();
  if (scriptPromise) return scriptPromise;

  scriptPromise = new Promise((resolve, reject) => {
    const script = document.createElement("script");
    script.src = `${DOCUMENT_SERVER_URL}/web-apps/apps/api/documents/api.js`;
    script.async = true;
    script.dataset.onlyofficeDocsApi = "true";
    script.onload = () => resolve();
    script.onerror = () => {
      scriptPromise = null;
      reject(new Error("Impossible de charger l’API ONLYOFFICE."));
    };
    document.head.appendChild(script);
  });

  return scriptPromise;
}

export default function OnlyOfficeEditor({
  documentId,
  title,
  mode = "edit",
  onClose,
  accessToken,
}: OnlyOfficeEditorProps) {
  const reactId = useId();
  const editorElementId = `onlyoffice-${reactId.replace(/[^a-zA-Z0-9_-]/g, "")}`;
  const editorRef = useRef<{ destroyEditor?: () => void } | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const isMobile = isMobileDevice();

  useEffect(() => {
    let active = true;

    const openEditor = async () => {
      setLoading(true);
      setError("");

      try {
        await loadOnlyOfficeApi();
        let sessionToken = accessToken ?? null;
        if (!sessionToken) {
          const {
            data: { session },
          } = await supabase.auth.getSession();
          sessionToken = session?.access_token ?? null;
        }
        if (!sessionToken) throw new Error("Session expirée.");

        const response = await fetch(`${ONLYOFFICE_API_URL}/onlyoffice/config`, {
          method: "POST",
          headers: {
            authorization: `Bearer ${sessionToken}`,
            "content-type": "application/json",
          },
          body: JSON.stringify({ documentId, mode }),
        });
        const payload = await response.json().catch(() => ({}));
        if (!response.ok || !payload.config) {
          throw new Error(payload.error || "Configuration ONLYOFFICE indisponible.");
        }

        if (!active || !window.DocsAPI) return;
        const config = {
          ...payload.config,
          events: {
            onDocumentReady: () => setLoading(false),
            onError: () => {
              setError("ONLYOFFICE n’a pas pu ouvrir ce document.");
              setLoading(false);
            },
          },
        };
        editorRef.current = new window.DocsAPI.DocEditor(editorElementId, config);
      } catch (openError) {
        if (!active) return;
        setError(
          openError instanceof Error
            ? openError.message
            : "Impossible d’ouvrir l’éditeur.",
        );
        setLoading(false);
      }
    };

    void openEditor();
    return () => {
      active = false;
      editorRef.current?.destroyEditor?.();
      editorRef.current = null;
      // DocsAPI modifie le style du body pour le mode mobile : on le restaure.
      if (typeof document !== "undefined") {
        document.body.style.overscrollBehaviorY = "";
      }
    };
  }, [documentId, editorElementId, mode, accessToken]);

  // Rendu mobile : l'iframe DocsAPI est en position:fixed plein écran, la
  // fenêtre modale classique passe donc derrière lui.
  if (isMobile) {
    return (
      <div
        className="fixed inset-0 z-[100] bg-slate-950"
        role="dialog"
        aria-modal="true"
        aria-label={`Éditeur ONLYOFFICE : ${title}`}
      >
        <div id={editorElementId} className="absolute inset-0" />
        {mode === "edit" && (
          <div className="pointer-events-none fixed left-3 top-3 z-10 rounded-full bg-slate-950/70 px-3 py-1 text-[10px] font-semibold text-white/90 backdrop-blur">
            Lecture seule sur mobile
          </div>
        )}
        <Button
          type="button"
          size="sm"
          onClick={onClose}
          className="fixed right-3 top-3 z-10 gap-2 bg-slate-950/70 text-white backdrop-blur hover:bg-slate-900"
        >
          <X className="h-4 w-4" />
          Fermer
        </Button>
        {loading && (
          <div className="fixed inset-0 z-20 grid place-items-center bg-slate-950">
            <div className="flex items-center gap-3 text-sm font-semibold text-white/80">
              <Loader2 className="h-5 w-5 animate-spin text-teal-400" />
              Préparation de l’éditeur…
            </div>
          </div>
        )}
        {error && (
          <div className="fixed inset-0 z-20 grid place-items-center bg-slate-950 p-6">
            <div className="max-w-sm rounded-2xl border border-red-200 bg-white p-6 text-center shadow-sm">
              <AlertCircle className="mx-auto h-8 w-8 text-red-600" />
              <p className="mt-3 font-extrabold text-slate-900">Éditeur indisponible</p>
              <p className="mt-2 text-sm leading-relaxed text-slate-600">{error}</p>
              <Button type="button" variant="outline" size="sm" className="mt-4" onClick={onClose}>
                Fermer
              </Button>
            </div>
          </div>
        )}
      </div>
    );
  }

  return (
    <div
      className="fixed inset-0 z-[100] flex flex-col bg-slate-950/90 p-2 backdrop-blur-sm sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-label={`Éditeur ONLYOFFICE : ${title}`}
    >
      <div className="flex min-h-0 flex-1 flex-col overflow-hidden rounded-2xl bg-white shadow-2xl">
        <header className="flex items-center justify-between gap-4 border-b border-slate-200 px-4 py-3 sm:px-5">
          <div className="min-w-0">
            <p className="text-[10px] font-extrabold uppercase tracking-[0.14em] text-teal-600">
              Édition ONLYOFFICE
            </p>
            <h2 className="truncate text-sm font-extrabold text-slate-900 sm:text-base">
              {title}
            </h2>
          </div>
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={onClose}
            className="shrink-0 gap-2"
          >
            <X className="h-4 w-4" />
            Fermer
          </Button>
        </header>

        <div className="relative min-h-0 flex-1">
          <div id={editorElementId} className="h-full min-h-[480px] w-full" />
          {loading && (
            <div className="absolute inset-0 grid place-items-center bg-slate-50">
              <div className="flex items-center gap-3 text-sm font-semibold text-slate-500">
                <Loader2 className="h-5 w-5 animate-spin text-teal-600" />
                Préparation de l’éditeur…
              </div>
            </div>
          )}
          {error && (
            <div className="absolute inset-0 grid place-items-center bg-slate-50 p-6">
              <div className="max-w-lg rounded-2xl border border-red-200 bg-white p-6 text-center shadow-sm">
                <AlertCircle className="mx-auto h-8 w-8 text-red-600" />
                <p className="mt-3 font-extrabold text-slate-900">
                  Éditeur indisponible
                </p>
                <p className="mt-2 text-sm leading-relaxed text-slate-600">
                  {error}
                </p>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
