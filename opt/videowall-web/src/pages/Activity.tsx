import React, { useEffect, useState } from "react";
import { apiRequest } from "../api";
import { useAuth } from "../auth";
import { Card } from "../components/ui";
import { useI18n } from "../i18n";

type LogEntry = {
  id: string;
  deviceId: string;
  message: string;
  createdAt: string;
};

export function ActivityPage() {
  const { token } = useAuth();
  const { t, locale } = useI18n();
  const [logs, setLogs] = useState<LogEntry[]>([]);

  useEffect(() => {
    apiRequest<LogEntry[]>("/logs", token).then(setLogs);
  }, [token]);

  return (
    <div>
      <h1 className="text-2xl font-semibold">{t("activity.title")}</h1>
      <Card className="mt-6 space-y-2">
        {logs.map((log) => (
          <div key={log.id} className="rounded-md border border-slate-800 bg-slate-950/40 p-3 text-sm">
            <div className="text-slate-300">{log.message}</div>
            <div className="text-xs text-slate-500">
              {new Date(log.createdAt).toLocaleString(locale)} • {log.deviceId}
            </div>
          </div>
        ))}
      </Card>
    </div>
  );
}

