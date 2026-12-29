import React, { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { apiRequest } from "../api";
import { useAuth } from "../auth";
import { Button, Card, Input } from "../components/ui";
import { useI18n } from "../i18n";
import type { Device } from "../types";

export function DevicesPage() {
  const { token } = useAuth();
  const { t, locale } = useI18n();
  const [devices, setDevices] = useState<Device[]>([]);
  const [name, setName] = useState("");
  const [createdSecret, setCreatedSecret] = useState<{ id: string; secret: string } | null>(null);
  const [deviceLimit, setDeviceLimit] = useState<number | null>(null);
  const [createError, setCreateError] = useState<string | null>(null);

  type Summary = { deviceLimit: number | null };

  const load = () => {
    apiRequest<Device[]>("/devices", token)
      .then(setDevices)
      .catch(() => setDevices([]));
    apiRequest<Summary>("/me/summary", token)
      .then((summary) => {
        const limit =
          typeof summary.deviceLimit === "number" && Number.isFinite(summary.deviceLimit) && summary.deviceLimit > 0
            ? summary.deviceLimit
            : null;
        setDeviceLimit(limit);
      })
      .catch(() => setDeviceLimit(null));
  };

  useEffect(() => {
    load();
  }, [token]);

  const onCreate = async () => {
    if (!name.trim()) {
      return;
    }
    setCreateError(null);
    if (deviceLimit !== null && devices.length >= deviceLimit) {
      setCreateError(t("devices.limitReached"));
      return;
    }
    try {
      const response = await apiRequest<{ deviceId: string; deviceSecret: string }>("/devices", token, {
        method: "POST",
        body: JSON.stringify({ name }),
      });
      setCreatedSecret({ id: response.deviceId, secret: response.deviceSecret });
      setName("");
      load();
    } catch (err) {
      setCreateError(err instanceof Error ? err.message : "Request failed");
    }
  };

  return (
    <div>
      <h1 className="text-2xl font-semibold">{t("devices.title")}</h1>
      <Card className="mt-6">
        <div className="flex flex-col gap-4 md:flex-row md:items-center">
          <Input placeholder={t("devices.newDeviceName")} value={name} onChange={(e) => setName(e.target.value)} />
          <Button onClick={onCreate} disabled={deviceLimit !== null && devices.length >= deviceLimit}>
            {t("devices.addDevice")}
          </Button>
        </div>
        {deviceLimit !== null ? (
          <div className="mt-2 text-xs text-slate-500">
            {t("devices.deviceLimit")}: {devices.length} / {deviceLimit}
          </div>
        ) : null}
        {createError ? <div className="mt-2 text-sm text-red-200">{createError}</div> : null}
        {createdSecret && (
          <div className="mt-4 rounded-md border border-slate-700 bg-slate-950/50 p-3 text-sm">
            <div className="text-slate-400">{t("devices.createdOnce")}</div>
            <div className="mt-1">
              {t("devices.id")}: {createdSecret.id}
            </div>
            <div>
              {t("devices.secret")}: {createdSecret.secret}
            </div>
          </div>
        )}
      </Card>

      <div className="mt-6 grid gap-4">
        {devices.map((device) => (
          <Card key={device.id} className="flex items-center justify-between">
            <div>
              <div className="text-lg font-semibold">{device.name}</div>
              <div className="text-xs text-slate-400">{device.id}</div>
              <div className="text-xs text-slate-500">
                {device.online ? t("devices.online") : t("devices.offline")} • {t("devices.lastSeen")}:{" "}
                {device.lastSeen ? new Date(device.lastSeen).toLocaleString(locale) : t("devices.never")}
              </div>
            </div>
            <Link className="text-sm text-accent" to={`/devices/${device.id}`}>
              {t("common.manage")}
            </Link>
          </Card>
        ))}
      </div>
    </div>
  );
}
