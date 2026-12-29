import React, { useState } from "react";
import { useNavigate } from "react-router-dom";
import { useAuth } from "../auth";
import { Button, Input } from "../components/ui";
import { apiRequest } from "../api";
import { useI18n } from "../i18n";

export function LoginPage() {
  const { login } = useAuth();
  const navigate = useNavigate();
  const { t } = useI18n();
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  const onSubmit = async (event: React.FormEvent) => {
    event.preventDefault();
    setLoading(true);
    setError(null);
    try {
      const response = await apiRequest<{ token: string; username: string; tenantId: string; isAdmin: boolean }>(
        "/auth/login",
        null,
        {
          method: "POST",
          body: JSON.stringify({ username, password }),
        }
      );
      login(response);
      navigate("/dashboard");
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="min-h-screen bg-slate-950 text-slate-100 flex items-center justify-center">
      <form onSubmit={onSubmit} className="w-full max-w-sm rounded-xl border border-slate-800 bg-slate-900/80 p-8">
        <h1 className="text-xl font-semibold">{t("login.title")}</h1>
        <p className="mt-2 text-sm text-slate-400">{t("login.subtitle")}</p>
        {error && <div className="mt-4 rounded bg-red-900/40 p-3 text-sm text-red-200">{error}</div>}
        <div className="mt-6 space-y-4">
          <Input placeholder={t("login.username")} value={username} onChange={(e) => setUsername(e.target.value)} />
          <Input
            type="password"
            placeholder={t("login.password")}
            value={password}
            onChange={(e) => setPassword(e.target.value)}
          />
          <Button className="w-full" disabled={loading}>
            {loading ? t("login.signingIn") : t("login.signIn")}
          </Button>
        </div>
      </form>
    </div>
  );
}
