import { useCallback, useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore } from "react";
import { Link } from "react-router-dom";
import { CheckCircle2, ChevronRight, Clock, Smartphone, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  APP_FEATURES,
  PLAY_STORE_BADGE_URL,
  PLAY_STORE_URL,
  detectAndroidDevice,
  detectAppleDevice,
} from "@/lib/play-store";

const STORAGE_KEY = "focom-app-launch-popup-seen";
const subscribeToDevice = () => () => {};
const getServerDeviceSnapshot = () => false;

function wasAlreadySeen(): boolean {
  try {
    return localStorage.getItem(STORAGE_KEY) === "1";
  } catch {
    return false;
  }
}

function rememberSeen() {
  try {
    localStorage.setItem(STORAGE_KEY, "1");
  } catch {
    // Le popup restera visible au prochain chargement si le stockage est indisponible.
  }
}

export default function AppLaunchPopup() {
  // Le <dialog> ne doit exister dans le DOM que s'il a quelque chose à afficher :
  // un dialog fermé reste un calque plein écran (cf. règle dialog.native-modal
  // dans index.css) qui peut rendre toute la page non cliquable s'il traîne.
  const [shouldRender, setShouldRender] = useState(false);
  const [isOpen, setIsOpen] = useState(false);
  const isAndroidDevice = useSyncExternalStore(subscribeToDevice, detectAndroidDevice, getServerDeviceSnapshot);
  const isAppleDevice = useSyncExternalStore(subscribeToDevice, detectAppleDevice, getServerDeviceSnapshot);
  const dialogRef = useRef<HTMLDialogElement>(null);

  // Referme toujours le <dialog> natif AVANT que son nœud ne disparaisse du DOM :
  // un dialog modal retiré sans close() peut laisser toute la page inert (visible
  // mais plus cliquable) selon les navigateurs, l'état modal n'étant pas toujours
  // nettoyé au retrait du nœud. (Même précaution que CampaignPopup.)
  const closeDialogNode = useCallback(() => {
    const dialog = dialogRef.current;
    if (dialog?.open) dialog.close();
  }, []);

  useLayoutEffect(() => {
    const dialog = dialogRef.current;
    return () => {
      if (dialog?.open) dialog.close();
    };
  }, []);

  useEffect(() => {
    if (wasAlreadySeen()) return;
    // Laisse le temps au contenu de la page de se charger avant l'ouverture.
    const timer = window.setTimeout(() => {
      setShouldRender(true);
      setIsOpen(true);
    }, 1200);
    return () => window.clearTimeout(timer);
  }, []);

  const close = useCallback(() => {
    rememberSeen();
    setIsOpen(false);
  }, []);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    if (isOpen && !dialog.open) dialog.showModal();
    if (!isOpen && dialog.open) dialog.close();
  }, [isOpen]);

  if (!shouldRender) return null;

  return (
    <dialog
      ref={dialogRef}
      className="native-modal fixed inset-0 m-0 flex h-dvh w-dvw max-h-none max-w-none items-center justify-center overflow-y-auto border-0 bg-transparent p-3 sm:p-5"
      aria-labelledby="app-launch-popup-title"
      onCancel={(event) => {
        event.preventDefault();
        close();
      }}
      onClick={(event) => {
        if (event.target === event.currentTarget) close();
      }}
    >
      <div
        className="relative my-auto flex max-h-[92dvh] w-full max-w-lg flex-col overflow-y-auto rounded-2xl bg-white shadow-2xl sm:rounded-3xl"
        onClick={(event) => event.stopPropagation()}
      >
        <button
          type="button"
          onClick={close}
          aria-label="Fermer la fenêtre"
          className="absolute right-3 top-3 z-20 flex h-10 w-10 items-center justify-center rounded-full bg-white/95 text-slate-600 shadow-lg ring-1 ring-slate-200 transition hover:text-slate-900"
        >
          <X className="h-5 w-5" />
        </button>
        <div className="h-2 shrink-0 bg-gradient-to-r from-red-600 via-red-500 to-teal-600" />
        <div className="p-5 sm:p-7">
          <div className="mb-4 flex h-12 w-12 items-center justify-center rounded-2xl bg-red-50 text-red-600">
            <Smartphone className="h-6 w-6" />
          </div>
          <p className="mb-2 inline-flex rounded-full bg-red-50 px-3 py-1 text-[11px] font-extrabold uppercase tracking-[0.12em] text-red-700">
            Nouveau
          </p>
          <h2 id="app-launch-popup-title" className="pr-10 text-2xl font-black leading-tight text-slate-900 sm:text-3xl">
            L’application mobile FO COM UES ILIAD est disponible !
          </h2>
          <p className="mt-3 text-sm leading-relaxed text-slate-600">
            Toutes les informations du syndicat, au creux de la main. L’application FOCOM UES ILIAD est
            gratuite sur Google Play, pour tous les appareils Android : smartphones, tablettes, téléphones
            pliables et casques XR.
          </p>
          <ul className="mt-4 space-y-1.5">
            {APP_FEATURES.map((feature) => (
              <li key={feature} className="flex items-center gap-2 text-sm font-medium text-slate-700">
                <CheckCircle2 className="h-4 w-4 shrink-0 text-teal-600" /> {feature}
              </li>
            ))}
          </ul>
          <div className="mt-6 flex flex-col items-center gap-2.5">
            {isAndroidDevice ? (
              <a
                href={PLAY_STORE_URL}
                target="_blank"
                rel="noopener noreferrer"
                aria-label="Télécharger l’application FOCOM UES ILIAD sur Google Play"
                className="inline-block transition-transform duration-200 hover:-translate-y-0.5"
              >
                <img
                  src={PLAY_STORE_BADGE_URL}
                  alt="Disponible sur Google Play"
                  width="200"
                  height="59"
                  className="h-auto w-[200px]"
                  decoding="async"
                />
              </a>
            ) : isAppleDevice ? (
              <div className="w-full rounded-2xl border border-slate-100 bg-slate-50 p-4 text-center">
                <p className="flex items-center justify-center gap-2 text-sm font-bold text-slate-700">
                  <Clock className="h-4 w-4 shrink-0 text-teal-600" /> Version iOS en préparation
                </p>
                <p className="mt-1.5 text-xs leading-relaxed text-slate-500">
                  Arrive bientôt sur iPhone et iPad. En attendant, toute l’actualité FO COM reste disponible sur le site.
                </p>
              </div>
            ) : (
              <>
                <Button asChild className="w-full rounded-xl bg-[#dc2626] px-5 font-bold text-white hover:bg-red-700">
                  <a href={PLAY_STORE_URL} target="_blank" rel="noopener noreferrer">
                    Voir sur Google Play <ChevronRight className="ml-1 h-4 w-4" />
                  </a>
                </Button>
                <p className="text-center text-[11px] leading-tight text-slate-400">
                  Application gratuite pour tous les appareils Android (smartphones, tablettes, pliables, XR).
                  Version iOS bientôt disponible.
                </p>
              </>
            )}
            <Link
              to="/actualites/application-mobile-focom-ues-iliad"
              onClick={close}
              className="mt-1 inline-flex items-center gap-1 text-sm font-semibold text-teal-700 hover:text-teal-800"
            >
              Lire l’annonce complète <ChevronRight className="h-4 w-4" />
            </Link>
          </div>
        </div>
      </div>
    </dialog>
  );
}
