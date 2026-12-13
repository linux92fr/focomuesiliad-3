import { useState, type ReactNode } from "react";

// Indice de l'Avent : indice du quiz quotidien, caché sur une page du site.
// Forme mixte : icône discrète qui déplie le texte de l'indice, déverrouillage
// automatique le jour venu (heure de Paris). Avant le jour J, l'indice reste
// verrouillé et le texte n'apparaît pas.

function parisDay(): number {
  const formatted = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Europe/Paris",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(new Date());
  const [y, m, d] = formatted.split("-").map(Number);
  if (y !== 2026 || m !== 12) return y > 2026 ? 25 : 0;
  return d;
}

export default function IndiceAvent({ day, children }: { day: number; children: ReactNode }) {
  const [open, setOpen] = useState(false);
  const unlocked = parisDay() >= day;
  return (
    <div className="rounded-xl border border-dashed border-amber-400/70 bg-amber-50/70 p-3">
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        className="flex w-full items-center gap-2 text-left text-sm font-semibold text-amber-900"
        aria-expanded={open}
      >
        <span aria-hidden="true" className="text-base">
          {unlocked ? "🕯️" : "🔒"}
        </span>
        <span>
          {unlocked
            ? "Indice de l'Avent, jour " + day + " : cliquez pour le révéler"
            : "Indice de l'Avent, jour " + day + " (à déverrouiller le " + day + " décembre)"}
        </span>
        <span className="ml-auto shrink-0 text-xs" aria-hidden="true">
          {open ? "▲" : "▼"}
        </span>
      </button>
      {open && (
        <p className="mt-2 rounded-lg bg-white/80 px-3 py-2 text-sm leading-relaxed text-amber-950">
          {unlocked
            ? children
            : "Patience : cet indice sera dévoilé le " + day + " décembre, en même temps que la case du jour."}
        </p>
      )}
    </div>
  );
}
