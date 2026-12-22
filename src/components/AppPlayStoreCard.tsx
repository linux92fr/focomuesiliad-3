import { useSyncExternalStore } from "react";
import { Button } from "@/components/ui/button";
import { CheckCircle2, ChevronRight, Clock, Smartphone } from "lucide-react";
import {
  APP_FEATURES,
  PLAY_STORE_BADGE_URL,
  PLAY_STORE_URL,
  detectAndroidDevice,
  detectAppleDevice,
} from "@/lib/play-store";

const subscribeToDevice = () => () => {};
const getServerDeviceSnapshot = () => false;

export default function AppPlayStoreCard() {
  const isAndroidDevice = useSyncExternalStore(subscribeToDevice, detectAndroidDevice, getServerDeviceSnapshot);
  const isAppleDevice = useSyncExternalStore(subscribeToDevice, detectAppleDevice, getServerDeviceSnapshot);

  return (
    <section className="relative mb-6 overflow-hidden rounded-2xl border border-teal-100 bg-white shadow-sm sm:rounded-3xl">
      <div aria-hidden="true" className="absolute inset-y-0 left-0 w-1.5 bg-gradient-to-b from-teal-500 to-red-600" />
      <div className="flex flex-col gap-4 p-5 pl-6 sm:p-6 sm:pl-7 lg:flex-row lg:items-center">
        <div className="flex min-w-0 flex-1 gap-4">
          <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl bg-red-50 text-red-600">
            <Smartphone className="h-6 w-6" />
          </div>
          <div className="min-w-0">
            <p className="mb-1 text-[11px] font-extrabold uppercase tracking-[0.14em] text-teal-600">Nouveau</p>
            <h2 className="text-lg font-extrabold leading-tight text-slate-900 sm:text-xl">
              L’application mobile FO COM UES ILIAD est disponible !
            </h2>
            <p className="mt-2 max-w-2xl text-sm leading-relaxed text-slate-600">
              Toutes les informations du syndicat, au creux de la main : l’application FOCOM UES ILIAD est
              gratuite sur Google Play, pour tous les appareils Android (smartphones, tablettes, pliables et XR).
            </p>
            <ul className="mt-3 flex flex-wrap gap-1.5">
              {APP_FEATURES.map((feature) => (
                <li key={feature} className="inline-flex items-center gap-1 rounded-full bg-slate-50 px-2.5 py-1 text-xs font-medium text-slate-600">
                  <CheckCircle2 className="h-3 w-3 shrink-0 text-teal-600" /> {feature}
                </li>
              ))}
            </ul>
          </div>
        </div>
        <div className="flex shrink-0 flex-col items-center justify-center gap-2 lg:pl-4">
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
                width="170"
                height="50"
                className="h-auto w-[170px]"
                decoding="async"
              />
            </a>
          ) : isAppleDevice ? (
            <>
              <div className="flex items-center gap-2 rounded-xl bg-slate-50 px-4 py-2.5 text-sm font-semibold text-slate-600">
                <Clock className="h-4 w-4 shrink-0 text-teal-600" /> Version iOS en préparation
              </div>
              <p className="max-w-[220px] text-center text-[11px] leading-tight text-slate-400">
                Arrive bientôt sur iPhone et iPad. En attendant, toute l’actualité FO COM reste sur le site.
              </p>
            </>
          ) : (
            <>
              <Button asChild className="rounded-xl bg-[#dc2626] px-5 font-bold text-white hover:bg-red-700">
                <a href={PLAY_STORE_URL} target="_blank" rel="noopener noreferrer">
                  Voir sur Google Play <ChevronRight className="ml-1 h-4 w-4" />
                </a>
              </Button>
              <p className="max-w-[220px] text-center text-[11px] leading-tight text-slate-400">
                Application gratuite pour tous les appareils Android (smartphones, tablettes, pliables, XR).
                Version iOS bientôt disponible.
              </p>
            </>
          )}
        </div>
      </div>
    </section>
  );
}
