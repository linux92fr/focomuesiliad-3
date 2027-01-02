import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { ReactNode } from "react";
import { callXlsxForm, useXlsxFormIdentity, type EpInfo } from "@/hooks/useXlsxForm";
import { PageBreadcrumb } from "@/components/PageBreadcrumb";
import { PortalPageHero } from "@/components/PortalPageHero";
import XlsxFormGuestConnect from "@/components/XlsxFormGuestConnect";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { toast } from "sonner";
import { ClipboardList, Loader2, Send } from "lucide-react";

type EpForm = {
  year: string;
  numero: string;
  dateReception: string;
  entite: string;
  dsrs: string;
  statut: string;
  elu: string;
  datePriseEnCharge: string;
  zone: string;
  sujet: string;
  dateEp: string;
  modalite: string;
  lieu: string;
  cr: string;
  commentaire: string;
  conclusion: string;
  transport: string;
};

const EMPTY_FORM: EpForm = {
  year: "",
  numero: "",
  dateReception: "",
  entite: "",
  dsrs: "",
  statut: "Non attribué",
  elu: "",
  datePriseEnCharge: "",
  zone: "",
  sujet: "",
  dateEp: "",
  modalite: "",
  lieu: "",
  cr: "",
  commentaire: "",
  conclusion: "",
  transport: "",
};

// shadcn/ui n'accepte pas de valeur vide dans un SelectItem :
// valeur sentinelle pour les champs optionnels.
const NONE = "__none__";
const fromSelect = (value: string) => (value === NONE ? "" : value);

const DEFAULT_LISTS = {
  entite: ["assunet", "FREE MOBILE", "FREE réseau", "FREE SAS", "iliad", "ROF"],
  entiteFutures: ["assunet", "FREE SAS", "iliad"],
  statut: ["Attribué", "Clôturé", "En attente", "Non attribué"],
};

function Field({ label, required, children }: { label: string; required?: boolean; children: ReactNode }) {
  return (
    <div className="space-y-1.5">
      <Label className="text-xs font-semibold text-slate-600">
        {label}
        {required ? <span className="text-red-600"> *</span> : null}
      </Label>
      {children}
    </div>
  );
}

