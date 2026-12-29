import React, { createContext, useContext, useMemo, useState } from "react";

type AuthInfo = {
  token: string;
  username: string;
  tenantId: string;
  isAdmin: boolean;
};

type AuthContextValue = {
  token: string | null;
  username: string | null;
  tenantId: string | null;
  isAdmin: boolean;
  login: (info: AuthInfo) => void;
  logout: () => void;
};

const AuthContext = createContext<AuthContextValue | undefined>(undefined);

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [token, setToken] = useState<string | null>(() => localStorage.getItem("vw_token"));
  const [username, setUsername] = useState<string | null>(() => localStorage.getItem("vw_username"));
  const [tenantId, setTenantId] = useState<string | null>(() => localStorage.getItem("vw_tenant"));
  const [isAdmin, setIsAdmin] = useState<boolean>(() => localStorage.getItem("vw_is_admin") === "1");

  const value = useMemo(
    () => ({
      token,
      username,
      tenantId,
      isAdmin,
      login: (info: AuthInfo) => {
        localStorage.setItem("vw_token", info.token);
        localStorage.setItem("vw_username", info.username);
        localStorage.setItem("vw_tenant", info.tenantId);
        localStorage.setItem("vw_is_admin", info.isAdmin ? "1" : "0");
        setToken(info.token);
        setUsername(info.username);
        setTenantId(info.tenantId);
        setIsAdmin(info.isAdmin);
      },
      logout: () => {
        localStorage.removeItem("vw_token");
        localStorage.removeItem("vw_username");
        localStorage.removeItem("vw_tenant");
        localStorage.removeItem("vw_is_admin");
        setToken(null);
        setUsername(null);
        setTenantId(null);
        setIsAdmin(false);
      },
    }),
    [token, username, tenantId, isAdmin]
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) {
    throw new Error("AuthContext missing");
  }
  return ctx;
}
