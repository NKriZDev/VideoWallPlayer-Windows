import React, { useEffect, useState } from "react";
import { apiRequest } from "../api";
import { useAuth } from "../auth";
import { Card } from "../components/ui";
import { useI18n } from "../i18n";

type Summary = {
  devices: number;
  devicesOnline: number;
  videos: number;
  usedBytes: number;
  quotaBytes: number;
  deviceLimit: number | null;
};

export function DashboardPage() {
  const { token } = useAuth();
  const { t } = useI18n();
  const [summary, setSummary] = useState<Summary | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    apiRequest<Summary>("/me/summary", token)
      .then(setSummary)
      .catch((err) => setError(err.message));
  }, [token]);

  if (error) {
    return <div className="text-red-200">{error}</div>;
  }

  if (!summary) {
    return <div className="text-slate-400">{t("common.loading")}</div>;
  }

  const deviceLimit =
    typeof summary.deviceLimit === "number" && Number.isFinite(summary.deviceLimit) && summary.deviceLimit > 0
      ? summary.deviceLimit
      : null;

  const usagePercent = Math.min(100, (summary.usedBytes / summary.quotaBytes) * 100);

  return (
    <div>
      <h1 className="text-2xl font-semibold">{t("dashboard.title")}</h1>
      <div className="mt-6 grid grid-cols-1 gap-6 md:grid-cols-3">
        <Card>
          <div className="text-sm text-slate-400">{t("dashboard.devicesOnline")}</div>
          <div className="mt-2 text-2xl font-semibold">{summary.devicesOnline}</div>
          <div className="text-xs text-slate-500">
            {t("dashboard.totalDevices")}:{" "}
            {deviceLimit !== null ? `${summary.devices} / ${deviceLimit}` : summary.devices}
          </div>
        </Card>
        <Card>
          <div className="text-sm text-slate-400">{t("dashboard.videosStored")}</div>
          <div className="mt-2 text-2xl font-semibold">{summary.videos}</div>
        </Card>
        <Card>
          <div className="text-sm text-slate-400">{t("dashboard.storageUsage")}</div>
          <div className="mt-2 text-2xl font-semibold">
            {(summary.usedBytes / (1024 * 1024)).toFixed(1)} MB
          </div>
          <div className="mt-3 h-2 w-full rounded-full bg-slate-800">
            <div className="h-2 rounded-full bg-accent" style={{ width: `${usagePercent}%` }} />
          </div>
          <div className="mt-2 text-xs text-slate-500">
            {(summary.quotaBytes / (1024 * 1024)).toFixed(0)} MB {t("dashboard.quota")}
          </div>
        </Card>
      </div>
    </div>
  );
}
