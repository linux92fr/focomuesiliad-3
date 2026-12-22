import { useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import {
  Gift, RefreshCw, Search, Trophy, Users, Target, TrendingUp,
  CalendarCheck, Medal, Ban, Sparkles,
} from "lucide-react";
import AdminLayout, { AdminAuthGuard } from "@/components/admin/AdminLayout";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { isSupabaseConfigured, supabase } from "@/integrations/supabase/client";

type PlayerRow = { player_id: string; pseudo: string; banned: boolean; created_at: string };
type ProgressRow = { player_id: string; day: number; correct: boolean; played_at: string };

type AventQueryResult<T> = {
  data: T[] | null;
  error: { message: string } | null;
};

type AventSupabaseClient = {
  from(table: "avent_players"): {
    select(columns: "player_id, pseudo, banned, created_at"): PromiseLike<AventQueryResult<PlayerRow>>;
  };
  from(table: "avent_progress"): {
    select(columns: "player_id, day, correct, played_at"): PromiseLike<AventQueryResult<ProgressRow>>;
  };
};

// Les tables du calendrier de l'Avent ne sont pas encore présentes dans les types
// Supabase générés. Cette interface décrit uniquement les deux lectures utilisées ici.
const aventSupabase = supabase as unknown as AventSupabaseClient;

const SCORE_DAY = 10;
const SCORE_DAY_24 = 20;

// Pages du site où l'indice du jour est caché (même carte que la page Avent).
const DAY_HINTS: Record<number, string> = {
  1: "Vos droits", 2: "Documents utiles", 3: "Élections professionnelles", 4: "Vos droits",
  5: "Vos droits", 6: "Le syndicat", 7: "Le syndicat", 8: "Vos droits",
  9: "Agenda", 10: "Le syndicat", 11: "Documents utiles", 12: "Vos droits",
  13: "Élections professionnelles", 14: "Le syndicat", 15: "Vos droits", 16: "Vos droits",
  17: "Permanences", 18: "Élections professionnelles", 19: "Le syndicat", 20: "Bilan du mandat",
  21: "Vos droits", 22: "Le syndicat", 23: "Le syndicat", 24: "Adhésion",
};

function parisDateString(date: Date | string): string {
  const d = typeof date === "string" ? new Date(date) : date;
  return new Intl.DateTimeFormat("fr-CA", {
    timeZone: "Europe/Paris", year: "numeric", month: "2-digit", day: "2-digit",
  }).format(d);
}

// Jour actuellement déverrouillé selon l'heure de Paris (même logique que le serveur).
function currentAventDay(): number {
  const [y, m, d] = parisDateString(new Date()).split("-").map(Number);
  if (y < 2026 || (y === 2026 && m < 12)) return 0;
  if (y === 2026 && m === 12 && d <= 24) return d;
  return 25;
}

function formatLastSeen(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "Date inconnue";
  const diff = Date.now() - date.getTime();
  const minutes = Math.floor(diff / 60000);
  if (minutes < 1) return "À l'instant";
  if (minutes < 60) return `Il y a ${minutes} min`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `Il y a ${hours}h`;
  return date.toLocaleDateString("fr-FR", { day: "2-digit", month: "short" });
}

async function fetchAventData(): Promise<{ players: PlayerRow[]; progress: ProgressRow[] }> {
  const [playersRes, progressRes] = await Promise.all([
    aventSupabase.from("avent_players").select("player_id, pseudo, banned, created_at"),
    aventSupabase.from("avent_progress").select("player_id, day, correct, played_at"),
  ]);
  if (playersRes.error) throw new Error(playersRes.error.message || "Erreur de lecture des joueurs");
  if (progressRes.error) throw new Error(progressRes.error.message || "Erreur de lecture de la progression");
  return { players: playersRes.data ?? [], progress: progressRes.data ?? [] };
}

export default function AdminAvent() {
  const [search, setSearch] = useState("");
  const today = useMemo(() => currentAventDay(), []);
  const todayKey = useMemo(() => parisDateString(new Date()), []);

  const { data, isLoading, error, refetch, isRefetching, dataUpdatedAt } = useQuery({
    queryKey: ["admin-avent"],
    enabled: isSupabaseConfigured,
    queryFn: fetchAventData,
    refetchInterval: 60_000,
  });

  const players = useMemo(() => data?.players ?? [], [data?.players]);
  const progress = useMemo(() => data?.progress ?? [], [data?.progress]);

  const stats = useMemo(() => {
    const bannedCount = players.filter((p) => p.banned).length;
    const activePlayerIds = new Set(progress.map((r) => r.player_id));
    const totalAnswers = progress.length;
    const correctAnswers = progress.filter((r) => r.correct).length;
    const activeToday = new Set(progress.filter((r) => parisDateString(r.played_at) === todayKey).map((r) => r.player_id)).size;

    const perDay = Array.from({ length: 24 }, (_, i) => {
      const day = i + 1;
      const rows = progress.filter((r) => r.day === day);
      const correct = rows.filter((r) => r.correct).length;
      return {
        day,
        players: rows.length,
        correct,
        rate: rows.length > 0 ? Math.round((correct / rows.length) * 100) : null,
      };
    });

    const byPlayer = new Map<string, { days: number; correct: number; lastPlayed: string }>();
    for (const r of progress) {
      const entry = byPlayer.get(r.player_id) ?? { days: 0, correct: 0, lastPlayed: r.played_at };
      entry.days += 1;
      if (r.correct) entry.correct += 1;
      if (new Date(r.played_at).getTime() > new Date(entry.lastPlayed).getTime()) entry.lastPlayed = r.played_at;
      byPlayer.set(r.player_id, entry);
    }

    const leaderboard = players
      .map((p) => {
        const entry = byPlayer.get(p.player_id);
        const score = entry
          ? progress
              .filter((r) => r.player_id === p.player_id && r.correct)
              .reduce((sum, r) => sum + (r.day === 24 ? SCORE_DAY_24 : SCORE_DAY), 0)
          : 0;
        return {
          playerId: p.player_id,
          pseudo: p.pseudo,
          banned: p.banned,
          created: p.created_at,
          score,
          days: entry?.days ?? 0,
          correct: entry?.correct ?? 0,
          rate: entry && entry.days > 0 ? Math.round((entry.correct / entry.days) * 100) : null,
          lastPlayed: entry?.lastPlayed ?? null,
        };
      })
      .sort((a, b) => b.score - a.score || b.days - a.days || a.pseudo.localeCompare(b.pseudo, "fr"));

    return {
      bannedCount,
      activePlayers: activePlayerIds.size,
      totalAnswers,
      correctAnswers,
      globalRate: totalAnswers > 0 ? Math.round((correctAnswers / totalAnswers) * 100) : null,
      activeToday,
      perDay,
      leaderboard,
    };
  }, [players, progress, todayKey]);

  const filteredLeaderboard = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return stats.leaderboard;
    return stats.leaderboard.filter((row) => row.pseudo.toLowerCase().includes(q));
  }, [stats.leaderboard, search]);

  const maxDayPlayers = Math.max(1, ...stats.perDay.map((d) => d.players));

  const statCards = [
    {
      title: "Joueurs inscrits",
      value: players.length,
      detail: stats.bannedCount > 0 ? `${stats.bannedCount} pseudo(s) banni(s)` : "Pseudos enregistrés",
      icon: Users, color: "text-teal-600 bg-teal-50",
    },
    {
      title: "Joueurs ayant joué",
      value: stats.activePlayers,
      detail: `${Math.round((stats.activePlayers / Math.max(players.length, 1)) * 100)} % des inscrits`,
      icon: TrendingUp, color: "text-indigo-600 bg-indigo-50",
    },
    {
      title: "Actifs aujourd'hui",
      value: stats.activeToday,
      detail: today >= 1 && today <= 24 ? `Jour ${today} du calendrier` : "Jeu non démarré ou terminé",
      icon: CalendarCheck, color: "text-red-600 bg-red-50",
    },
    {
      title: "Taux de réussite",
      value: stats.globalRate === null ? "–" : `${stats.globalRate} %`,
      detail: `${stats.correctAnswers} bonne(s) réponse(s) sur ${stats.totalAnswers}`,
      icon: Target, color: "text-amber-600 bg-amber-50",
    },
  ];

  return (
    <AdminAuthGuard allowedRoles={["admin", "secretaire"]}>
      <AdminLayout title="Calendrier de l'Avent" breadcrumb={["Administration", "Calendrier de l'Avent"]}>
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between mb-5">
          <div>
            <p className="text-xs text-slate-400">
              Dernière mise à jour :{" "}
              {dataUpdatedAt ? new Date(dataUpdatedAt).toLocaleTimeString("fr-FR", { hour: "2-digit", minute: "2-digit" }) : "–"}
              {" "}(actualisation automatique chaque minute)
            </p>
            <p className="text-sm text-slate-500 mt-1">
              Statistiques du jeu : inscriptions, participation, réussite par question et classement complet.
            </p>
          </div>
          <Button variant="outline" size="sm" className="gap-2 h-8 text-xs border-slate-200" onClick={() => refetch()} disabled={isRefetching}>
            <RefreshCw className={`w-3.5 h-3.5 ${isRefetching ? "animate-spin" : ""}`} />
            {isRefetching ? "Chargement…" : "Actualiser"}
          </Button>
        </div>

        {error ? (
          <Card className="border-red-200 bg-red-50/50 mb-6">
            <CardContent className="p-5 text-sm text-red-700">
              Impossible de charger les statistiques : {(error as Error).message}. Vérifiez que votre compte dispose du rôle administrateur.
            </CardContent>
          </Card>
        ) : isLoading ? (
          <Card className="border-slate-200 shadow-sm mb-6">
            <CardContent className="p-10 flex flex-col items-center justify-center gap-3 text-slate-400">
              <RefreshCw className="w-7 h-7 animate-spin" />
              <p className="text-sm">Chargement des statistiques…</p>
            </CardContent>
          </Card>
        ) : (
          <>
            {progress.length === 0 && (
              <Card className="border-slate-200 shadow-sm mb-6">
                <CardContent className="p-6 flex items-center gap-4">
                  <div className="w-11 h-11 rounded-xl bg-red-50 text-red-600 flex items-center justify-center shrink-0">
                    <Gift className="w-5 h-5" />
                  </div>
                  <div>
                    <p className="text-sm font-bold text-slate-900">Le jeu n'a pas encore commencé</p>
                    <p className="text-xs text-slate-500 mt-0.5">
                      Aucune réponse enregistrée pour l'instant. Les statistiques se rempliront à partir du 1er décembre.
                    </p>
                  </div>
                </CardContent>
              </Card>
            )}

            <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4 mb-6">
              {statCards.map((stat) => (
                <Card key={stat.title} className="border-slate-200 shadow-sm h-full">
                  <CardContent className="p-5">
                    <div className="flex items-center justify-between mb-4">
                      <div className={`w-10 h-10 rounded-xl ${stat.color} flex items-center justify-center`}>
                        <stat.icon className="w-5 h-5" />
                      </div>
                      <span className="text-[10px] font-semibold uppercase tracking-wide text-slate-400">Live</span>
                    </div>
                    <p className="text-2xl font-bold text-slate-900 tabular-nums">{typeof stat.value === "number" ? stat.value.toLocaleString("fr-FR") : stat.value}</p>
                    <p className="text-xs text-slate-500 mt-0.5">{stat.title}</p>
                    <p className="text-[11px] text-slate-400 mt-2 line-clamp-1">{stat.detail}</p>
                  </CardContent>
                </Card>
              ))}
            </div>

            <div className="grid grid-cols-1 gap-4 mb-6">
              <Card className="border-slate-200 shadow-sm">
                <CardHeader className="pb-3">
                  <CardTitle className="text-base font-semibold text-slate-900 flex items-center gap-2">
                    <TrendingUp className="w-4 h-4 text-teal-600" />
                    Participation par jour
                  </CardTitle>
                </CardHeader>
                <CardContent>
                  <div className="flex items-end gap-1 sm:gap-1.5 h-40" role="img" aria-label="Nombre de joueurs ayant répondu, jour par jour">
                    {stats.perDay.map((d) => {
                      const unlocked = today >= 25 || (today >= 1 && d.day <= today);
                      const height = d.players > 0 ? Math.max(6, Math.round((d.players / maxDayPlayers) * 100)) : 2;
                      return (
                        <div key={d.day} className="flex-1 flex flex-col items-center justify-end gap-1 min-w-0" title={`Jour ${d.day} : ${d.players} joueur(s)`}>
                          <span className="text-[9px] font-semibold text-slate-400 tabular-nums">{d.players > 0 ? d.players : ""}</span>
                          <div
                            className={`w-full rounded-t-md transition-all ${d.players > 0
                              ? d.rate !== null && d.rate < 40
                                ? "bg-gradient-to-t from-red-500 to-red-400"
                                : "bg-gradient-to-t from-teal-600 to-teal-400"
                              : unlocked ? "bg-slate-200" : "bg-slate-100"}`}
                            style={{ height: `${height}%` }}
                          />
                          <span className={`text-[9px] font-semibold tabular-nums ${unlocked ? "text-slate-500" : "text-slate-300"}`}>{d.day}</span>
                        </div>
                      );
                    })}
                  </div>
                  <div className="mt-4 flex flex-wrap items-center gap-4 text-[11px] text-slate-500">
                    <span className="flex items-center gap-1.5"><span className="h-2.5 w-2.5 rounded-sm bg-teal-500" /> Participation saine</span>
                    <span className="flex items-center gap-1.5"><span className="h-2.5 w-2.5 rounded-sm bg-red-500" /> Taux de réussite inférieur à 40 % (question difficile)</span>
                    <span className="flex items-center gap-1.5"><span className="h-2.5 w-2.5 rounded-sm bg-slate-200" /> Jour sans réponse</span>
                  </div>
                </CardContent>
              </Card>
            </div>

            <div className="grid grid-cols-1 xl:grid-cols-2 gap-4 mb-6">
              <Card className="border-slate-200 shadow-sm">
                <CardHeader className="pb-3">
                  <CardTitle className="text-base font-semibold text-slate-900 flex items-center gap-2">
                    <Target className="w-4 h-4 text-red-600" />
                    Réussite par question
                  </CardTitle>
                </CardHeader>
                <CardContent className="max-h-[430px] overflow-y-auto px-5 pb-5 space-y-1.5">
                  {stats.perDay.map((d) => {
                    const unlocked = today >= 25 || (today >= 1 && d.day <= today);
                    return (
                      <div key={d.day} className={`flex items-center gap-3 rounded-lg px-2 py-1.5 ${d.players > 0 ? "bg-slate-50/70" : ""}`}>
                        <span className={`w-6 text-xs font-bold tabular-nums ${unlocked ? "text-slate-700" : "text-slate-300"}`}>{d.day}</span>
                        <div className="min-w-0 flex-1">
                          <div className="flex items-center justify-between gap-2">
                            <span className="text-[11px] text-slate-500 truncate">
                              {d.players > 0 ? `${d.players} joueur(s) · ${d.correct} bonne(s) réponse(s)` : unlocked ? "Pas encore de réponse" : "Déverrouillage le 1er décembre"}
                            </span>
                            <span className={`text-[11px] font-bold tabular-nums ${d.rate === null ? "text-slate-300" : d.rate >= 70 ? "text-emerald-600" : d.rate >= 40 ? "text-amber-600" : "text-red-600"}`}>
                              {d.rate === null ? "–" : `${d.rate} %`}
                            </span>
                          </div>
                          <div className="mt-1 h-1.5 w-full rounded-full bg-slate-100 overflow-hidden">
                            {d.rate !== null && (
                              <div
                                className={`h-full rounded-full ${d.rate >= 70 ? "bg-emerald-500" : d.rate >= 40 ? "bg-amber-500" : "bg-red-500"}`}
                                style={{ width: `${d.rate}%` }}
                              />
                            )}
                          </div>
                        </div>
                        <span className="hidden sm:inline text-[10px] text-slate-400 w-32 truncate text-right" title={`Indice caché sur la page ${DAY_HINTS[d.day]}`}>
                          <Sparkles className="inline w-3 h-3 -mt-0.5 mr-0.5" />{DAY_HINTS[d.day]}
                        </span>
                      </div>
                    );
                  })}
                </CardContent>
              </Card>

              <Card className="border-slate-200 shadow-sm">
                <CardHeader className="pb-3">
                  <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2">
                    <CardTitle className="text-base font-semibold text-slate-900 flex items-center gap-2">
                      <Trophy className="w-4 h-4 text-amber-500" />
                      Classement complet
                    </CardTitle>
                    <div className="relative">
                      <Search className="absolute left-2.5 top-1/2 -translate-y-1/2 w-3.5 h-3.5 text-slate-400" />
                      <Input
                        value={search}
                        onChange={(e) => setSearch(e.target.value)}
                        placeholder="Rechercher un pseudo…"
                        className="pl-8 h-8 text-xs w-full sm:w-56 border-slate-200"
                      />
                    </div>
                  </div>
                </CardHeader>
                <CardContent className="p-0">
                  <div className="overflow-x-auto">
                    <table className="w-full text-sm">
                      <thead>
                        <tr className="border-y border-slate-100 bg-slate-50/60 text-left text-[10px] font-bold uppercase tracking-wide text-slate-400">
                          <th className="px-4 py-2.5">#</th>
                          <th className="px-4 py-2.5">Pseudo</th>
                          <th className="px-4 py-2.5 text-right">Score</th>
                          <th className="px-4 py-2.5 text-right">Jours</th>
                          <th className="px-4 py-2.5 text-right">Réussite</th>
                          <th className="px-4 py-2.5 text-right">Dernière activité</th>
                        </tr>
                      </thead>
                      <tbody>
                        {filteredLeaderboard.length === 0 ? (
                          <tr>
                            <td colSpan={6} className="px-4 py-10 text-center text-sm text-slate-400">
                              {search.trim() ? "Aucun pseudo ne correspond à cette recherche." : "Aucun joueur inscrit pour le moment."}
                            </td>
                          </tr>
                        ) : (
                          filteredLeaderboard.map((row, index) => (
                            <tr key={row.playerId} className={`border-b border-slate-50 last:border-0 ${row.banned ? "opacity-50" : ""}`}>
                              <td className="px-4 py-2.5">
                                {index < 3 ? (
                                  <span className="inline-flex items-center gap-1 font-bold text-slate-700">
                                    <Medal className={`w-3.5 h-3.5 ${index === 0 ? "text-amber-500" : index === 1 ? "text-slate-400" : "text-orange-700"}`} />
                                    {index + 1}
                                  </span>
                                ) : (
                                  <span className="text-slate-400 tabular-nums">{index + 1}</span>
                                )}
                              </td>
                              <td className="px-4 py-2.5 font-semibold text-slate-900 max-w-40 truncate">
                                <span className="inline-flex items-center gap-1.5">
                                  {row.pseudo}
                                  {row.banned && (
                                    <Badge variant="outline" className="gap-1 text-[9px] px-1.5 py-0 border-red-200 text-red-600 bg-red-50">
                                      <Ban className="w-2.5 h-2.5" /> Banni
                                    </Badge>
                                  )}
                                </span>
                              </td>
                              <td className="px-4 py-2.5 text-right font-bold tabular-nums text-slate-900">{row.score}</td>
                              <td className="px-4 py-2.5 text-right tabular-nums text-slate-600">{row.days}</td>
                              <td className="px-4 py-2.5 text-right tabular-nums text-slate-600">{row.rate === null ? "–" : `${row.rate} %`}</td>
                              <td className="px-4 py-2.5 text-right text-xs text-slate-400">{row.lastPlayed ? formatLastSeen(row.lastPlayed) : "Jamais joué"}</td>
                            </tr>
                          ))
                        )}
                      </tbody>
                    </table>
                  </div>
                  <div className="px-4 py-3 border-t border-slate-100 bg-slate-50/60 text-[11px] text-slate-400">
                    Barème identique au classement public : 10 points par bonne réponse, 20 points pour le jour 24. Les pseudos bannis restent visibles ici mais sont exclus du classement public.
                  </div>
                </CardContent>
              </Card>
            </div>
          </>
        )}
      </AdminLayout>
    </AdminAuthGuard>
  );
}
