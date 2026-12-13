export const PLAY_STORE_URL = "https://play.google.com/store/apps/details?id=com.fo.uesiliad";

export const PLAY_STORE_BADGE_URL = "/badges/google-play-badge-fr.svg";

export const APP_FEATURES = [
  "Actualités et communiqués FO COM en direct",
  "Vos droits et repères pratiques",
  "Prise de RDV en permanence et FAQ syndicale",
  "Messagerie interne pour vos demandes",
];

// Android : smartphones, tablettes, téléphones pliables et appareils XR Android.
export const detectAndroidDevice = (): boolean => {
  if (typeof navigator === "undefined") return false;
  return /Android/i.test(navigator.userAgent || "");
};

// iPhone, iPad, iPod (la version iOS de l'application est en préparation).
export const detectAppleDevice = (): boolean => {
  if (typeof navigator === "undefined") return false;
  return /iPhone|iPad|iPod/i.test(navigator.userAgent || "");
};
