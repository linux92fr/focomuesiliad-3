import { createContext } from "react";
import type { Session, User } from "@supabase/supabase-js";

export interface SupabaseAuthContextType {
  session: Session | null;
  user: User | null;
  userRoles: string[];
  loading: boolean;
  hasRole: (role: string) => boolean;
  hasAnyRole: (roles: string[]) => boolean;
  signOut: () => Promise<void>;
}

export const SupabaseAuthContext = createContext<SupabaseAuthContextType | null>(null);
