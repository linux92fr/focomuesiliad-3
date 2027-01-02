import { createContext } from "react";
import type { User } from "@supabase/supabase-js";
import type { AdminRole } from "@/lib/security/roles";

export interface AdminUser {
  username: string;
  role: AdminRole;
  roles: AdminRole[];
  supabaseUser: User;
}

export type LoginResult =
  | { ok: true; roles: AdminRole[] }
  | { ok: false; reason: "invalid_credentials" | "no_admin_role" };

export interface AdminAuthContextType {
  user: AdminUser | null;
  isAuthenticated: boolean;
  ready: boolean;
  login: (username: string, password: string) => Promise<LoginResult>;
  logout: () => Promise<void>;
}

export const AdminAuthContext = createContext<AdminAuthContextType | null>(null);
