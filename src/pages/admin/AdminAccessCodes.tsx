import { useCallback, useEffect, useState } from "react";
import AdminLayout, { AdminAuthGuard } from "@/components/admin/AdminLayout";
import { Card, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Badge } from "@/components/ui/badge";
import { toast } from "sonner";
import { isSupabaseConfigured, supabase } from "@/integrations/supabase/client";
import { ConfirmDialog } from "@/components/ConfirmDialog";
import { Check, Copy, KeyRound, Loader2, Plus, ShieldOff } from "lucide-react";

type AccessCode = {
  id: string;
  code: string;
  full_name: string | null;
  created_at: string;
  last_used_at: string | null;
  revoked_at: string | null;
};

const CODE_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";

function generateCode(length = 8) {
  const values = crypto.getRandomValues(new Uint32Array(length));
  return Array.from(values, (value) => CODE_ALPHABET[value % CODE_ALPHABET.length]).join("");
}

const formatDate = (iso: string | null) =>
  iso
    ? new Date(iso).toLocaleDateString("fr-FR", { day: "2-digit", month: "short", year: "numeric" })
    : "—";

export default function AdminAccessCodes() {
  const [codes, setCodes] = useState<AccessCode[]>([]);
  const [loading, setLoading] = useState(isSupabaseConfigured);
  const [newName, setNewName] = useState("");
  const [creating, setCreating] = useState(false);
  const [copied, setCopied] = useState<string | null>(null);
  const [codeToRevoke, setCodeToRevoke] = useState<AccessCode | null>(null);

  const loadCodes = useCallback(async () => {
    if (!isSupabaseConfigured) {
      setLoading(false);
      return;
    }
    setLoading(true);
    const { data, error } = await supabase
      .from("document_access_codes")
      .select("id,code,full_name,created_at,last_used_at,revoked_at")
      .order("created_at", { ascending: false });
    if (error) toast.error("Impossible de charger les codes d'accès.");
    else setCodes((data ?? []) as AccessCode[]);
    setLoading(false);
  }, []);

  useEffect(() => {
    if (!isSupabaseConfigured) return;
    let cancelled = false;
    const loadInitial = async () => {
      const { data, error } = await supabase
        .from("document_access_codes")
        .select("id,code,full_name,created_at,last_used_at,revoked_at")
        .order("created_at", { ascending: false });
      if (cancelled) return;
      if (error) toast.error("Impossible de charger les codes d'accès.");
      else setCodes((data ?? []) as AccessCode[]);
      setLoading(false);
    };
    void loadInitial();
    return () => {
      cancelled = true;
    };
  }, []);

  const handleCreate = async () => {
    setCreating(true);
    let code = generateCode();
    for (let attempt = 0; attempt < 3; attempt += 1) {
      const { data: existing } = await supabase
        .from("document_access_codes")
        .select("id")
        .eq("code", code)
        .maybeSingle();
      if (!existing) break;
      code = generateCode();
    }
    const { error } = await supabase
      .from("document_access_codes")
      .insert({ code, full_name: newName.trim() || null });
    setCreating(false);
    if (error) return toast.error("Création impossible : " + error.message);
    toast.success(`Code créé : ${code}`);
    setNewName("");
    await loadCodes();
  };

  const confirmRevoke = async (row: AccessCode) => {
    const { error } = await supabase
      .from("document_access_codes")
      .update({ revoked_at: new Date().toISOString() })
      .eq("id", row.id);
    if (error) return toast.error("Révocation impossible.");
    toast.success("Code révoqué");
    await loadCodes();
  };

  const handleCopy = async (code: string) => {
    try {
      await navigator.clipboard.writeText(code);
      setCopied(code);
      window.setTimeout(() => setCopied(null), 1500);
    } catch {
      toast.error("Copie impossible");
    }
  };

  return (
    <AdminAuthGuard allowedRoles={["admin"]}>
      <AdminLayout title="Codes d'accès documents" breadcrumb={["Administration", "Codes d'accès"]}>
        <ConfirmDialog
          open={Boolean(codeToRevoke)}
          onOpenChange={(open) => { if (!open) setCodeToRevoke(null); }}
          title="Révoquer ce code d'accès ?"
          description={codeToRevoke ? `Révoquer le code ${codeToRevoke.code}${codeToRevoke.full_name ? ` (${codeToRevoke.full_name})` : ""} ? L'accès sera immédiatement coupé.` : ""}
          confirmLabel="Révoquer"
          onConfirm={() => { if (codeToRevoke) void confirmRevoke(codeToRevoke); }}
        />
        <div className="space-y-6">
          <Card className="border-slate-200 shadow-sm">
            <CardContent className="space-y-4 p-6">
              <div>
                <h2 className="flex items-center gap-2 font-bold text-slate-900">
                  <KeyRound className="h-4 w-4 text-teal-600" />
                  Nouveau code d'accès
                </h2>
                <p className="mt-1 text-xs text-slate-500">
                  Le code donne accès à l'Espace documents sans compte, avec un nom nominatif et
                  enregistrement automatique. Laissez le nom vide pour qu'il soit saisi (puis figé)
                  à la première utilisation.
                </p>
              </div>
              <div className="flex flex-col gap-3 sm:flex-row">
                <div className="flex-1 space-y-1.5">
                  <Label>Destinataire (optionnel)</Label>
                  <Input
                    value={newName}
                    onChange={(event) => setNewName(event.target.value)}
                    placeholder="Nom complet de la personne"
                  />
                </div>
                <div className="flex items-end">
                  <Button
                    onClick={() => void handleCreate()}
                    disabled={creating}
                    className="gap-2 bg-teal-600 text-white hover:bg-teal-700"
                  >
                    {creating ? (
                      <Loader2 className="h-4 w-4 animate-spin" />
                    ) : (
                      <Plus className="h-4 w-4" />
                    )}
                    Générer le code
                  </Button>
                </div>
              </div>
            </CardContent>
          </Card>

          <Card className="border-slate-200 shadow-sm">
            <CardContent className="p-0">
              {loading ? (
                <div className="flex items-center justify-center gap-3 py-16 text-slate-400">
                  <Loader2 className="h-5 w-5 animate-spin" />
                  Chargement…
                </div>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full">
                    <thead className="border-b border-slate-200 bg-slate-50">
                      <tr>
                        {["Code", "Destinataire", "Créé le", "Dernière utilisation", "Statut", "Actions"].map(
                          (header) => (
                            <th key={header} className="p-4 text-left text-sm font-semibold text-slate-600">
                              {header}
                            </th>
                          ),
                        )}
                      </tr>
                    </thead>
                    <tbody>
                      {codes.map((row) => (
                        <tr key={row.id} className="border-b border-slate-100 hover:bg-slate-50">
                          <td className="p-4">
                            <button
                              type="button"
                              onClick={() => void handleCopy(row.code)}
                              className="flex items-center gap-2 font-mono font-bold text-slate-900 hover:text-teal-600"
                              title="Copier le code"
                            >
                              {row.code}
                              {copied === row.code ? (
                                <Check className="h-3.5 w-3.5 text-teal-600" />
                              ) : (
                                <Copy className="h-3.5 w-3.5 text-slate-400" />
                              )}
                            </button>
                          </td>
                          <td className="p-4 text-sm text-slate-700">
                            {row.full_name || (
                              <span className="text-slate-400">
                                À nommer à la première utilisation
                              </span>
                            )}
                          </td>
                          <td className="p-4 text-sm text-slate-500">{formatDate(row.created_at)}</td>
                          <td className="p-4 text-sm text-slate-500">{formatDate(row.last_used_at)}</td>
                          <td className="p-4">
                            {row.revoked_at ? (
                              <Badge variant="secondary" className="bg-red-50 text-[10px] text-red-700">
                                Révoqué
                              </Badge>
                            ) : (
                              <Badge variant="secondary" className="bg-teal-50 text-[10px] text-teal-700">
                                Actif
                              </Badge>
                            )}
                          </td>
                          <td className="p-4">
                            {!row.revoked_at && (
                              <Button
                                variant="ghost"
                                size="sm"
                                onClick={() => setCodeToRevoke(row)}
                                className="gap-2 text-red-600 hover:text-red-700"
                              >
                                <ShieldOff className="h-4 w-4" />
                                Révoquer
                              </Button>
                            )}
                          </td>
                        </tr>
                      ))}
                      {codes.length === 0 && (
                        <tr>
                          <td colSpan={6} className="p-10 text-center text-slate-400">
                            Aucun code d'accès pour le moment
                          </td>
                        </tr>
                      )}
                    </tbody>
                  </table>
                </div>
              )}
            </CardContent>
          </Card>
        </div>
      </AdminLayout>
    </AdminAuthGuard>
  );
}