export default function DeclarerEp() {
  const { user, authLoading, guest, setGuest, identified } = useXlsxFormIdentity();
  const [info, setInfo] = useState<EpInfo | null>(null);
  const [loadingInfo, setLoadingInfo] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [form, setForm] = useState<EpForm>(EMPTY_FORM);
  const [submitting, setSubmitting] = useState(false);
  const loadSeqRef = useRef(0);

  const set = <K extends keyof EpForm>(key: K, value: EpForm[K]) =>
    setForm((current) => ({ ...current, [key]: value }));

  const loadInfo = useCallback(async () => {
    const requestId = ++loadSeqRef.current;
    if (!identified) {
      setInfo(null);
      setLoadError(null);
      setLoadingInfo(false);
      return;
    }
    setLoadingInfo(true);
    setLoadError(null);
    try {
      const data = await callXlsxForm<EpInfo>("ep-info", guest, {});
      if (requestId !== loadSeqRef.current) return;
      setInfo(data);
      setForm((current) => ({ ...current, year: current.year || data.years[0] || "2026" }));
    } catch (error) {
      if (requestId !== loadSeqRef.current) return;
      setLoadError(error instanceof Error ? error.message : "Impossible de charger le formulaire.");
    } finally {
      if (requestId === loadSeqRef.current) {
        setLoadingInfo(false);
      }
    }
  }, [guest, identified]);

  useEffect(() => {
    if (authLoading) return;
    let cancelled = false;
    const requestId = ++loadSeqRef.current;
    const run = async () => {
      await Promise.resolve();
      if (cancelled || requestId !== loadSeqRef.current) return;
      if (!identified) {
        setInfo(null);
        setLoadError(null);
        setLoadingInfo(false);
        return;
      }
      setLoadingInfo(true);
      setLoadError(null);
      try {
        const data = await callXlsxForm<EpInfo>("ep-info", guest, {});
        if (cancelled || requestId !== loadSeqRef.current) return;
        setInfo(data);
        setForm((current) => ({ ...current, year: current.year || data.years[0] || "2026" }));
      } catch (error) {
        if (cancelled || requestId !== loadSeqRef.current) return;
        setLoadError(error instanceof Error ? error.message : "Impossible de charger le formulaire.");
      } finally {
        if (!cancelled && requestId === loadSeqRef.current) {
          setLoadingInfo(false);
        }
      }
    };
    void run();
    return () => {
      cancelled = true;
      loadSeqRef.current += 1;
    };
  }, [authLoading, guest, identified]);

  const lists = useMemo(
    () => ({
      entite: info?.lists.entite?.length ? info.lists.entite : DEFAULT_LISTS.entite,
      entiteFutures: info?.lists.entiteFutures?.length
        ? info.lists.entiteFutures
        : DEFAULT_LISTS.entiteFutures,
      elu: info?.lists.elu ?? [],
      dsrs: info?.lists.dsrs ?? [],
      zone: info?.lists.zone ?? [],
      modalite: info?.lists.modalite ?? [],
      statut: info?.lists.statut?.length ? info.lists.statut : DEFAULT_LISTS.statut,
      cr: info?.lists.cr ?? [],
      conclusion: info?.lists.conclusion ?? [],
      transport: info?.lists.transport ?? [],
    }),
    [info],
  );

  // Les entités disponibles dépendent de l'année (liste réduite à partir de 2027).
  const entiteOptions = form.year === "2026" ? lists.entite : lists.entiteFutures;
  const effectiveEntite =
    !form.entite || !entiteOptions.length || entiteOptions.includes(form.entite)
      ? form.entite
      : "";

  const handleSubmit = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!form.numero.trim() || !form.dateReception || !effectiveEntite || !form.sujet.trim()) {
      toast.error("Numéro EP, date de réception, entité et sujet sont obligatoires.");
      return;
    }
    setSubmitting(true);
    try {
      const result = await callXlsxForm<{ ok: true; sheet: string; row: number }>(
        "ep-submit",
        guest,
        {
          year: Number(form.year),
          ep: {
            numero: form.numero.trim(),
            dateReception: form.dateReception,
            entite: effectiveEntite,
            dsrs: form.dsrs,
            statut: form.statut,
            elu: form.elu,
            datePriseEnCharge: form.datePriseEnCharge,
            zone: form.zone,
            sujet: form.sujet.trim(),
            dateEp: form.dateEp,
            modalite: form.modalite,
            lieu: form.lieu.trim(),
            cr: form.cr,
            commentaire: form.commentaire.trim(),
            conclusion: form.conclusion,
            transport: form.transport,
          },
        },
      );
      toast.success(
        "EP enregistré dans la feuille « " + result.sheet + " » (ligne " + result.row + ").",
      );
      setForm((current) => ({ ...EMPTY_FORM, year: current.year }));
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "L'enregistrement a échoué.");
    } finally {
      setSubmitting(false);
    }
  };

  if (authLoading) {
    return (
      <main className="flex min-h-screen items-center justify-center bg-slate-50 p-6">
        <div className="flex items-center gap-3 rounded-2xl border border-slate-200 bg-white px-5 py-4 text-sm font-medium text-slate-500 shadow-sm">
          <Loader2 className="h-5 w-5 animate-spin text-red-600" />
          Chargement du formulaire…
        </div>
      </main>
    );
  }

  return (
    <main className="min-h-screen overflow-x-hidden bg-slate-50 p-3 sm:p-4 lg:p-8">
      <div className="mx-auto max-w-[1100px] space-y-6">
        <PageBreadcrumb steps={[{ label: "Déclarer un EP" }]} />
        <PortalPageHero
          eyebrow="Suivi des entretiens professionnels"
          title="Déclarer un EP dans le fichier de suivi."
          description="Saisissez un entretien professionnel : il est ajouté automatiquement à la feuille « Suivi des EP » de l'année choisie, sans modifier le reste du classeur."
          icon={ClipboardList}
        />

        {!user && !guest ? (
          <XlsxFormGuestConnect
            onConnected={setGuest}
            memberHint="Connectez-vous à votre espace membre pour déclarer un EP, ou utilisez un code d'accès nominatif."
          />
        ) : (
          <>
            {guest && (
              <section className="rounded-2xl border border-teal-200 bg-teal-50 p-4 text-sm font-semibold text-teal-900">
                Accès invité : {guest.name} — vos saisies sont tracées sous ce nom.
              </section>
            )}

            <div className="rounded-2xl border border-slate-200 bg-white p-4 text-sm leading-relaxed text-slate-600 shadow-sm">
              Vos nom et prénom ne sont pas écrits dans le fichier Excel : la ligne ajoutée est
              anonyme, mais chaque saisie est tracée nominativement dans les registres internes du
              syndicat. Le champ « Sujet » ne doit contenir aucune donnée personnelle.
            </div>

            {loadingInfo ? (
              <div className="flex items-center justify-center gap-3 rounded-2xl border border-slate-200/80 bg-white py-16 text-slate-400 shadow-sm">
                <Loader2 className="h-5 w-5 animate-spin" />
                Chargement des listes de référence…
              </div>
            ) : loadError ? (
              <div className="rounded-2xl border border-red-200 bg-red-50 p-5 text-sm text-red-800">
                <p className="font-semibold">{loadError}</p>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  className="mt-3"
                  onClick={() => void loadInfo()}
                >
                  Réessayer
                </Button>
              </div>
            ) : info ? (
              <form onSubmit={handleSubmit} className="space-y-6">
                <section className="rounded-3xl border border-slate-200/80 bg-white p-6 shadow-sm">
                  <div className="grid gap-4 sm:grid-cols-2">
                    <Field label="Année du suivi" required>
                      <Select
                        value={form.year}
                        onValueChange={(value) => {
                          const nextOptions = value === "2026" ? lists.entite : lists.entiteFutures;
                          setForm((current) => ({
                            ...current,
                            year: value,
                            entite:
                              current.entite && nextOptions.length && !nextOptions.includes(current.entite)
                                ? ""
                                : current.entite,
                          }));
                        }}
                      >
                        <SelectTrigger>
                          <SelectValue placeholder="Année" />
                        </SelectTrigger>
                        <SelectContent>
                          {info.years.map((year) => (
                            <SelectItem key={year} value={year}>
                              {year}
                            </SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                    </Field>

                    <Field label="Numéro EP" required>
                      <Input
                        value={form.numero}
                        onChange={(event) => set("numero", event.target.value)}
                        placeholder="Ex. EP-2026-014"
                      />
                    </Field>

                    <Field label="Date de réception du ticket" required>
                      <Input
                        type="date"
                        value={form.dateReception}
                        onChange={(event) => set("dateReception", event.target.value)}
                      />
                    </Field>

                    <Field label="Entité" required>
                      <Select value={effectiveEntite || NONE} onValueChange={(value) => set("entite", fromSelect(value))}>
                        <SelectTrigger>
                          <SelectValue placeholder="Entité" />
                        </SelectTrigger>
                        <SelectContent>
                          {entiteOptions.map((entite) => (
                            <SelectItem key={entite} value={entite}>
                              {entite}
                            </SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                    </Field>

                    <Field label="DS / RS ayant reçu le ticket">
                      <Select value={form.dsrs || NONE} onValueChange={(value) => set("dsrs", fromSelect(value))}>
                        <SelectTrigger>
                          <SelectValue placeholder="Non renseigné" />
                        </SelectTrigger>
                        <SelectContent>
                          <SelectItem value={NONE}>Non renseigné</SelectItem>
                          {lists.dsrs.map((value) => (
                            <SelectItem key={value} value={value}>
                              {value}
                            </SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                    </Field>

                    <Field label="Statut">
                      <Select value={form.statut || NONE} onValueChange={(value) => set("statut", fromSelect(value))}>
                        <SelectTrigger>
                          <SelectValue placeholder="Statut" />
                        </SelectTrigger>
                        <SelectContent>
                          {lists.statut.map((value) => (
                            <SelectItem key={value} value={value}>
                              {value}
                            </SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                    </Field>

                    <Field label="Élu attribué">
                      <Select value={form.elu || NONE} onValueChange={(value) => set("elu", fromSelect(value))}>
                        <SelectTrigger>
                          <SelectValue placeholder="Non renseigné" />
                        </SelectTrigger>
                        <SelectContent>
                          <SelectItem value={NONE}>Non renseigné</SelectItem>
                          {lists.elu.map((value) => (
                            <SelectItem key={value} value={value}>
                              {value}
                            </SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                    </Field>

                    <Field label="Date de prise en charge">
                      <Input
                        type="date"
                        value={form.datePriseEnCharge}
                        onChange={(event) => set("datePriseEnCharge", event.target.value)}
                      />
                    </Field>

                    <Field label="Zone géographique de l'EP">
                      <Select value={form.zone || NONE} onValueChange={(value) => set("zone", fromSelect(value))}>
                        <SelectTrigger>
                          <SelectValue placeholder="Non renseigné" />
                        </SelectTrigger>
                        <SelectContent>
                          <SelectItem value={NONE}>Non renseigné</SelectItem>
                          {lists.zone.map((value) => (
                            <SelectItem key={value} value={value}>
                              {value}
                            </SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                    </Field>

                    <Field label="Date de l'EP">
                      <Input
                        type="date"
                        value={form.dateEp}
                        onChange={(event) => set("dateEp", event.target.value)}
                      />
                    </Field>

                    <Field label="Modalité">
                      <Select value={form.modalite || NONE} onValueChange={(value) => set("modalite", fromSelect(value))}>
                        <SelectTrigger>
                          <SelectValue placeholder="Non renseigné" />
                        </SelectTrigger>
                        <SelectContent>
                          <SelectItem value={NONE}>Non renseigné</SelectItem>
                          {lists.modalite.map((value) => (
                            <SelectItem key={value} value={value}>
                              {value}
                            </SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                    </Field>

                    <Field label="Lieu de l'EP">
                      <Input
                        value={form.lieu}
                        onChange={(event) => set("lieu", event.target.value)}
                        placeholder="Ex. Paris, Siège social"
                      />
                    </Field>

                    <Field label="CR (compte rendu)">
                      <Select value={form.cr || NONE} onValueChange={(value) => set("cr", fromSelect(value))}>
                        <SelectTrigger>
                          <SelectValue placeholder="Non renseigné" />
                        </SelectTrigger>
                        <SelectContent>
                          <SelectItem value={NONE}>Non renseigné</SelectItem>
                          {lists.cr.map((value) => (
                            <SelectItem key={value} value={value}>
                              {value}
                            </SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                    </Field>

                    <Field label="Conclusion de l'EP">
                      <Select value={form.conclusion || NONE} onValueChange={(value) => set("conclusion", fromSelect(value))}>
                        <SelectTrigger>
                          <SelectValue placeholder="Non renseigné" />
                        </SelectTrigger>
                        <SelectContent>
                          <SelectItem value={NONE}>Non renseigné</SelectItem>
                          {lists.conclusion.map((value) => (
                            <SelectItem key={value} value={value}>
                              {value}
                            </SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                    </Field>

                    <Field label="Transport (si présentiel)">
                      <Select value={form.transport || NONE} onValueChange={(value) => set("transport", fromSelect(value))}>
                        <SelectTrigger>
                          <SelectValue placeholder="Non renseigné" />
                        </SelectTrigger>
                        <SelectContent>
                          <SelectItem value={NONE}>Non renseigné</SelectItem>
                          {lists.transport.map((value) => (
                            <SelectItem key={value} value={value}>
                              {value}
                            </SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                    </Field>

                    <Field label="Sujet de l'EP" required>
                      <Textarea
                        rows={3}
                        value={form.sujet}
                        onChange={(event) => set("sujet", event.target.value)}
                        placeholder="Objet de l'entretien professionnel (aucune donnée personnelle)"
                      />
                    </Field>

                    <Field label="Commentaire et/ou prochaine action">
                      <Textarea
                        rows={3}
                        value={form.commentaire}
                        onChange={(event) => set("commentaire", event.target.value)}
                        placeholder="Ex. CR à transmettre avant le 30/06"
                      />
                    </Field>
                  </div>
                </section>

                <div className="flex flex-col items-end gap-2">
                  <Button
                    type="submit"
                    disabled={submitting}
                    className="gap-2 rounded-lg bg-[#0e756f] text-white hover:bg-[#0b5e59]"
                  >
                    {submitting ? (
                      <Loader2 className="h-4 w-4 animate-spin" />
                    ) : (
                      <Send className="h-4 w-4" />
                    )}
                    Enregistrer dans le fichier de suivi
                  </Button>
                  <p className="text-xs text-slate-400">
                    Évitez de modifier ce fichier dans l'éditeur en ligne pendant la saisie.
                  </p>
                </div>
              </form>
            ) : null}
          </>
        )}
      </div>
    </main>
  );
}
