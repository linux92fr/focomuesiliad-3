import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  callXlsxForm,
  useXlsxFormIdentity,
  type SondageInfo,
  type SondageRecap,
  type SondageSubmitResult,
} from "@/hooks/useXlsxForm";
import { PageBreadcrumb } from "@/components/PageBreadcrumb";
import { PortalPageHero } from "@/components/PortalPageHero";
import XlsxFormGuestConnect from "@/components/XlsxFormGuestConnect";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Badge } from "@/components/ui/badge";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { RadioGroup, RadioGroupItem } from "@/components/ui/radio-group";
import { toast } from "sonner";
import { AlertCircle, CalendarCheck, ListChecks, Loader2, Send } from "lucide-react";

const NONE = "__none__";
const fromSelect = (value: string) => (value === NONE ? "" : value);

const formatMeetingDate = (iso: string | null) =>
  iso
    ? new Date(iso).toLocaleDateString("fr-FR", {
        day: "2-digit",
        month: "long",
        year: "numeric",
      })
    : "";

export default function SondageCse() {
  const { user, authLoading, guest, setGuest, identified } = useXlsxFormIdentity();
  const identityKey = user ? `user:${user.id}` : guest ? `guest:${guest.code}` : "";
  const [info, setInfo] = useState<SondageInfo | null>(null);
  const [loadingInfo, setLoadingInfo] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [recap, setRecap] = useState<SondageRecap | null>(null);
  const [recapError, setRecapError] = useState(false);
  const [titulaireSel, setTitulaireSel] = useState("");
  const titulaireRef = useRef<string | null>(null);
  const [meeting, setMeeting] = useState("");
  const meetingRef = useRef("");
  const isDirtyRef = useRef(false);
  const loadedIdentityRef = useRef("");
  const loadSeqRef = useRef(0);
  const recapSeqRef = useRef(0);
  const [statut, setStatut] = useState("");
  const [mode, setMode] = useState("");
  const [suppleant, setSuppleant] = useState("");
  const [modeSuppleant, setModeSuppleant] = useState("");
  const [submitting, setSubmitting] = useState(false);

  const applySavedResponse = useCallback(
    (sourceInfo: SondageInfo, targetMeeting: string, targetTitulaire: string) => {
      const ownTitulaire = sourceInfo.me.titulaire ?? null;
      const ownAdmin = sourceInfo.me.isAdmin ?? false;
      const isOwnLine = Boolean(ownTitulaire) && (!ownAdmin || targetTitulaire === ownTitulaire);
      const saved = isOwnLine ? sourceInfo.me.responses[targetMeeting] : null;
      if (saved) {
        setStatut(saved.statut === "Disponible" || saved.statut === "Indisponible" ? saved.statut : "");
        setMode(saved.mode || "");
        setSuppleant(saved.suppleant || "");
        setModeSuppleant(saved.modeSuppleant || "");
      } else {
        setStatut("");
        setMode("");
        setSuppleant("");
        setModeSuppleant("");
      }
    },
    [],
  );

  const loadInfo = useCallback(async () => {
    const requestId = ++loadSeqRef.current;
    if (!identified) {
      loadedIdentityRef.current = "";
      isDirtyRef.current = false;
      titulaireRef.current = null;
      meetingRef.current = "";
      setInfo(null);
      setLoadError(null);
      setRecap(null);
      setRecapError(false);
      setTitulaireSel("");
      setMeeting("");
      setStatut("");
      setMode("");
      setSuppleant("");
      setModeSuppleant("");
      setLoadingInfo(false);
      return;
    }
    const identityChanged = loadedIdentityRef.current !== identityKey;
    setLoadingInfo(true);
    setLoadError(null);
    try {
      const data = await callXlsxForm<SondageInfo>("sondage-info", guest, {});
      if (requestId !== loadSeqRef.current) return;

      loadedIdentityRef.current = identityKey;
      const selectedTitulaire = identityChanged
        ? data.me.titulaire || ""
        : (titulaireRef.current ?? (data.me.titulaire || ""));
      titulaireRef.current = selectedTitulaire;
      const selectedMeeting = identityChanged
        ? data.meetings[0]?.sheet || ""
        : meetingRef.current || data.meetings[0]?.sheet || "";
      meetingRef.current = selectedMeeting;
      setInfo(data);
      setTitulaireSel(selectedTitulaire);
      setMeeting(selectedMeeting);
      if (identityChanged || !isDirtyRef.current) {
        isDirtyRef.current = false;
        applySavedResponse(data, selectedMeeting, selectedTitulaire);
      }
    } catch (error) {
      if (requestId !== loadSeqRef.current) return;
      setLoadError(error instanceof Error ? error.message : "Impossible de charger le sondage.");
    } finally {
      if (requestId === loadSeqRef.current) {
        setLoadingInfo(false);
      }
    }
  }, [applySavedResponse, guest, identified, identityKey]);

  const loadRecap = useCallback(async () => {
    const requestId = ++recapSeqRef.current;
    if (!identified) return;
    try {
      const data = await callXlsxForm<SondageRecap>("sondage-recap", guest, {});
      if (requestId !== recapSeqRef.current) return;
      setRecap(data);
      setRecapError(false);
    } catch {
      if (requestId !== recapSeqRef.current) return;
      setRecapError(true);
    }
  }, [guest, identified]);

  useEffect(() => {
    if (authLoading) return;
    let cancelled = false;
    const run = async () => {
      await Promise.resolve();
      if (cancelled) return;
      await loadInfo();
      if (cancelled) return;
      await loadRecap();
    };
    void run();
    return () => {
      cancelled = true;
      loadSeqRef.current += 1;
      recapSeqRef.current += 1;
    };
  }, [authLoading, loadInfo, loadRecap]);

  const isAdmin = info?.me.isAdmin ?? false;
  const myTitulaire = info?.me.titulaire ?? null;
  // Un admin peut renseigner la ligne de n'importe quel titulaire ;
  // les autres membres et invités ne peuvent modifier que leur propre ligne.
  const activeTitulaire = isAdmin ? titulaireSel : myTitulaire || "";

  const meetings = useMemo(() => info?.meetings ?? [], [info]);
  const meetingDate = useMemo(
    () => meetings.find((item) => item.sheet === meeting)?.date ?? null,
    [meetings, meeting],
  );

  const handleMeetingChange = (nextMeeting: string) => {
    meetingRef.current = nextMeeting;
    isDirtyRef.current = false;
    setMeeting(nextMeeting);
    if (info) applySavedResponse(info, nextMeeting, titulaireSel);
  };

  const handleTitulaireChange = (nextTitulaire: string) => {
    titulaireRef.current = nextTitulaire;
    isDirtyRef.current = false;
    setTitulaireSel(nextTitulaire);
    if (info) applySavedResponse(info, meeting, nextTitulaire);
  };

  const handleSubmit = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!meeting) {
      toast.error("Sélectionnez une réunion.");
      return;
    }
    if (isAdmin && !activeTitulaire) {
      toast.error("Sélectionnez le titulaire concerné.");
      return;
    }
    if (statut !== "Disponible" && statut !== "Indisponible") {
      toast.error("Indiquez si le titulaire est disponible ou non.");
      return;
    }
    if (statut === "Disponible" && !mode) {
      toast.error("Sélectionnez le mode de participation.");
      return;
    }
    if (statut === "Indisponible" && !modeSuppleant) {
      toast.error("Sélectionnez le mode de participation du suppléant.");
      return;
    }
    setSubmitting(true);
    try {
      const result = await callXlsxForm<SondageSubmitResult>("sondage-submit", guest, {
        meeting,
        statut,
        mode: statut === "Disponible" ? mode : "",
        suppleant: statut === "Indisponible" ? suppleant : "",
        modeSuppleant: statut === "Indisponible" ? modeSuppleant : "",
        ...(isAdmin && activeTitulaire ? { titulaire: activeTitulaire } : {}),
      });
      toast.success(
        "Participation enregistrée pour la réunion du " +
          (formatMeetingDate(meetingDate) || meeting) +
          "." +
          (result.statut === "Indisponible" && result.suppleant
            ? " Suppléant affecté : " + result.suppleant + "."
            : ""),
      );
      setInfo((current) => {
        if (!current) return current;
        const responses = { ...current.me.responses };
        if (result.titulaire === current.me.titulaire) {
          responses[meeting] = {
            statut: result.statut,
            mode: result.mode ?? "",
            suppleant: result.suppleant ?? "",
            modeSuppleant: result.modeSuppleant ?? "",
          };
        }
        return { ...current, me: { ...current.me, responses } };
      });
      // Mise à jour locale du tableau récapitulatif (sans recharger le fichier).
      setRecap((current) => {
        if (!current) return current;
        const rows = current.recap[meeting] ?? [];
        const updated = rows.map((row) =>
          row.titulaire === result.titulaire
            ? {
                ...row,
                statut: result.statut,
                mode: result.mode ?? "",
                suppleant: result.suppleant ?? "",
                modeSuppleant: result.modeSuppleant ?? "",
              }
            : row,
        );
        return { ...current, recap: { ...current.recap, [meeting]: updated } };
      });
      isDirtyRef.current = false;
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "L'enregistrement a échoué.");
    } finally {
      setSubmitting(false);
    }
  };

  const recapRows = meeting && recap ? recap.recap[meeting] ?? [] : [];
  const answeredCount = recapRows.filter(
    (row) => row.statut === "Disponible" || row.statut === "Indisponible",
  ).length;

  if (authLoading) {
    return (
      <main className="flex min-h-screen items-center justify-center bg-slate-50 p-6">
        <div className="flex items-center gap-3 rounded-2xl border border-slate-200 bg-white px-5 py-4 text-sm font-medium text-slate-500 shadow-sm">
          <Loader2 className="h-5 w-5 animate-spin text-red-600" />
          Chargement du sondage…
        </div>
      </main>
    );
  }

  return (
    <main className="min-h-screen overflow-x-hidden bg-slate-50 p-3 sm:p-4 lg:p-8">
      <div className="mx-auto max-w-[900px] space-y-6">
        <PageBreadcrumb steps={[{ label: "Sondage des réunions CSE" }]} />
        <PortalPageHero
          eyebrow="Réunions du CSE 2027"
          title="Indiquer ma participation aux réunions du CSE."
          description="Pour chaque réunion, indiquez si vous êtes disponible (visio ou présentiel) ou indisponible avec le suppléant remplaçant. La feuille de sondage est mise à jour automatiquement."
          icon={CalendarCheck}
        />

        {!user && !guest ? (
          <XlsxFormGuestConnect
            onConnected={setGuest}
            memberHint="Connectez-vous à votre espace membre pour indiquer votre participation, ou utilisez un code d'accès nominatif."
          />
        ) : loadingInfo ? (
          <div className="flex items-center justify-center gap-3 rounded-2xl border border-slate-200/80 bg-white py-16 text-slate-400 shadow-sm">
            <Loader2 className="h-5 w-5 animate-spin" />
            Chargement des réunions…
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
          <>
            {guest && (myTitulaire || isAdmin) && (
              <section className="rounded-2xl border border-teal-200 bg-teal-50 p-4 text-sm font-semibold text-teal-900">
                Accès invité : {guest.name}
                {myTitulaire ? " — votre ligne de titulaire : " + myTitulaire : ""}
              </section>
            )}

            {!myTitulaire && !isAdmin && (
              <section className="flex items-start gap-3 rounded-2xl border border-amber-200 bg-amber-50 p-4 text-sm leading-relaxed text-amber-900">
                <AlertCircle className="mt-0.5 h-5 w-5 shrink-0" />
                <p>
                  La saisie est réservée aux titulaires du CSE. Votre nom ne figure pas dans la
                  liste des titulaires, mais vous pouvez consulter les réponses ci-dessous.
                </p>
              </section>
            )}

            <section className="space-y-1.5 rounded-3xl border border-slate-200/80 bg-white p-6 shadow-sm">
              <Label className="text-xs font-semibold text-slate-600">
                Réunion concernée <span className="text-red-600">*</span>
              </Label>
              <Select value={meeting} onValueChange={handleMeetingChange}>
                <SelectTrigger>
                  <SelectValue placeholder="Réunion" />
                </SelectTrigger>
                <SelectContent>
                  {meetings.map((item) => (
                    <SelectItem key={item.sheet} value={item.sheet}>
                      {formatMeetingDate(item.date) || item.sheet}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
              <p className="text-xs text-slate-400">
                Sélectionnez une réunion pour saisir ou consulter les réponses la concernant.
              </p>
            </section>

            {(myTitulaire || isAdmin) && (
              <form onSubmit={handleSubmit} className="space-y-6">
                <section className="space-y-5 rounded-3xl border border-slate-200/80 bg-white p-6 shadow-sm">
                  {isAdmin && (
                    <div className="space-y-1.5">
                      <Label className="text-xs font-semibold text-slate-600">
                        Titulaire concerné (mode administrateur){" "}
                        <span className="text-red-600">*</span>
                      </Label>
                      <Select
                        value={titulaireSel || NONE}
                        onValueChange={(value) => handleTitulaireChange(fromSelect(value))}
                      >
                        <SelectTrigger>
                          <SelectValue placeholder="Titulaire" />
                        </SelectTrigger>
                        <SelectContent>
                          <SelectItem value={NONE}>Sélectionner…</SelectItem>
                          {info.titulaires.map((value) => (
                            <SelectItem key={value} value={value}>
                              {value}
                            </SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                    </div>
                  )}

                  <div className="space-y-2">
                    <Label className="text-xs font-semibold text-slate-600">
                      Disponibilité <span className="text-red-600">*</span>
                    </Label>
                    <RadioGroup
                      value={statut}
                      onValueChange={(value) => {
                        isDirtyRef.current = true;
                        setStatut(value);
                      }}
                      className="gap-3"
                    >
                      <div className="flex items-center gap-2">
                        <RadioGroupItem value="Disponible" id="statut-disponible" />
                        <Label htmlFor="statut-disponible" className="cursor-pointer font-normal">
                          Disponible
                        </Label>
                      </div>
                      <div className="flex items-center gap-2">
                        <RadioGroupItem value="Indisponible" id="statut-indisponible" />
                        <Label htmlFor="statut-indisponible" className="cursor-pointer font-normal">
                          Indisponible
                        </Label>
                      </div>
                    </RadioGroup>
                  </div>

                  {statut === "Disponible" && (
                    <div className="space-y-1.5">
                      <Label className="text-xs font-semibold text-slate-600">
                        Mode de participation <span className="text-red-600">*</span>
                      </Label>
                      <Select
                        value={mode || NONE}
                        onValueChange={(value) => {
                          isDirtyRef.current = true;
                          setMode(fromSelect(value));
                        }}
                      >
                        <SelectTrigger>
                          <SelectValue placeholder="Mode" />
                        </SelectTrigger>
                        <SelectContent>
                          <SelectItem value={NONE}>Sélectionner…</SelectItem>
                          {info.modes.map((value) => (
                            <SelectItem key={value} value={value}>
                              {value}
                            </SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                    </div>
                  )}

                  {statut === "Indisponible" && (
                    <div className="grid gap-4 sm:grid-cols-2">
                      <div className="space-y-1.5">
                        <Label className="text-xs font-semibold text-slate-600">
                          Suppléant remplaçant{" "}
                          <span className="font-normal text-slate-400">
                            (automatique par défaut)
                          </span>
                        </Label>
                        <Select
                          value={suppleant || NONE}
                          onValueChange={(value) => {
                            isDirtyRef.current = true;
                            setSuppleant(fromSelect(value));
                          }}
                        >
                          <SelectTrigger>
                            <SelectValue placeholder="Suppléant" />
                          </SelectTrigger>
                          <SelectContent>
                            <SelectItem value={NONE}>
                              Automatique : 1er suppléant disponible
                            </SelectItem>
                            {info.suppleants.map((value) => (
                              <SelectItem key={value} value={value}>
                                {value}
                              </SelectItem>
                            ))}
                          </SelectContent>
                        </Select>
                        <p className="text-xs text-slate-400">
                          Si vous n'en désignez pas, le premier suppléant non déjà affecté à cette
                          réunion est choisi automatiquement (1er arrivé, 1er servi).
                        </p>
                      </div>
                      <div className="space-y-1.5">
                        <Label className="text-xs font-semibold text-slate-600">
                          Mode de participation du suppléant{" "}
                          <span className="text-red-600">*</span>
                        </Label>
                        <Select
                          value={modeSuppleant || NONE}
                          onValueChange={(value) => {
                            isDirtyRef.current = true;
                            setModeSuppleant(fromSelect(value));
                          }}
                        >
                          <SelectTrigger>
                            <SelectValue placeholder="Mode" />
                          </SelectTrigger>
                          <SelectContent>
                            <SelectItem value={NONE}>Sélectionner…</SelectItem>
                            {info.modes.map((value) => (
                              <SelectItem key={value} value={value}>
                                {value}
                              </SelectItem>
                            ))}
                          </SelectContent>
                        </Select>
                      </div>
                    </div>
                  )}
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
                    Enregistrer ma participation
                  </Button>
                  <p className="text-xs text-slate-400">
                    Évitez de modifier ce fichier dans l'éditeur en ligne pendant la saisie.
                  </p>
                </div>
              </form>
            )}

            <section className="rounded-[13px] border border-[#e9edf2] bg-white p-6">
              <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-start gap-3">
                  <ListChecks className="mt-0.5 h-5 w-5 shrink-0 text-teal-600" />
                  <div>
                    <h2 className="text-sm font-extrabold text-slate-900">Qui a répondu ?</h2>
                    <p className="text-xs text-slate-500">
                      Réponses enregistrées dans la feuille pour la réunion sélectionnée.
                    </p>
                  </div>
                </div>
                {recapRows.length > 0 && (
                  <Badge variant="secondary" className="shrink-0">
                    {answeredCount} / {recapRows.length} réponses
                  </Badge>
                )}
              </div>

              {recapError ? (
                <div className="rounded-2xl border border-slate-200 bg-slate-50 p-4 text-sm text-slate-600">
                  <p>Impossible de charger le tableau des réponses.</p>
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    className="mt-3"
                    onClick={() => void loadRecap()}
                  >
                    Réessayer
                  </Button>
                </div>
              ) : !recap ? (
                <div className="flex items-center justify-center gap-3 py-8 text-sm text-slate-400">
                  <Loader2 className="h-4 w-4 animate-spin" />
                  Chargement des réponses…
                </div>
              ) : recapRows.length === 0 ? (
                <p className="py-4 text-sm text-slate-400">
                  Sélectionnez une réunion pour voir les réponses.
                </p>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full border-collapse text-sm">
                    <thead>
                      <tr className="border-b border-slate-200 text-left text-xs uppercase tracking-wide text-slate-500">
                        <th className="py-2 pr-4 font-semibold">Titulaire</th>
                        <th className="py-2 pr-4 font-semibold">Réponse</th>
                        <th className="py-2 font-semibold">Participation</th>
                      </tr>
                    </thead>
                    <tbody>
                      {recapRows.map((row) => (
                        <tr
                          key={row.titulaire}
                          className={
                            "border-b border-slate-100 last:border-b-0" +
                            (row.titulaire === myTitulaire ? " bg-teal-50/50" : "")
                          }
                        >
                          <td className="py-2.5 pr-4 font-medium text-slate-900">
                            {row.titulaire}
                            {row.titulaire === myTitulaire ? (
                              <span className="ml-2 text-xs font-semibold text-teal-700">
                                (vous)
                              </span>
                            ) : null}
                          </td>
                          <td className="py-2.5 pr-4">
                            {row.statut === "Disponible" ? (
                              <span className="inline-block rounded-full bg-teal-50 px-2.5 py-0.5 text-xs font-bold text-teal-700">
                                Disponible
                              </span>
                            ) : row.statut === "Indisponible" ? (
                              <span className="inline-block rounded-full bg-amber-50 px-2.5 py-0.5 text-xs font-bold text-amber-700">
                                Indisponible
                              </span>
                            ) : (
                              <span className="text-xs text-slate-400">Pas encore répondu</span>
                            )}
                          </td>
                          <td className="py-2.5 text-slate-600">
                            {row.statut === "Disponible"
                              ? row.mode || "—"
                              : row.statut === "Indisponible"
                                ? row.suppleant
                                  ? row.suppleant +
                                    (row.modeSuppleant ? " (" + row.modeSuppleant + ")" : "")
                                  : "—"
                                : "—"}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </section>
          </>
        ) : null}
      </div>
    </main>
  );
}
