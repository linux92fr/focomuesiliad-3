import { useState, useEffect } from "react";
import { isSupabaseConfigured, supabase } from "@/integrations/supabase/client";
import { useAuth } from "./useAuth";
import type { Database } from "@/integrations/supabase/types";
import {
  ADMIN_ROLES,
  EDITORIAL_ROLES,
  getDefaultAdminSubPath,
  hasAnyAllowedRole,
  normalizeUserRoles,
  resolveAdminRoles,
  type AdminRole,
} from "@/lib/security/roles";

type UserRole = Database["public"]["Enums"]["user_role"];

interface UserRoleState {
  roles: UserRole[];
  adminRoles: AdminRole[];
  isAdmin: boolean;
  isRedacteur: boolean;
  isContentEditor: boolean;
  hasAdminAccess: boolean;
  defaultAdminSubPath: string | null;
  hasRole: (role: UserRole) => boolean;
  hasAnyRole: (allowed: readonly UserRole[]) => boolean;
  loading: boolean;
}

export const useUserRole = (): UserRoleState => {
  const { user } = useAuth();
  const [roles, setRoles] = useState<UserRole[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let active = true;

    const fetchRoles = async () => {
      if (!user || !isSupabaseConfigured) {
        if (active) {
          setRoles([]);
          setLoading(false);
        }
        return;
      }

      try {
        const { data, error } = await supabase
          .from("user_roles")
          .select("role")
          .eq("user_id", user.id);

        if (error) throw error;

        if (active) {
          const userRoles = normalizeUserRoles(data?.map((r) => r.role));
          setRoles(userRoles);
        }
      } catch (error) {
        console.error("Error fetching user roles:", error);
        if (active) setRoles([]);
      } finally {
        if (active) setLoading(false);
      }
    };

    void fetchRoles();
    return () => {
      active = false;
    };
  }, [user]);

  const adminRoles = resolveAdminRoles(roles);
  const isAdmin = roles.includes("admin");
  const isRedacteur = roles.includes("redacteur");
  const isContentEditor = hasAnyAllowedRole(roles, EDITORIAL_ROLES);
  const hasAdminAccess = hasAnyAllowedRole(roles, ADMIN_ROLES);
  const defaultAdminSubPath = getDefaultAdminSubPath(adminRoles);

  return {
    roles,
    adminRoles,
    isAdmin,
    isRedacteur,
    isContentEditor,
    hasAdminAccess,
    defaultAdminSubPath,
    hasRole: (role: UserRole) => roles.includes(role),
    hasAnyRole: (allowed: readonly UserRole[]) => hasAnyAllowedRole(roles, allowed),
    loading,
  };
};
