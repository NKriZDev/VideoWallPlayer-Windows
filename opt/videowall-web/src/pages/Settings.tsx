import React, { useEffect, useState } from "react";
import { useEffect, useState } from "react";
import { apiRequest } from "../api";
import { useAuth } from "../auth";
import { Button, Card, Input, Select } from "../components/ui";
import { useI18n } from "../i18n";

type Settings = {
  defaultVideosRoot: string;
  fallbackFolder: string;
  audioEnabled: boolean;
  orientation: "Portrait" | "Landscape";
};

export function SettingsPage() {
  const { token } = useAuth();
  const { t } = useI18n();
  const [settings, setSettings] = useState<Settings | null>(null);

  useEffect(() => {
    apiRequest<Settings>("/me/settings", token).then(setSettings);
  }, [token]);

  const save = async () => {
    if (!settings) return;
    await apiRequest("/me/settings", token, {
      method: "PUT",
      body: JSON.stringify(settings),
    });
    window.dispatchEvent(new Event("videowall:settings-updated"));
  };

  if (!settings) {
    return <div className="text-slate-400">{t("common.loading")}</div>;
  }

  return (
    <div>
      <h1 className="text-2xl font-semibold">{t("settings.title")}</h1>
      <Card className="mt-6 space-y-4">
        <div>
          <div className="text-xs text-slate-400">{t("settings.defaultVideosRoot")}</div>
          <Input
            value={settings.defaultVideosRoot}
            onChange={(e) => setSettings({ ...settings, defaultVideosRoot: e.target.value })}
          />
        </div>
        <div>
          <div className="text-xs text-slate-400">{t("settings.fallbackFolder")}</div>
          <Input
            value={settings.fallbackFolder}
            onChange={(e) => setSettings({ ...settings, fallbackFolder: e.target.value })}
          />
        </div>
        <div className="flex items-center gap-3">
          <input
            type="checkbox"
            checked={settings.audioEnabled}
            onChange={(e) => setSettings({ ...settings, audioEnabled: e.target.checked })}
          />
          <span className="text-sm text-slate-300">{t("settings.audioEnabled")}</span>
        </div>
        <div>
          <div className="text-xs text-slate-400">{t("settings.orientation")}</div>
          <Select
            value={settings.orientation}
            onChange={(e) => setSettings({ ...settings, orientation: e.target.value as Settings["orientation"] })}
          >
            <option value="Portrait">{t("settings.portrait")}</option>
            <option value="Landscape">{t("settings.landscape")}</option>
          </Select>
        </div>
        <Button onClick={save}>{t("settings.save")}</Button>
      </Card>
    </div>
  );
}
