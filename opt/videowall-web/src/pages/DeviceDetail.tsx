import React, { useEffect, useMemo, useRef, useState } from "react";
import { useParams } from "react-router-dom";
import {
  DndContext,
  pointerWithin,
  useDraggable,
  useDroppable,
  type CollisionDetection,
  type DragEndEvent,
} from "@dnd-kit/core";
import { SortableContext, useSortable, verticalListSortingStrategy, arrayMove } from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";
import { apiRequest } from "../api";
import { useAuth } from "../auth";
import { Button, Card, Input, Select, SecondaryButton } from "../components/ui";
import type { DeviceConfig, DeviceConfigRule, VideoItem } from "../types";
import { useI18n } from "../i18n";

type DeviceDetail = {
  id: string;
  name: string;
  lastSeen?: string;
  lastSyncAt?: string;
  hostname?: string;
  appVersion?: string;
  diskFreeBytes?: number | null;
  currentActiveRule?: string | null;
  config?: DeviceConfig;
  configHash?: string;
};

type LogEntry = { id: string; message: string; createdAt: string };

type TenantSettings = {
  defaultVideosRoot: string;
  fallbackFolder: string;
  audioEnabled: boolean;
  orientation: "Portrait" | "Landscape";
};

function SortableVideoRow({
  id,
  name,
  onRemove,
}: {
  id: string;
  name: string;
  onRemove: () => void;
}) {
  const { t } = useI18n();
  const { attributes, listeners, setNodeRef, transform, transition } = useSortable({ id });
  const style = {
    transform: CSS.Transform.toString(transform),
    transition,
  };
  return (
    <div
      ref={setNodeRef}
      style={style}
      className="flex items-center justify-between gap-2 rounded-md border border-slate-800 bg-slate-950/40 px-3 py-2 text-sm"
    >
      <div className="flex items-center gap-2">
        <button className="cursor-grab text-slate-500" {...attributes} {...listeners}>
          ::
        </button>
        <div className="truncate" dir="auto" style={{ unicodeBidi: "plaintext" }}>
          {name}
        </div>
      </div>
      <SecondaryButton onClick={onRemove}>{t("common.remove")}</SecondaryButton>
    </div>
  );
}

function VaultVideoRow({
  video,
  onAdd,
}: {
  video: VideoItem;
  onAdd: () => void;
}) {
  const { attributes, listeners, setNodeRef, transform, isDragging } = useDraggable({ id: `vault:${video.id}` });
  const style = {
    transform: CSS.Transform.toString(transform),
    opacity: isDragging ? 0.5 : 1,
  };

  return (
    <div ref={setNodeRef} style={style} className="flex items-center justify-between gap-2 rounded-md border border-slate-800 p-2">
      <div className="flex min-w-0 items-center gap-2">
        <button className="cursor-grab text-slate-500" {...attributes} {...listeners}>
          ::
        </button>
        <div className="min-w-0">
          <div className="truncate text-sm" dir="auto" style={{ unicodeBidi: "plaintext" }}>
            {video.filename}
          </div>
          <div className="text-xs text-slate-500">
            {formatDuration(video.durationSec)} - {(video.sizeBytes / (1024 * 1024)).toFixed(1)} MB
          </div>
        </div>
      </div>
      <SecondaryButton onClick={onAdd}>Add</SecondaryButton>
    </div>
  );
}

function VaultVideoTile({ video, token }: { video: VideoItem; token: string | null }) {
  const { attributes, listeners, setNodeRef, transform, isDragging } = useDraggable({ id: `vault:${video.id}` });
  const style = {
    transform: CSS.Transform.toString(transform),
    opacity: isDragging ? 0.65 : 1,
  };

  return (
    <div ref={setNodeRef} style={style} className="w-56 shrink-0 rounded-md border border-slate-800 bg-slate-950/30 p-2">
      <div className="flex items-center justify-between gap-2">
        <div className="truncate text-xs text-slate-400">Drag</div>
        <button className="cursor-grab text-slate-500" {...attributes} {...listeners}>
          ::
        </button>
      </div>
      <div className="mt-2 aspect-video overflow-hidden rounded-md bg-slate-900">
        <AuthThumb src={video.thumbUrl} token={token} alt={video.filename} />
      </div>
      <div className="mt-2 truncate text-sm font-semibold" dir="auto" style={{ unicodeBidi: "plaintext" }}>
        {video.filename}
      </div>
      <div className="text-xs text-slate-500">
        {formatDuration(video.durationSec)} - {(video.sizeBytes / (1024 * 1024)).toFixed(1)} MB
      </div>
    </div>
  );
}

export function DeviceDetailPage() {
  const { token } = useAuth();
  const { t, locale } = useI18n();
  const params = useParams();
  const deviceId = params.id!;
  const [device, setDevice] = useState<DeviceDetail | null>(null);
  const [videos, setVideos] = useState<VideoItem[]>([]);
  const [assignedIds, setAssignedIds] = useState<string[]>([]);
  const [logs, setLogs] = useState<LogEntry[]>([]);
  const [preview, setPreview] = useState<string>("");
  const [selectedScheduleIndex, setSelectedScheduleIndex] = useState<number>(0);
  const [selectedEventIndex, setSelectedEventIndex] = useState<number>(0);
  const [editorSelectedKind, setEditorSelectedKind] = useState<"schedule" | "event">("schedule");
  const [showEventsTimeline, setShowEventsTimeline] = useState(false);
  const [vaultOpen, setVaultOpen] = useState(false);
  const vaultSnapshotRef = useRef<string[] | null>(null);
  const [fallbackOpen, setFallbackOpen] = useState(false);
  const fallbackSnapshotRef = useRef<string[] | null>(null);
  const [tenantSettings, setTenantSettings] = useState<TenantSettings | null>(null);

  const load = async () => {
    const [deviceRes, videosRes, assignedRes, logRes, settingsRes] = await Promise.all([
      apiRequest<DeviceDetail>(`/devices/${deviceId}`, token),
      apiRequest<VideoItem[]>("/videos", token),
      apiRequest<string[]>(`/devices/${deviceId}/videos`, token),
      apiRequest<LogEntry[]>(`/devices/${deviceId}/logs`, token),
      apiRequest<TenantSettings>("/me/settings", token),
    ]);
    setDevice(deviceRes);
    setVideos(videosRes);
    setAssignedIds(assignedRes);
    setLogs(logRes);
    setTenantSettings(settingsRes);
  };

  useEffect(() => {
    load();
  }, [token, deviceId]);

  useEffect(() => {
    const onSettingsUpdated = () => {
      apiRequest<TenantSettings>("/me/settings", token)
        .then(setTenantSettings)
        .catch(() => {});
    };
    window.addEventListener("videowall:settings-updated", onSettingsUpdated);
    return () => {
      window.removeEventListener("videowall:settings-updated", onSettingsUpdated);
    };
  }, [token]);

  const config = device?.config;
  const assignedVideos = useMemo(() => videos.filter((video) => assignedIds.includes(video.id)), [videos, assignedIds]);
  const videoById = useMemo(() => new Map(videos.map((video) => [video.id, video] as const)), [videos]);

  const onToggleAssignment = (videoId: string) => {
    setAssignedIds((prev) => (prev.includes(videoId) ? prev.filter((id) => id !== videoId) : [...prev, videoId]));
  };

  const saveAssignments = async () => {
    await apiRequest(`/devices/${deviceId}/videos`, token, {
      method: "PUT",
      body: JSON.stringify({ videoIds: assignedIds }),
    });
  };

  const openVault = () => {
    vaultSnapshotRef.current = assignedIds;
    setVaultOpen(true);
  };

  const cancelVault = () => {
    if (vaultSnapshotRef.current) {
      setAssignedIds(vaultSnapshotRef.current);
    }
    vaultSnapshotRef.current = null;
    setVaultOpen(false);
  };

  const saveVault = async () => {
    await saveAssignments();
    vaultSnapshotRef.current = null;
    setVaultOpen(false);
  };

  const openFallback = () => {
    fallbackSnapshotRef.current = [...fallbackVideoIds];
    setFallbackOpen(true);
  };

  const cancelFallback = () => {
    if (fallbackSnapshotRef.current) {
      setFallbackSelection(fallbackSnapshotRef.current);
    }
    fallbackSnapshotRef.current = null;
    setFallbackOpen(false);
  };

  const saveFallback = () => {
    fallbackSnapshotRef.current = null;
    setFallbackOpen(false);
  };

  const updateConfig = (next: DeviceConfig) => {
    setDevice((prev) => (prev ? { ...prev, config: next } : prev));
  };

  const saveConfig = async () => {
    if (!config) {
      return;
    }
    const validation = validateConfig(config);
    if (validation) {
      alert(validation);
      return;
    }
    await apiRequest(`/devices/${deviceId}/config`, token, {
      method: "PUT",
      body: JSON.stringify({ config }),
    });
  };

  const setRule = (type: "Schedules" | "Events", index: number, rule: DeviceConfigRule) => {
    if (!config) return;
    const next = [...config[type]];
    next[index] = rule;
    updateConfig({ ...config, [type]: next });
  };

  const removeRule = (type: "Schedules" | "Events", index: number) => {
    if (!config) return;
    const next = [...config[type]];
    next.splice(index, 1);
    updateConfig({ ...config, [type]: next });
  };

  const previewNow = async () => {
    const res = await apiRequest<{ activeType: string; rule: DeviceConfigRule | null }>(
      `/devices/${deviceId}/preview-active`,
      token
    );
    if (!res.rule) {
      setPreview("Fallback");
      return;
    }
    setPreview(`${res.activeType}: ${res.rule.Name}`);
  };

  const scheduleRules = useMemo(() => config?.Schedules ?? [], [config]);
  const eventRules = useMemo(() => config?.Events ?? [], [config]);
  const previewOrientation = config?.Orientation ?? tenantSettings?.orientation ?? "Landscape";
  const editorSelectedRule =
    editorSelectedKind === "event" ? eventRules[selectedEventIndex] ?? null : scheduleRules[selectedScheduleIndex] ?? null;
  const fallbackVideoIds = config?.FallbackVideoIds ?? [];

  useEffect(() => {
    if (!config) return;
    setShowEventsTimeline(config.EventsEnabled ?? true);
  }, [config?.EventsEnabled]);

  useEffect(() => {
    if (selectedScheduleIndex >= scheduleRules.length) {
      setSelectedScheduleIndex(Math.max(0, scheduleRules.length - 1));
    }
  }, [scheduleRules.length, selectedScheduleIndex]);

  useEffect(() => {
    if (!config) return;
    if (!config.FallbackVideoIds || config.FallbackVideoIds.length === 0) {
      return;
    }
    const filtered = config.FallbackVideoIds.filter((id) => assignedIds.includes(id));
    if (filtered.length !== config.FallbackVideoIds.length) {
      updateConfig({ ...config, FallbackVideoIds: filtered });
    }
  }, [assignedIds, config]);

  useEffect(() => {
    if (selectedEventIndex >= eventRules.length) {
      setSelectedEventIndex(Math.max(0, eventRules.length - 1));
    }
    if (!showEventsTimeline && editorSelectedKind === "event") {
      setEditorSelectedKind("schedule");
    }
    if (eventRules.length === 0 && editorSelectedKind === "event") {
      setEditorSelectedKind("schedule");
    }
  }, [eventRules.length, selectedEventIndex, editorSelectedKind, showEventsTimeline]);

  if (!device) {
    return <div className="text-slate-400">Loading...</div>;
  }

  const setEventsEnabled = (value: boolean) => {
    setShowEventsTimeline(value);
    if (config && config.EventsEnabled !== value) {
      updateConfig({ ...config, EventsEnabled: value });
    }
  };

  const setFallbackSelection = (next: string[]) => {
    if (!config) return;
    const filtered = next.filter((id) => assignedIds.includes(id));
    const unique = Array.from(new Set(filtered));
    updateConfig({ ...config, FallbackVideoIds: unique });
  };

  const toggleFallbackVideo = (videoId: string) => {
    const next = new Set(fallbackVideoIds);
    if (next.has(videoId)) {
      next.delete(videoId);
    } else {
      next.add(videoId);
    }
    setFallbackSelection(Array.from(next));
  };

  const createScheduleBlockAt = (startMin: number, videoId: string) => {
    if (!config) return;
    const video = videoById.get(videoId);
    const durationMin = video?.durationSec ? Math.max(1, Math.ceil(video.durationSec / 60)) : 10;

    const intervals = scheduleRules
      .map((rule, index) => {
        const start = parseTime(rule.StartTime);
        const end = parseTime(rule.EndTime);
        if (start === null || end === null) return null;
        if (start >= end) return null;
        return { index, start, end };
      })
      .filter((v): v is { index: number; start: number; end: number } => Boolean(v))
      .sort((a, b) => a.start - b.start);

    let start = Math.max(0, Math.min(1439, startMin));
    const covering = intervals.find((it) => start >= it.start && start < it.end);
    if (covering) {
      start = Math.min(1439, covering.end);
    }

    const next = intervals.find((it) => it.start >= start);
    const maxEnd = next ? Math.max(start + 1, next.start) : 1440;
    const desiredEnd = Math.min(1440, start + durationMin);
    const safeEnd = Math.max(start + 1, Math.min(maxEnd, desiredEnd));

    const nextRule: DeviceConfigRule = {
      Name: video ? stripExtension(video.filename) : "New Block",
      FolderPath: config.DefaultVideosRoot || "C:\\videos",
      StartTime: minutesToTime(start),
      EndTime: minutesToTime(safeEnd),
      Enabled: true,
      OrderMode: "RandomShuffle",
      VideoIds: [videoId],
    };

    const nextSchedules = [...config.Schedules, nextRule];
    updateConfig({ ...config, Schedules: nextSchedules });
    setSelectedScheduleIndex(nextSchedules.length - 1);
    setEditorSelectedKind("schedule");
  };

  const createEmptyScheduleBlockRange = (startMin: number, endMin: number) => {
    if (!config) return;
    const rawStart = Math.max(0, Math.min(1439, Math.min(startMin, endMin)));
    const rawEnd = Math.max(rawStart + 1, Math.min(1440, Math.max(startMin, endMin)));

    const intervals = scheduleRules
      .map((rule, index) => {
        const start = parseTime(rule.StartTime);
        const end = parseTime(rule.EndTime);
        if (start === null || end === null) return null;
        if (start >= end) return null;
        return { index, start, end };
      })
      .filter((v): v is { index: number; start: number; end: number } => Boolean(v))
      .sort((a, b) => a.start - b.start);

    let start = rawStart;
    let end = rawEnd;

    const covering = intervals.find((it) => start >= it.start && start < it.end);
    if (covering) {
      start = Math.min(1439, covering.end);
      end = Math.max(start + 1, end);
    }

    const next = intervals.find((it) => it.start >= start);
    if (next) {
      end = Math.min(end, next.start);
    }

    if (end <= start) {
      return;
    }

    const nextRule: DeviceConfigRule = {
      Name: "New Block",
      FolderPath: config.DefaultVideosRoot || "C:\\videos",
      StartTime: minutesToTime(start),
      EndTime: minutesToTime(end),
      Enabled: true,
      OrderMode: "RandomShuffle",
    };

    const nextSchedules = [...config.Schedules, nextRule];
    updateConfig({ ...config, Schedules: nextSchedules });
    setSelectedScheduleIndex(nextSchedules.length - 1);
    setEditorSelectedKind("schedule");
  };

  const createEventBlockAt = (startMin: number, videoId: string) => {
    if (!config) return;
    const video = videoById.get(videoId);
    const durationMin = video?.durationSec ? Math.max(1, Math.ceil(video.durationSec / 60)) : 10;

    const intervals = eventRules
      .map((rule, index) => {
        const start = parseTime(rule.StartTime);
        const end = parseTime(rule.EndTime);
        if (start === null || end === null) return null;
        if (start >= end) return null;
        return { index, start, end };
      })
      .filter((v): v is { index: number; start: number; end: number } => Boolean(v))
      .sort((a, b) => a.start - b.start);

    let start = Math.max(0, Math.min(1439, startMin));
    const covering = intervals.find((it) => start >= it.start && start < it.end);
    if (covering) {
      start = Math.min(1439, covering.end);
    }

    const next = intervals.find((it) => it.start >= start);
    const maxEnd = next ? Math.max(start + 1, next.start) : 1440;
    const desiredEnd = Math.min(1440, start + durationMin);
    const safeEnd = Math.max(start + 1, Math.min(maxEnd, desiredEnd));

    const nextRule: DeviceConfigRule = {
      Name: video ? stripExtension(video.filename) : "New Event",
      FolderPath: config.DefaultVideosRoot || "C:\\videos",
      StartTime: minutesToTime(start),
      EndTime: minutesToTime(safeEnd),
      Enabled: true,
      OrderMode: "RandomShuffle",
      VideoIds: [videoId],
    };

    const nextEvents = [...config.Events, nextRule];
    updateConfig({ ...config, Events: nextEvents });
    setSelectedEventIndex(nextEvents.length - 1);
    setEventsEnabled(true);
    setEditorSelectedKind("event");
  };

  const createEmptyEventBlockRange = (startMin: number, endMin: number) => {
    if (!config) return;
    const rawStart = Math.max(0, Math.min(1439, Math.min(startMin, endMin)));
    const rawEnd = Math.max(rawStart + 1, Math.min(1440, Math.max(startMin, endMin)));

    const intervals = eventRules
      .map((rule, index) => {
        const start = parseTime(rule.StartTime);
        const end = parseTime(rule.EndTime);
        if (start === null || end === null) return null;
        if (start >= end) return null;
        return { index, start, end };
      })
      .filter((v): v is { index: number; start: number; end: number } => Boolean(v))
      .sort((a, b) => a.start - b.start);

    let start = rawStart;
    let end = rawEnd;

    const covering = intervals.find((it) => start >= it.start && start < it.end);
    if (covering) {
      start = Math.min(1439, covering.end);
      end = Math.max(start + 1, end);
    }

    const next = intervals.find((it) => it.start >= start);
    if (next) {
      end = Math.min(end, next.start);
    }

    if (end <= start) {
      return;
    }

    const nextRule: DeviceConfigRule = {
      Name: "New Event",
      FolderPath: config.DefaultVideosRoot || "C:\\videos",
      StartTime: minutesToTime(start),
      EndTime: minutesToTime(end),
      Enabled: true,
      OrderMode: "RandomShuffle",
    };

    const nextEvents = [...config.Events, nextRule];
    updateConfig({ ...config, Events: nextEvents });
    setSelectedEventIndex(nextEvents.length - 1);
    setEventsEnabled(true);
    setEditorSelectedKind("event");
  };

  return (
      <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-semibold">{device.name}</h1>
        <div className="text-xs text-slate-400">
          {t("device.deviceId")}: {device.id}
        </div>
      </div>

      <Card>
        <div className="text-sm text-slate-400">{t("device.status")}</div>
        <div className="mt-2 grid gap-2 text-sm md:grid-cols-2">
          <div>
            {t("devices.lastSeen")}:{" "}
            {device.lastSeen ? new Date(device.lastSeen).toLocaleString(locale) : t("devices.never")}
          </div>
          <div>
            {t("device.lastSync")}:{" "}
            {device.lastSyncAt ? new Date(device.lastSyncAt).toLocaleString(locale) : t("devices.never")}
          </div>
          <div>
            {t("device.hostname")}: {device.hostname || t("device.na")}
          </div>
          <div>
            {t("device.appVersion")}: {device.appVersion || t("device.na")}
          </div>
          <div>
            {t("device.diskFree")}: {device.diskFreeBytes ? `${(device.diskFreeBytes / 1e9).toFixed(1)} GB` : t("device.na")}
          </div>
          <div>
            {t("device.activeRule")}: {device.currentActiveRule || t("device.na")}
          </div>
        </div>
      </Card>

      <Card>
        <div className="flex items-center justify-between">
          <div>
            <div className="text-lg font-semibold">{t("device.schedule")}</div>
            <div className="text-xs text-slate-400">{t("device.scheduleHelp")}</div>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {config && (
              <div className="flex items-center gap-2 rounded-md border border-slate-800 bg-slate-950/40 px-2 py-1">
                <div className="text-xs text-slate-400">{t("settings.orientation")}</div>
                <Select
                  value={config.Orientation}
                  onChange={(e) => updateConfig({ ...config, Orientation: e.target.value as DeviceConfig["Orientation"] })}
                >
                  <option value="Landscape">{t("settings.landscape")}</option>
                  <option value="Portrait">{t("settings.portrait")}</option>
                </Select>
              </div>
            )}
            <SecondaryButton onClick={openVault}>
              {t("device.videoVault")} ({assignedIds.length})
            </SecondaryButton>
            <SecondaryButton onClick={openFallback}>
              {t("device.fallbackVideos")} ({fallbackVideoIds.length})
            </SecondaryButton>
            {editorSelectedRule && (
              <SecondaryButton
                onClick={() => {
                  if (editorSelectedKind === "event") {
                    removeRule("Events", selectedEventIndex);
                  } else {
                    removeRule("Schedules", selectedScheduleIndex);
                  }
                }}
              >
                {t("device.deleteBlock")}
              </SecondaryButton>
            )}
            <SecondaryButton onClick={previewNow}>{t("device.previewActive")}</SecondaryButton>
            <Button onClick={saveConfig}>{t("device.saveSchedule")}</Button>
          </div>
        </div>
        {preview && (
          <div className="mt-2 text-xs text-slate-300">
            {t("device.activeLabel")}: {preview}
          </div>
        )}

        <TimelineScheduleEditor
          scheduleRules={scheduleRules}
          eventRules={eventRules}
          assignedVideos={assignedVideos}
          videoById={videoById}
          token={token}
          orientation={previewOrientation}
          selectedIndex={selectedScheduleIndex}
          onSelectIndex={setSelectedScheduleIndex}
          selectedEventIndex={selectedEventIndex}
          onSelectEventIndex={setSelectedEventIndex}
          selectedKind={editorSelectedKind}
          onSelectKind={setEditorSelectedKind}
          showEvents={showEventsTimeline}
          onShowEvents={setEventsEnabled}
          fallbackVideoIds={fallbackVideoIds}
          onToggleFallbackVideo={toggleFallbackVideo}
          onOpenVault={openVault}
          onUpdateRule={(index, nextRule) => setRule("Schedules", index, nextRule)}
          onRemoveRule={(index) => removeRule("Schedules", index)}
          onUpdateEventRule={(index, nextRule) => setRule("Events", index, nextRule)}
          onRemoveEventRule={(index) => removeRule("Events", index)}
          onCreateBlockAt={createScheduleBlockAt}
          onCreateEmptyBlockRange={createEmptyScheduleBlockRange}
          onCreateEventBlockAt={createEventBlockAt}
          onCreateEmptyEventBlockRange={createEmptyEventBlockRange}
        />
      </Card>

      <Card>
        <div className="text-lg font-semibold">{t("device.recentActivity")}</div>
        <div className="mt-3 space-y-2 text-sm">
          {logs.map((log) => (
            <div key={log.id} className="rounded-md border border-slate-800 bg-slate-950/50 p-3">
              <div className="text-slate-300">{log.message}</div>
              <div className="text-xs text-slate-500">{new Date(log.createdAt).toLocaleString(locale)}</div>
            </div>
          ))}
        </div>
      </Card>

      {vaultOpen && (
        <VideoVaultModal
          token={token}
          videos={videos}
          assignedIds={assignedIds}
          onToggleAssignment={onToggleAssignment}
          onSetAssignedIds={setAssignedIds}
          onCancel={cancelVault}
          onSave={saveVault}
        />
      )}
      {fallbackOpen && (
        <FallbackVideoModal
          token={token}
          videos={assignedVideos}
          selectedIds={fallbackVideoIds}
          onToggle={toggleFallbackVideo}
          onCancel={cancelFallback}
          onSave={saveFallback}
        />
      )}
    </div>
  );
}

type TimelineDragState = {
  timeline: "schedule" | "event";
  index: number;
  kind: "move" | "start" | "end";
  startClientX: number;
  startStartMin: number;
  startEndMin: number;
  containerLeft: number;
  containerWidth: number;
};

function TimelineScheduleEditor({
  scheduleRules,
  eventRules,
  assignedVideos,
  videoById,
  token,
  orientation,
  selectedIndex,
  onSelectIndex,
  selectedEventIndex,
  onSelectEventIndex,
  selectedKind,
  onSelectKind,
  showEvents,
  onShowEvents,
  fallbackVideoIds,
  onToggleFallbackVideo,
  onOpenVault,
  onUpdateRule,
  onRemoveRule,
  onUpdateEventRule,
  onRemoveEventRule,
  onCreateBlockAt,
  onCreateEmptyBlockRange,
  onCreateEventBlockAt,
  onCreateEmptyEventBlockRange,
}: {
  scheduleRules: DeviceConfigRule[];
  eventRules: DeviceConfigRule[];
  assignedVideos: VideoItem[];
  videoById: Map<string, VideoItem>;
  token: string | null;
  orientation: DeviceConfig["Orientation"];
  selectedIndex: number;
  onSelectIndex: (index: number) => void;
  selectedEventIndex: number;
  onSelectEventIndex: (index: number) => void;
  selectedKind: "schedule" | "event";
  onSelectKind: (value: "schedule" | "event") => void;
  showEvents: boolean;
  onShowEvents: (value: boolean) => void;
  fallbackVideoIds: string[];
  onToggleFallbackVideo: (videoId: string) => void;
  onOpenVault: () => void;
  onUpdateRule: (index: number, nextRule: DeviceConfigRule) => void;
  onRemoveRule: (index: number) => void;
  onUpdateEventRule: (index: number, nextRule: DeviceConfigRule) => void;
  onRemoveEventRule: (index: number) => void;
  onCreateBlockAt: (startMin: number, videoId: string) => void;
  onCreateEmptyBlockRange: (startMin: number, endMin: number) => void;
  onCreateEventBlockAt: (startMin: number, videoId: string) => void;
  onCreateEmptyEventBlockRange: (startMin: number, endMin: number) => void;
}) {
  const scheduleTimelineRef = useRef<HTMLDivElement | null>(null);
  const eventTimelineRef = useRef<HTMLDivElement | null>(null);
  const lastPointerRef = useRef<{ x: number; y: number } | null>(null);
  const selectionRef = useRef<{
    timeline: "schedule" | "event";
    pointerId: number;
    startRawMin: number;
    currentRawMin: number;
    startClientX: number;
    currentClientX: number;
  } | null>(null);
  const [dragState, setDragState] = useState<TimelineDragState | null>(null);
  const selectedRule =
    selectedKind === "event" ? eventRules[selectedEventIndex] ?? null : scheduleRules[selectedIndex] ?? null;
  const { t } = useI18n();

  const { setNodeRef: setScheduleTimelineDropNodeRef, isOver: isOverScheduleTimeline } = useDroppable({ id: "timeline:bg" });
  const { setNodeRef: setEventTimelineDropNodeRef, isOver: isOverEventTimeline } = useDroppable({ id: "eventTimeline:bg" });
  const { setNodeRef: setListNodeRef, isOver: isOverList } = useDroppable({ id: "rule-videos" });
  const [selection, setSelection] = useState<{ timeline: "schedule" | "event"; start: number; end: number } | null>(null);

  useEffect(() => {
    const onPointerMove = (event: PointerEvent) => {
      lastPointerRef.current = { x: event.clientX, y: event.clientY };
    };
    window.addEventListener("pointermove", onPointerMove, true);
    return () => {
      window.removeEventListener("pointermove", onPointerMove, true);
    };
  }, []);

  const setScheduleTimelineRef = (node: HTMLDivElement | null) => {
    scheduleTimelineRef.current = node;
    setScheduleTimelineDropNodeRef(node);
  };

  const setEventTimelineRef = (node: HTMLDivElement | null) => {
    eventTimelineRef.current = node;
    setEventTimelineDropNodeRef(node);
  };

  const getRawMinutesFromClientX = (timeline: "schedule" | "event", clientX: number): number | null => {
    const container = timeline === "event" ? eventTimelineRef.current : scheduleTimelineRef.current;
    if (!container) return null;
    const rect = container.getBoundingClientRect();
    if (rect.width <= 0) return null;
    const clampedX = Math.max(rect.left, Math.min(rect.right, clientX));
    const ratio = (clampedX - rect.left) / rect.width;
    return Math.max(0, Math.min(1440, ratio * 1440));
  };

  const snapMinutes = (rawMinutes: number, stepMinutes: number, mode: "round" | "floor" | "ceil") => {
    if (!Number.isFinite(rawMinutes)) return 0;
    if (stepMinutes <= 0) return Math.round(rawMinutes);
    const scaled = rawMinutes / stepMinutes;
    const snapped = mode === "floor" ? Math.floor(scaled) : mode === "ceil" ? Math.ceil(scaled) : Math.round(scaled);
    return snapped * stepMinutes;
  };

  const clampTimelineMinutes = (minutes: number) => Math.max(0, Math.min(1440, Math.round(minutes)));
  const clampStartMinute = (minutes: number) => Math.max(0, Math.min(1439, Math.round(minutes)));

  const applyMagnet = (rawMinutes: number, snapped: number) => {
    const threshold = 5;
    const halfHour = roundToStep(rawMinutes, 30);
    if (Math.abs(rawMinutes - halfHour) <= threshold) {
      return halfHour;
    }
    return snapped;
  };

  const snapTimeline = (rawMinutes: number, mode: "round" | "floor" | "ceil") => {
    const snapped = snapMinutes(rawMinutes, 5, mode);
    return applyMagnet(rawMinutes, snapped);
  };

  const beginSelection = (timeline: "schedule" | "event", event: React.PointerEvent) => {
    if (event.button !== 0) return;
    if (selectionRef.current) return;

    const target = event.target as HTMLElement | null;
    if (target && target.closest("[data-timeline-block]")) {
      return;
    }

    const pointerId = event.pointerId;
    const startRaw = getRawMinutesFromClientX(timeline, event.clientX);
    if (startRaw === null) return;

    selectionRef.current = {
      timeline,
      pointerId,
      startRawMin: startRaw,
      currentRawMin: startRaw,
      startClientX: event.clientX,
      currentClientX: event.clientX,
    };

    const startSnapped = clampStartMinute(snapTimeline(startRaw, "floor"));
    setSelection({ timeline, start: startSnapped, end: startSnapped });

    const update = (clientX: number) => {
      const currentRaw = getRawMinutesFromClientX(timeline, clientX);
      if (currentRaw === null) return;
      const active = selectionRef.current;
      if (!active || active.pointerId !== pointerId) return;
      active.currentRawMin = currentRaw;
      active.currentClientX = clientX;
      const aRaw = Math.min(active.startRawMin, currentRaw);
      const bRaw = Math.max(active.startRawMin, currentRaw);
      const a = clampTimelineMinutes(snapTimeline(aRaw, "floor"));
      const b = clampTimelineMinutes(snapTimeline(bRaw, "ceil"));
      setSelection({ timeline, start: Math.min(a, 1439), end: Math.max(a, b) });
    };

    const onMove = (e: PointerEvent) => {
      if (e.pointerId !== pointerId) return;
      update(e.clientX);
    };

    const onUpOrCancel = (e: PointerEvent) => {
      if (e.pointerId !== pointerId) return;
      window.removeEventListener("pointermove", onMove, true);
      window.removeEventListener("pointerup", onUpOrCancel, true);
      window.removeEventListener("pointercancel", onUpOrCancel, true);

      const active = selectionRef.current;
      selectionRef.current = null;
      setSelection(null);
      if (!active) return;

      const deltaPx = active.currentClientX - active.startClientX;
      const dragged = Math.abs(deltaPx) >= 4;

      let a = clampTimelineMinutes(snapTimeline(Math.min(active.startRawMin, active.currentRawMin), "floor"));
      let b = clampTimelineMinutes(snapTimeline(Math.max(active.startRawMin, active.currentRawMin), "ceil"));

      if (!dragged) {
        a = clampStartMinute(snapTimeline(active.startRawMin, "round"));
        b = Math.min(1440, a + 10);
      }

      if (b <= a) {
        b = Math.min(1440, a + 5);
      }

      if (b - a < 5 && a <= 1435) {
        b = Math.min(1440, a + 5);
      } else if (b - a < 1) {
        b = Math.min(1440, a + 1);
      }

      if (b > a) {
        if (active.timeline === "event") {
          onCreateEmptyEventBlockRange(Math.min(a, 1439), b);
        } else {
          onCreateEmptyBlockRange(Math.min(a, 1439), b);
        }
      }
    };

    window.addEventListener("pointermove", onMove, true);
    window.addEventListener("pointerup", onUpOrCancel, true);
    window.addEventListener("pointercancel", onUpOrCancel, true);
    event.preventDefault();
  };

  const collisionDetection: CollisionDetection = (args) => {
    const collisions = pointerWithin(args);
    const withoutBackground = collisions.filter(
      (collision) => String(collision.id) !== "timeline:bg" && String(collision.id) !== "eventTimeline:bg"
    );
    if (withoutBackground.length > 0) {
      return withoutBackground;
    }
    if (collisions.length > 0) {
      return collisions;
    }
    return [];
  };

  const getRulesForTimeline = (timeline: "schedule" | "event") => (timeline === "event" ? eventRules : scheduleRules);

  const selectTimelineRule = (timeline: "schedule" | "event", index: number) => {
    onSelectKind(timeline);
    if (timeline === "event") {
      onShowEvents(true);
      onSelectEventIndex(index);
    } else {
      onSelectIndex(index);
    }
  };

  const updateTimelineRule = (timeline: "schedule" | "event", index: number, nextRule: DeviceConfigRule) => {
    if (timeline === "event") {
      onUpdateEventRule(index, nextRule);
    } else {
      onUpdateRule(index, nextRule);
    }
  };

  const removeTimelineRule = (timeline: "schedule" | "event", index: number) => {
    if (timeline === "event") {
      onRemoveEventRule(index);
    } else {
      onRemoveRule(index);
    }
  };

  useEffect(() => {
    if (!dragState) return;

    const onMove = (event: PointerEvent) => {
      const minutesPerPixel = 1440 / Math.max(1, dragState.containerWidth);
      const deltaPx = event.clientX - dragState.startClientX;
      const rawDeltaMin = deltaPx * minutesPerPixel;
      const deltaMin = rawDeltaMin;

      const rules = getRulesForTimeline(dragState.timeline);
      const rule = rules[dragState.index];
      if (!rule) return;

      const intervals = rules
        .map((candidate, index) => {
          const start = parseTime(candidate.StartTime);
          const end = parseTime(candidate.EndTime);
          if (start === null || end === null) return null;
          if (start >= end) return null;
          return { index, start, end };
        })
        .filter((v): v is { index: number; start: number; end: number } => Boolean(v));

      const findOverlap = (start: number, end: number) => {
        for (const it of intervals) {
          if (it.index === dragState.index) continue;
          if (start < it.end && it.start < end) {
            return it;
          }
        }
        return null;
      };

      if (dragState.kind === "move") {
        const duration = dragState.startEndMin - dragState.startStartMin;
        if (duration <= 0) return;

        const rawStart = dragState.startStartMin + deltaMin;
        let nextStart = Math.round(applyMagnet(rawStart, roundToStep(rawStart, 5)));
        nextStart = Math.max(0, Math.min(1440 - duration, nextStart));

        for (let i = 0; i < 20; i++) {
          const conflict = findOverlap(nextStart, nextStart + duration);
          if (!conflict) break;
          if (nextStart < conflict.start) {
            nextStart = Math.max(0, Math.min(1440 - duration, conflict.start - duration));
          } else {
            nextStart = Math.max(0, Math.min(1440 - duration, conflict.end));
          }
        }

        const nextEnd = nextStart + duration;
        updateTimelineRule(dragState.timeline, dragState.index, {
          ...rule,
          StartTime: minutesToTime(nextStart),
          EndTime: minutesToTime(nextEnd),
        });
        return;
      }

      if (dragState.kind === "start") {
        const end = dragState.startEndMin;
        const rawStart = dragState.startStartMin + deltaMin;
        let nextStart = Math.round(applyMagnet(rawStart, roundToStep(rawStart, 5)));
        nextStart = Math.max(0, Math.min(end - 1, nextStart));

        for (let i = 0; i < 20; i++) {
          const conflict = findOverlap(nextStart, end);
          if (!conflict) break;
          nextStart = Math.max(nextStart, conflict.end);
          if (nextStart >= end) {
            nextStart = end - 1;
            break;
          }
        }

        updateTimelineRule(dragState.timeline, dragState.index, { ...rule, StartTime: minutesToTime(nextStart) });
        return;
      }

      const start = dragState.startStartMin;
      const rawEnd = dragState.startEndMin + deltaMin;
      let nextEnd = Math.round(applyMagnet(rawEnd, roundToStep(rawEnd, 5)));
      nextEnd = Math.max(start + 1, Math.min(1440, nextEnd));

      for (let i = 0; i < 20; i++) {
        const conflict = findOverlap(start, nextEnd);
        if (!conflict) break;
        nextEnd = Math.min(nextEnd, conflict.start);
        if (nextEnd <= start) {
          nextEnd = start + 1;
          break;
        }
      }

      updateTimelineRule(dragState.timeline, dragState.index, { ...rule, EndTime: minutesToTime(nextEnd) });
    };

    const onUp = () => {
      setDragState(null);
    };

    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onUp, { once: true });
    return () => {
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onUp);
    };
  }, [dragState, scheduleRules, eventRules, onUpdateRule, onUpdateEventRule]);

  const beginTimelineDrag = (
    timeline: "schedule" | "event",
    index: number,
    kind: TimelineDragState["kind"],
    event: React.PointerEvent
  ) => {
    if (event.button !== 0) return;
    const container = timeline === "event" ? eventTimelineRef.current : scheduleTimelineRef.current;
    if (!container) return;

    const rules = getRulesForTimeline(timeline);
    const startMin = parseTime(rules[index]?.StartTime ?? "");
    const endMin = parseTime(rules[index]?.EndTime ?? "");
    if (startMin === null || endMin === null) return;

    const rect = container.getBoundingClientRect();
    selectTimelineRule(timeline, index);
    setDragState({
      timeline,
      index,
      kind,
      startClientX: event.clientX,
      startStartMin: startMin,
      startEndMin: endMin,
      containerLeft: rect.left,
      containerWidth: rect.width,
    });
    event.preventDefault();
  };

  const selectedTimeline = selectedKind;
  const selectedRuleIndex = selectedKind === "event" ? selectedEventIndex : selectedIndex;

  const updateSelectedRuleStartTime = (value: string) => {
    if (!selectedRule) return;
    if (!/^\d{1,2}:\d{2}$/.test(value.trim())) {
      updateTimelineRule(selectedTimeline, selectedRuleIndex, { ...selectedRule, StartTime: value });
      return;
    }
    const desired = parseTime(value);
    const end = parseTime(selectedRule.EndTime);
    if (desired === null || end === null) {
      updateTimelineRule(selectedTimeline, selectedRuleIndex, { ...selectedRule, StartTime: value });
      return;
    }
    if (desired >= end) {
      updateTimelineRule(selectedTimeline, selectedRuleIndex, { ...selectedRule, StartTime: minutesToTime(Math.max(0, end - 1)) });
      return;
    }

    const rules = getRulesForTimeline(selectedTimeline);
    const intervals = rules
      .map((candidate, index) => {
        if (index === selectedRuleIndex) return null;
        const start = parseTime(candidate.StartTime);
        const finish = parseTime(candidate.EndTime);
        if (start === null || finish === null) return null;
        if (start >= finish) return null;
        return { start, end: finish };
      })
      .filter((v): v is { start: number; end: number } => Boolean(v));

    let nextStart = desired;
    for (let i = 0; i < 20; i++) {
      const conflict = intervals.find((it) => nextStart < it.end && it.start < end);
      if (!conflict) break;
      nextStart = Math.max(nextStart, conflict.end);
      if (nextStart >= end) {
        nextStart = Math.max(0, end - 1);
        break;
      }
    }

    updateTimelineRule(selectedTimeline, selectedRuleIndex, { ...selectedRule, StartTime: minutesToTime(nextStart) });
  };

  const updateSelectedRuleEndTime = (value: string) => {
    if (!selectedRule) return;
    const trimmed = value.trim();
    const normalized = trimmed === "00:00" ? "24:00" : trimmed;
    if (!/^\d{1,2}:\d{2}$/.test(normalized)) {
      updateTimelineRule(selectedTimeline, selectedRuleIndex, { ...selectedRule, EndTime: value });
      return;
    }
    const start = parseTime(selectedRule.StartTime);
    const desired = parseTime(normalized);
    if (start === null || desired === null) {
      updateTimelineRule(selectedTimeline, selectedRuleIndex, { ...selectedRule, EndTime: value });
      return;
    }
    if (desired <= start) {
      updateTimelineRule(selectedTimeline, selectedRuleIndex, { ...selectedRule, EndTime: minutesToTime(Math.min(1440, start + 1)) });
      return;
    }

    const rules = getRulesForTimeline(selectedTimeline);
    const intervals = rules
      .map((candidate, index) => {
        if (index === selectedRuleIndex) return null;
        const begin = parseTime(candidate.StartTime);
        const end = parseTime(candidate.EndTime);
        if (begin === null || end === null) return null;
        if (begin >= end) return null;
        return { start: begin, end };
      })
      .filter((v): v is { start: number; end: number } => Boolean(v));

    let nextEnd = desired;
    for (let i = 0; i < 20; i++) {
      const conflict = intervals.find((it) => start < it.end && it.start < nextEnd);
      if (!conflict) break;
      nextEnd = Math.min(nextEnd, conflict.start);
      if (nextEnd <= start) {
        nextEnd = Math.min(1440, start + 1);
        break;
      }
    }

    updateTimelineRule(selectedTimeline, selectedRuleIndex, { ...selectedRule, EndTime: minutesToTime(nextEnd) });
  };

  const addVideoToTimelineRule = (timeline: "schedule" | "event", ruleIndex: number, videoId: string, insertBeforeId?: string) => {
    const rules = getRulesForTimeline(timeline);
    const rule = rules[ruleIndex];
    if (!rule) return;
    const current = rule.VideoIds ?? [];
    if (current.includes(videoId)) {
      return;
    }
    const next = [...current];
    if (insertBeforeId) {
      const beforeIndex = current.indexOf(insertBeforeId);
      if (beforeIndex >= 0) {
        next.splice(beforeIndex, 0, videoId);
      } else {
        next.push(videoId);
      }
    } else {
      next.push(videoId);
    }
    updateTimelineRule(timeline, ruleIndex, { ...rule, VideoIds: next });
  };

  const removeVideoFromTimelineRule = (timeline: "schedule" | "event", ruleIndex: number, videoId: string) => {
    const rules = getRulesForTimeline(timeline);
    const rule = rules[ruleIndex];
    if (!rule) return;
    const current = rule.VideoIds ?? [];
    updateTimelineRule(timeline, ruleIndex, { ...rule, VideoIds: current.filter((id) => id !== videoId) });
  };

  const isPointerOverTimeline = (timeline: "schedule" | "event", pointer: { x: number; y: number }) => {
    const container = timeline === "event" ? eventTimelineRef.current : scheduleTimelineRef.current;
    if (!container) return false;
    const rect = container.getBoundingClientRect();
    return pointer.x >= rect.left && pointer.x <= rect.right && pointer.y >= rect.top && pointer.y <= rect.bottom;
  };

  const getDropStartMinutes = (timeline: "schedule" | "event", event: DragEndEvent): number | null => {
    const container = timeline === "event" ? eventTimelineRef.current : scheduleTimelineRef.current;
    if (!container) return null;

    const rect = container.getBoundingClientRect();
    if (rect.width <= 0) return null;

    const translated = event.active.rect.current.translated;
    const initial = event.active.rect.current.initial;
    const activeLeft = translated?.left ?? (initial ? initial.left + event.delta.x : null);
    const activeWidth = translated?.width ?? initial?.width ?? 0;

    const pointerX = lastPointerRef.current?.x;
    const centerX = activeLeft === null ? null : activeLeft + activeWidth / 2;
    const sourceX = pointerX ?? centerX;
    if (sourceX === null) return null;

    const clampedX = Math.max(rect.left, Math.min(rect.right, sourceX));
    const ratio = (clampedX - rect.left) / rect.width;
    const rawMinutes = Math.max(0, Math.min(1440, ratio * 1440));
    const snapped = applyMagnet(rawMinutes, roundToStep(rawMinutes, 5));
    return Math.max(0, Math.min(1439, Math.round(snapped)));
  };

  const onEditorDragEnd = (event: DragEndEvent) => {
    const activeId = String(event.active.id);
    const overId = event.over ? String(event.over.id) : null;

    if (activeId.startsWith("vault:")) {
      const videoId = activeId.slice("vault:".length);

      const pointer = lastPointerRef.current;
      if (overId && (overId.startsWith("timeline:") || overId.startsWith("eventTimeline:"))) {
        const actualOver =
          pointer && document.elementFromPoint(pointer.x, pointer.y)?.closest("[data-droppable-id]")?.getAttribute("data-droppable-id");
        if (!pointer || actualOver === overId) {
          const isEvent = overId.startsWith("eventTimeline:");
          const index = Number(overId.slice(isEvent ? "eventTimeline:".length : "timeline:".length));
          if (Number.isFinite(index)) {
            const timeline = isEvent ? "event" : "schedule";
            selectTimelineRule(timeline, index);
            addVideoToTimelineRule(timeline, index, videoId);
          }
          return;
        }
      }

      const shouldCreateOnEventTimeline =
        overId === "eventTimeline:bg" || (pointer ? isPointerOverTimeline("event", pointer) : false);
      if (shouldCreateOnEventTimeline) {
        const startMin = getDropStartMinutes("event", event);
        if (startMin !== null) {
          onCreateEventBlockAt(startMin, videoId);
          return;
        }
      }

      const shouldCreateOnScheduleTimeline =
        overId === "timeline:bg" || (pointer ? isPointerOverTimeline("schedule", pointer) : false);
      if (shouldCreateOnScheduleTimeline) {
        const startMin = getDropStartMinutes("schedule", event);
        if (startMin !== null) {
          onCreateBlockAt(startMin, videoId);
          return;
        }
      }

      if (overId === "rule-videos") {
        addVideoToTimelineRule(selectedTimeline, selectedRuleIndex, videoId);
        return;
      }

      const selectedIds = selectedRule?.VideoIds ?? [];
      if (overId && selectedIds.includes(overId)) {
        addVideoToTimelineRule(selectedTimeline, selectedRuleIndex, videoId, overId);
        return;
      }

      return;
    }

    if (!overId || !selectedRule) return;
    const ids = selectedRule.VideoIds ?? [];
    if (!ids.includes(activeId) || !ids.includes(overId) || activeId === overId) {
      return;
    }
    const oldIndex = ids.indexOf(activeId);
    const newIndex = ids.indexOf(overId);
    updateTimelineRule(selectedTimeline, selectedRuleIndex, { ...selectedRule, VideoIds: arrayMove(ids, oldIndex, newIndex) });
  };

  return (
    <div className="mt-6 space-y-4">
      <div className="flex flex-col gap-2 md:flex-row md:items-center md:justify-between">
        <div>
          <div className="text-sm font-semibold">{t("device.timelineEditor")}</div>
          <div className="text-xs text-slate-400">{t("device.timelineHelp")}</div>
        </div>
        <label className="flex items-center gap-2 text-xs text-slate-300">
          <input type="checkbox" checked={showEvents} onChange={(e) => onShowEvents(e.target.checked)} />
          {t("device.showEventsTimeline")}
        </label>
      </div>

      <DndContext collisionDetection={collisionDetection} onDragEnd={onEditorDragEnd}>
        <div className="mt-4 grid items-start gap-4 lg:grid-cols-12">
          <div className="lg:col-span-9 space-y-3">
            <BlockPreviewPlayer token={token} videoIds={selectedRule?.VideoIds ?? []} videoById={videoById} orientation={orientation} />

            <div>
              <div className="text-sm font-semibold">{t("device.scheduleBlocks")}</div>
              <div className="mt-2 rounded-md border border-slate-800 bg-slate-950/40 p-3">
                <div
                  ref={setScheduleTimelineRef}
                  dir="ltr"
                  data-droppable-id="timeline:bg"
                  className={`relative h-20 rounded-md bg-slate-900/50 ${isOverScheduleTimeline ? "ring-1 ring-accent" : ""}`}
                  onPointerDown={(event) => beginSelection("schedule", event)}
                >
                  <div className="absolute inset-0 grid opacity-40" style={{ gridTemplateColumns: "repeat(24, minmax(0, 1fr))" }}>
                    {Array.from({ length: 24 }).map((_, idx) => (
                      <div key={idx} className="border-l border-slate-800" />
                    ))}
                  </div>

                  {selection && selection.timeline === "schedule" && selection.end > selection.start && (
                    <div
                      className="absolute top-5 h-10 rounded-md border border-accent bg-accent/20"
                      style={{
                        left: `${(selection.start / 1440) * 100}%`,
                        width: `${Math.max(0.5, ((selection.end - selection.start) / 1440) * 100)}%`,
                      }}
                    />
                  )}

                  {scheduleRules.map((rule, index) => {
                    const start = parseTime(rule.StartTime);
                    const end = parseTime(rule.EndTime);
                    if (start === null || end === null) {
                      return null;
                  }
                  const wrapped = start !== end && start > end;
                  const isSelected = selectedKind === "schedule" && index === selectedIndex;
                  const segments = segmentsForRange(start, end);

                  if (wrapped || segments.length !== 1) {
                    return segments.map((seg, segIndex) => {
                      const left = (seg[0] / 1440) * 100;
                      const width = ((seg[1] - seg[0]) / 1440) * 100;
                      return (
                        <div
                          key={`${index}-${segIndex}`}
                          data-timeline-block="1"
                          className={`absolute top-5 h-10 rounded-md border border-slate-700 bg-slate-800/30 px-2 py-1 text-xs text-slate-200 ${
                            isSelected ? "ring-1 ring-accent" : ""
                          }`}
                          style={{ left: `${left}%`, width: `${Math.max(0.5, width)}%` }}
                          onClick={() => selectTimelineRule("schedule", index)}
                          onContextMenu={(event) => {
                            event.preventDefault();
                            event.stopPropagation();
                            removeTimelineRule("schedule", index);
                          }}
                          title={t("device.wrapsMidnight")}
                        >
                          <div className="truncate">{rule.Name}</div>
                          <div className="mt-0.5 truncate text-[10px] leading-tight text-slate-300">
                            {formatTimeForUi(rule.StartTime)}-{formatTimeForUi(rule.EndTime)}
                          </div>
                        </div>
                      );
                    });
                  }

                  const seg = segments[0];
                  const left = (seg[0] / 1440) * 100;
                  const width = ((seg[1] - seg[0]) / 1440) * 100;
                  return (
                    <TimelineDroppableBlock
                      key={index}
                      droppableId={`timeline:${index}`}
                      leftPercent={left}
                      widthPercent={width}
                      isSelected={isSelected}
                      name={rule.Name}
                      startTime={rule.StartTime}
                      endTime={rule.EndTime}
                      videoCount={rule.VideoIds?.length ?? 0}
                      onClick={() => selectTimelineRule("schedule", index)}
                      onRemove={() => removeTimelineRule("schedule", index)}
                      onMovePointerDown={(e) => beginTimelineDrag("schedule", index, "move", e)}
                      onResizeStartPointerDown={(e) => beginTimelineDrag("schedule", index, "start", e)}
                      onResizeEndPointerDown={(e) => beginTimelineDrag("schedule", index, "end", e)}
                    />
                  );
                })}
                </div>
                <TimelineRuler />
              </div>
            </div>

            {showEvents && (
              <div>
                <div className="text-sm font-semibold">{t("device.events")}</div>
                <div className="mt-2 rounded-md border border-slate-800 bg-slate-950/40 p-3">
                  <div
                    ref={setEventTimelineRef}
                    dir="ltr"
                    data-droppable-id="eventTimeline:bg"
                    className={`relative h-20 rounded-md bg-slate-900/50 ${isOverEventTimeline ? "ring-1 ring-accent" : ""}`}
                    onPointerDown={(event) => beginSelection("event", event)}
                  >
                    <div className="absolute inset-0 grid opacity-40" style={{ gridTemplateColumns: "repeat(24, minmax(0, 1fr))" }}>
                      {Array.from({ length: 24 }).map((_, idx) => (
                        <div key={idx} className="border-l border-slate-800" />
                      ))}
                    </div>

                    {selection && selection.timeline === "event" && selection.end > selection.start && (
                      <div
                        className="absolute top-5 h-10 rounded-md border border-accent bg-accent/20"
                        style={{
                          left: `${(selection.start / 1440) * 100}%`,
                          width: `${Math.max(0.5, ((selection.end - selection.start) / 1440) * 100)}%`,
                        }}
                      />
                    )}

                    {eventRules.map((rule, index) => {
                      const start = parseTime(rule.StartTime);
                      const end = parseTime(rule.EndTime);
                      if (start === null || end === null) {
                        return null;
                      }
                      const wrapped = start !== end && start > end;
                      const isSelected = selectedKind === "event" && index === selectedEventIndex;
                      const segments = segmentsForRange(start, end);

                      if (wrapped || segments.length !== 1) {
                        return segments.map((seg, segIndex) => {
                          const left = (seg[0] / 1440) * 100;
                          const width = ((seg[1] - seg[0]) / 1440) * 100;
                          return (
                            <div
                              key={`${index}-${segIndex}`}
                              data-timeline-block="1"
                              className={`absolute top-5 h-10 rounded-md border border-slate-700 bg-slate-800/30 px-2 py-1 text-xs text-slate-200 ${
                                isSelected ? "ring-1 ring-accent" : ""
                              }`}
                              style={{ left: `${left}%`, width: `${Math.max(0.5, width)}%` }}
                              onClick={() => selectTimelineRule("event", index)}
                              onContextMenu={(event) => {
                                event.preventDefault();
                                event.stopPropagation();
                                removeTimelineRule("event", index);
                              }}
                              title={t("device.wrapsMidnight")}
                            >
                              <div className="truncate">{rule.Name}</div>
                              <div className="mt-0.5 truncate text-[10px] leading-tight text-slate-300">
                                {formatTimeForUi(rule.StartTime)}-{formatTimeForUi(rule.EndTime)}
                              </div>
                            </div>
                          );
                        });
                      }

                      const seg = segments[0];
                      const left = (seg[0] / 1440) * 100;
                      const width = ((seg[1] - seg[0]) / 1440) * 100;
                      return (
                        <TimelineDroppableBlock
                          key={index}
                          droppableId={`eventTimeline:${index}`}
                          leftPercent={left}
                          widthPercent={width}
                          isSelected={isSelected}
                          name={rule.Name}
                          startTime={rule.StartTime}
                          endTime={rule.EndTime}
                          videoCount={rule.VideoIds?.length ?? 0}
                          onClick={() => selectTimelineRule("event", index)}
                          onRemove={() => removeTimelineRule("event", index)}
                          onMovePointerDown={(e) => beginTimelineDrag("event", index, "move", e)}
                          onResizeStartPointerDown={(e) => beginTimelineDrag("event", index, "start", e)}
                          onResizeEndPointerDown={(e) => beginTimelineDrag("event", index, "end", e)}
                        />
                      );
                    })}
                  </div>
                  <TimelineRuler />
                </div>
              </div>
            )}

            <div className="rounded-md border border-slate-800 bg-slate-950/60 p-3">
              <div className="flex items-end justify-between gap-2">
                <div>
                  <div className="text-sm font-semibold">{t("device.videos")}</div>
                  <div className="text-xs text-slate-500">{t("device.dragVideoStripHelp")}</div>
                </div>
                <div className="text-xs text-slate-500">
                  {assignedVideos.length} {t("device.available")}
                </div>
              </div>

              <div className="mt-2 flex gap-3 overflow-x-auto pb-2">
                {assignedVideos.length === 0 ? (
                  <div className="rounded-md border border-slate-800 p-3 text-xs text-slate-500">
                    {t("device.noVideosSelected")}
                  </div>
                ) : (
                  assignedVideos.map((video) => <VaultVideoTile key={video.id} video={video} token={token} />)
                )}
              </div>
            </div>

          </div>

          <div className="space-y-2 lg:col-span-3">
            <div className="text-sm font-semibold">Block</div>
            {!selectedRule ? (
              <div className="rounded-md border border-slate-800 p-3 text-xs text-slate-500">Select a block to edit.</div>
            ) : (
              <div className="space-y-3 rounded-md border border-slate-800 bg-slate-950/40 p-3">
                <div className="space-y-2">
                  <div className="text-xs text-slate-500">Name</div>
                  <Input
                    value={selectedRule.Name}
                    onChange={(e) => updateTimelineRule(selectedTimeline, selectedRuleIndex, { ...selectedRule, Name: e.target.value })}
                  />
                </div>

                <div className="grid grid-cols-2 gap-2">
                  <div className="space-y-2">
                    <div className="text-xs text-slate-500">{t("device.start")}</div>
                    <Input
                      dir="ltr"
                      inputMode="numeric"
                      placeholder="HH:mm"
                      value={selectedRule.StartTime}
                      onChange={(e) => updateSelectedRuleStartTime(e.target.value)}
                    />
                  </div>
                  <div className="space-y-2">
                    <div className="text-xs text-slate-500">{t("device.end")}</div>
                    <Input
                      dir="ltr"
                      inputMode="numeric"
                      placeholder="HH:mm"
                      value={formatTimeForUi(selectedRule.EndTime)}
                      onChange={(e) => updateSelectedRuleEndTime(e.target.value)}
                    />
                  </div>
                </div>

                <div className="flex items-center justify-between gap-2">
                  <label className="flex items-center gap-2 text-xs text-slate-300">
                    <input
                      type="checkbox"
                      checked={selectedRule.Enabled}
                      onChange={(e) =>
                        updateTimelineRule(selectedTimeline, selectedRuleIndex, { ...selectedRule, Enabled: e.target.checked })
                      }
                    />
                    {t("device.enabled")}
                  </label>
                  <Select
                    value={selectedRule.OrderMode}
                    onChange={(e) =>
                      updateTimelineRule(selectedTimeline, selectedRuleIndex, {
                        ...selectedRule,
                        OrderMode: e.target.value as DeviceConfigRule["OrderMode"],
                      })
                    }
                  >
                    <option value="RandomShuffle">RandomShuffle</option>
                    <option value="Alphabetical">Alphabetical</option>
                  </Select>
                </div>

                <div className="space-y-2">
                  <div className="text-xs text-slate-500">{t("device.videos")}</div>
                  <div className="flex items-center justify-between px-1 text-[10px] text-slate-500">
                    <div className="w-6">{t("common.drag")}</div>
                    <div className="flex-1">{t("common.name")}</div>
                    <div className="w-16 text-right">{t("common.remove")}</div>
                  </div>
                  <div
                    ref={setListNodeRef}
                    className={`space-y-2 rounded-md border border-dashed p-2 ${isOverList ? "border-accent" : "border-slate-700"}`}
                  >
                    <SortableContext items={selectedRule.VideoIds ?? []} strategy={verticalListSortingStrategy}>
                      {(selectedRule.VideoIds ?? []).map((id) => (
                        <SortableVideoRow
                          key={id}
                          id={id}
                          name={videoById.get(id)?.filename ?? id}
                          onRemove={() => removeVideoFromTimelineRule(selectedTimeline, selectedRuleIndex, id)}
                        />
                      ))}
                    </SortableContext>
                    {(selectedRule.VideoIds ?? []).length === 0 && (
                      <div className="p-2 text-xs text-slate-500">{t("device.dragVideosHere")}</div>
                    )}
                  </div>
                </div>
              </div>
            )}
          </div>
        </div>

      </DndContext>
    </div>
  );
}

function TimelineDroppableBlock({
  droppableId,
  leftPercent,
  widthPercent,
  isSelected,
  name,
  startTime,
  endTime,
  videoCount,
  onClick,
  onRemove,
  onMovePointerDown,
  onResizeStartPointerDown,
  onResizeEndPointerDown,
}: {
  droppableId: string;
  leftPercent: number;
  widthPercent: number;
  isSelected: boolean;
  name: string;
  startTime: string;
  endTime: string;
  videoCount: number;
  onClick: () => void;
  onRemove: () => void;
  onMovePointerDown: (event: React.PointerEvent) => void;
  onResizeStartPointerDown: (event: React.PointerEvent) => void;
  onResizeEndPointerDown: (event: React.PointerEvent) => void;
}) {
  const { setNodeRef, isOver } = useDroppable({ id: droppableId });
  return (
    <div
      ref={setNodeRef}
      data-timeline-block="1"
      data-droppable-id={droppableId}
      className={`absolute top-5 h-10 rounded-md border px-2 py-1 text-xs ${
        isSelected ? "border-accent bg-accent/20 text-slate-100" : "border-slate-700 bg-slate-800/50 text-slate-200"
      } ${isOver ? "ring-1 ring-accent" : ""}`}
      style={{ left: `${leftPercent}%`, width: `${Math.max(0.5, widthPercent)}%` }}
      onClick={onClick}
      onContextMenu={(event) => {
        event.preventDefault();
        event.stopPropagation();
        onRemove();
      }}
      onPointerDown={onMovePointerDown}
      title={`${name} (${videoCount} videos)`}
    >
      <div className="flex items-center justify-between gap-2">
        <div className="truncate">{name}</div>
      </div>
      <div
        className="absolute inset-y-0 left-0 w-2 cursor-ew-resize"
        title="Resize start"
        onPointerDown={(event) => {
          event.stopPropagation();
          onResizeStartPointerDown(event);
        }}
      />
      <div
        className="absolute inset-y-0 right-0 w-2 cursor-ew-resize"
        title="Resize end"
        onPointerDown={(event) => {
          event.stopPropagation();
          onResizeEndPointerDown(event);
        }}
      />
      <div className="mt-0.5 truncate text-[10px] leading-tight text-slate-300">
        {formatTimeForUi(startTime)}-{formatTimeForUi(endTime)}
      </div>
    </div>
  );
}

function AuthThumb({ src, token, alt }: { src: string; token: string | null; alt: string }) {
  const [blobUrl, setBlobUrl] = useState<string | null>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    let canceled = false;
    let activeUrl: string | null = null;

    if (!token) {
      setFailed(true);
      return;
    }

    setFailed(false);
    setBlobUrl(null);

    fetch(src, { headers: { Authorization: `Bearer ${token}` } })
      .then(async (res) => {
        if (!res.ok || res.status === 204) {
          throw new Error("No thumbnail");
        }
        const blob = await res.blob();
        if (canceled) return;
        activeUrl = URL.createObjectURL(blob);
        setBlobUrl(activeUrl);
      })
      .catch(() => {
        if (!canceled) {
          setFailed(true);
        }
      });

    return () => {
      canceled = true;
      if (activeUrl) {
        URL.revokeObjectURL(activeUrl);
      }
    };
  }, [src, token]);

  if (failed) {
    return <div className="flex h-full w-full items-center justify-center text-xs text-slate-500">No preview</div>;
  }
  if (!blobUrl) {
    return <div className="flex h-full w-full items-center justify-center text-xs text-slate-500">Loading...</div>;
  }
  return <img src={blobUrl} alt={alt} className="h-full w-full object-cover" />;
}

function VideoVaultModal({
  token,
  videos,
  assignedIds,
  onToggleAssignment,
  onSetAssignedIds,
  onCancel,
  onSave,
}: {
  token: string | null;
  videos: VideoItem[];
  assignedIds: string[];
  onToggleAssignment: (videoId: string) => void;
  onSetAssignedIds: (next: string[]) => void;
  onCancel: () => void;
  onSave: () => void;
}) {
  const [query, setQuery] = useState("");
  const [showSelectedOnly, setShowSelectedOnly] = useState(false);
  const { t } = useI18n();

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        onCancel();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [onCancel]);

  const filteredByQuery = query.trim()
    ? videos.filter((video) => video.filename.toLowerCase().includes(query.trim().toLowerCase()))
    : videos;

  const filtered = showSelectedOnly ? filteredByQuery.filter((video) => assignedIds.includes(video.id)) : filteredByQuery;

  const selectFiltered = () => {
    const selected = new Set(assignedIds);
    for (const video of filtered) {
      selected.add(video.id);
    }
    onSetAssignedIds(Array.from(selected));
  };

  const clearFiltered = () => {
    if (filtered.length === 0) return;
    const filteredIds = new Set(filtered.map((video) => video.id));
    onSetAssignedIds(assignedIds.filter((id) => !filteredIds.has(id)));
  };

  return (
    <div className="fixed inset-0 z-50 flex items-start justify-center p-4">
      <div className="absolute inset-0 bg-black/70" onClick={onCancel} />
      <div className="relative w-full max-w-4xl rounded-xl border border-slate-800 bg-slate-950 p-5 shadow-xl">
        <div className="flex flex-col gap-3 md:flex-row md:items-center md:justify-between">
          <div>
            <div className="text-lg font-semibold">{t("device.videoVault")}</div>
            <div className="text-xs text-slate-400">
              {t("device.selectVideosForDevice")} ({assignedIds.length})
            </div>
          </div>
          <div className="flex gap-2">
            <SecondaryButton onClick={onCancel}>{t("common.cancel")}</SecondaryButton>
            <Button onClick={onSave}>{t("common.save")}</Button>
          </div>
        </div>

        <div className="mt-4 flex flex-col gap-3 md:flex-row md:items-center">
          <Input placeholder={t("common.search")} value={query} onChange={(e) => setQuery(e.target.value)} />
          <div className="flex gap-2">
            <SecondaryButton onClick={selectFiltered}>{t("device.selectFiltered")}</SecondaryButton>
            <SecondaryButton onClick={clearFiltered}>{t("device.clearFiltered")}</SecondaryButton>
          </div>
        </div>
        <div className="mt-3 flex flex-wrap items-center justify-between gap-2">
          <label className="flex items-center gap-2 text-xs text-slate-300">
            <input type="checkbox" checked={showSelectedOnly} onChange={(e) => setShowSelectedOnly(e.target.checked)} />
            {t("device.showSelectedOnly")}
          </label>
          <div className="text-xs text-slate-500">
            {filtered.length} {t("device.videos")}
          </div>
        </div>

        <div className="mt-4 max-h-[65vh] overflow-auto">
          <div className="grid gap-2 md:grid-cols-2">
            {filtered.map((video) => (
              <label key={video.id} className="flex cursor-pointer gap-3 rounded-md border border-slate-800 p-3">
                <input
                  type="checkbox"
                  className="mt-1"
                  checked={assignedIds.includes(video.id)}
                  onChange={() => onToggleAssignment(video.id)}
                />
                <div className="flex min-w-0 flex-1 gap-3">
                  <div className="h-14 w-24 shrink-0 overflow-hidden rounded-md bg-slate-900">
                    <AuthThumb src={video.thumbUrl} token={token} alt={video.filename} />
                  </div>
                  <div className="min-w-0">
                    <div className="truncate text-sm font-semibold" dir="auto" style={{ unicodeBidi: "plaintext" }}>
                      {video.filename}
                    </div>
                    <div className="text-xs text-slate-500">
                      {formatDuration(video.durationSec)} - {(video.sizeBytes / (1024 * 1024)).toFixed(1)} MB
                    </div>
                  </div>
                </div>
              </label>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}

function FallbackVideoModal({
  token,
  videos,
  selectedIds,
  onToggle,
  onCancel,
  onSave,
}: {
  token: string | null;
  videos: VideoItem[];
  selectedIds: string[];
  onToggle: (videoId: string) => void;
  onCancel: () => void;
  onSave: () => void;
}) {
  const { t } = useI18n();

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        onCancel();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [onCancel]);

  return (
    <div className="fixed inset-0 z-50 flex items-start justify-center p-4">
      <div className="absolute inset-0 bg-black/70" onClick={onCancel} />
      <div className="relative w-full max-w-4xl rounded-xl border border-slate-800 bg-slate-950 p-5 shadow-xl">
        <div className="flex flex-col gap-3 md:flex-row md:items-center md:justify-between">
          <div>
            <div className="text-lg font-semibold">{t("device.fallbackVideos")}</div>
            <div className="text-xs text-slate-400">{t("device.fallbackVideosHelp")}</div>
          </div>
          <div className="flex gap-2">
            <SecondaryButton onClick={onCancel}>{t("common.cancel")}</SecondaryButton>
            <Button onClick={onSave}>{t("common.save")}</Button>
          </div>
        </div>

        <div className="mt-3 text-xs text-slate-500">
          {selectedIds.length} {t("device.selected")}
        </div>

        <div className="mt-4 max-h-[65vh] overflow-auto">
          {videos.length === 0 ? (
            <div className="rounded-md border border-slate-800 p-3 text-xs text-slate-500">
              {t("device.noFallbackVideos")}
            </div>
          ) : (
            <div className="grid gap-2 md:grid-cols-2">
              {videos.map((video) => (
                <label key={video.id} className="flex cursor-pointer gap-3 rounded-md border border-slate-800 p-3">
                  <input
                    type="checkbox"
                    className="mt-1"
                    checked={selectedIds.includes(video.id)}
                    onChange={() => onToggle(video.id)}
                  />
                  <div className="flex min-w-0 flex-1 gap-3">
                    <div className="h-14 w-24 shrink-0 overflow-hidden rounded-md bg-slate-900">
                      <AuthThumb src={video.thumbUrl} token={token} alt={video.filename} />
                    </div>
                    <div className="min-w-0">
                      <div className="truncate text-sm font-semibold" dir="auto" style={{ unicodeBidi: "plaintext" }}>
                        {video.filename}
                      </div>
                      <div className="text-xs text-slate-500">
                        {formatDuration(video.durationSec)} - {(video.sizeBytes / (1024 * 1024)).toFixed(1)} MB
                      </div>
                    </div>
                  </div>
                </label>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

function parseTime(text: string): number | null {
  const parts = text.split(":");
  if (parts.length !== 2) return null;
  const rawHours = parts[0].trim();
  const rawMinutes = parts[1].trim();
  if (!/^\d{1,2}$/.test(rawHours) || !/^\d{1,2}$/.test(rawMinutes)) return null;
  const hours = Number(rawHours);
  const minutes = Number(rawMinutes);
  if (!Number.isFinite(hours) || !Number.isFinite(minutes)) return null;
  if (hours < 0 || hours > 24 || minutes < 0 || minutes > 59) return null;
  if (hours === 24 && minutes !== 0) return null;
  return hours * 60 + minutes;
}

function rangesOverlap(startA: number, endA: number, startB: number, endB: number): boolean {
  const segments = (start: number, end: number) => {
    if (start === end) return [[0, 24 * 60]];
    if (start < end) return [[start, end]];
    return [
      [start, 24 * 60],
      [0, end],
    ];
  };
  for (const [s1, e1] of segments(startA, endA)) {
    for (const [s2, e2] of segments(startB, endB)) {
      if (s1 < e2 && s2 < e1) {
        return true;
      }
    }
  }
  return false;
}

function validateConfig(config: DeviceConfig): string | null {
  for (const rule of [...config.Schedules, ...config.Events]) {
    if (parseTime(rule.StartTime) === null || parseTime(rule.EndTime) === null) {
      return `Invalid time format in ${rule.Name}. Use HH:mm.`;
    }
  }
  const enabled = config.Schedules.filter((r) => r.Enabled);
  for (let i = 0; i < enabled.length; i++) {
    for (let j = i + 1; j < enabled.length; j++) {
      const a = enabled[i];
      const b = enabled[j];
      const aStart = parseTime(a.StartTime)!;
      const aEnd = parseTime(a.EndTime)!;
      const bStart = parseTime(b.StartTime)!;
      const bEnd = parseTime(b.EndTime)!;
      if (rangesOverlap(aStart, aEnd, bStart, bEnd)) {
        return "Normal schedules overlap. Adjust times or reorder.";
      }
    }
  }
  return null;
}

function normalizeMinutes(value: number): number {
  const mod = ((Math.round(value) % (24 * 60)) + 24 * 60) % (24 * 60);
  return mod;
}

function minutesToTime(minutes: number): string {
  const rounded = Math.round(minutes);
  if (rounded === 24 * 60) {
    return "24:00";
  }
  const safe = normalizeMinutes(rounded);
  const hours = Math.floor(safe / 60);
  const mins = safe % 60;
  return `${String(hours).padStart(2, "0")}:${String(mins).padStart(2, "0")}`;
}

function formatTimeForUi(value: string): string {
  return value === "24:00" ? "00:00" : value;
}

function TimelineRuler() {
  return (
    <div className="mt-2 select-none" dir="ltr">
      <div className="grid text-[10px] text-slate-500" style={{ gridTemplateColumns: "repeat(24, minmax(0, 1fr))" }}>
        {Array.from({ length: 24 }).map((_, hour) => (
          <div key={hour} className="text-center">
            {hour % 2 === 0 ? String(hour).padStart(2, "0") : ""}
          </div>
        ))}
      </div>
    </div>
  );
}

function getApiBaseUrl(): string {
  return import.meta.env.VITE_API_BASE_URL || "http://localhost:4000";
}

function resolveVideoFileUrl(video: VideoItem | null | undefined, accessToken?: string | null): string | null {
  if (!video) return null;
  const base = `${getApiBaseUrl()}/videos/${video.id}/file`;
  if (!accessToken) return base;
  return `${base}?accessToken=${encodeURIComponent(accessToken)}`;
}

function resolveVideoPreviewUrl(video: VideoItem | null | undefined, accessToken?: string | null): string | null {
  if (!video) return null;
  const base = `${getApiBaseUrl()}/videos/${video.id}/preview`;
  if (!accessToken) return base;
  return `${base}?accessToken=${encodeURIComponent(accessToken)}`;
}

function BlockPreviewPlayer({
  token,
  videoIds,
  videoById,
  orientation,
}: {
  token: string | null;
  videoIds: string[];
  videoById: Map<string, VideoItem>;
  orientation: DeviceConfig["Orientation"];
}) {
  const { t } = useI18n();
  type Slot = 0 | 1;
  const [playing, setPlaying] = useState(false);
  const [index, setIndex] = useState(0);
  const [activeSlot, setActiveSlot] = useState<Slot>(0);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [slotSrc, setSlotSrc] = useState<[string | null, string | null]>([null, null]);
  const [slotVideoId, setSlotVideoId] = useState<[string | null, string | null]>([null, null]);
  const cacheRef = useRef<Map<string, string>>(new Map());
  const previewUrlRef = useRef<Map<string, string>>(new Map());
  const tokenRef = useRef<Map<string, string>>(new Map());
  const inflightRef = useRef<Map<string, Promise<string | null>>>(new Map());
  const slot0Ref = useRef<HTMLVideoElement | null>(null);
  const slot1Ref = useRef<HTMLVideoElement | null>(null);
  const previewPollNonceRef = useRef<[number, number]>([0, 0]);

  const otherSlot = (slot: Slot): Slot => (slot === 0 ? 1 : 0);

  const currentId = playing ? videoIds[index] ?? null : null;
  const currentVideo = currentId ? videoById.get(currentId) ?? null : null;
  const nextIndex = playing && videoIds.length > 0 ? (index + 1) % videoIds.length : 0;
  const nextId = playing ? videoIds[nextIndex] ?? null : null;
  const nextVideo = nextId ? videoById.get(nextId) ?? null : null;

  useEffect(() => {
    setPlaying(false);
    setIndex(0);
    setActiveSlot(0);
    setSlotSrc([null, null]);
    setSlotVideoId([null, null]);
    setError(null);
  }, [videoIds.join("|")]);

  useEffect(() => {
    return () => {
      inflightRef.current.clear();
      cacheRef.current.clear();
    };
  }, []);

  const ensureCached = async (video: VideoItem | null) => {
    if (!video || !token) return null;
    const cached = cacheRef.current.get(video.id);
    if (cached) return cached;

    const existing = inflightRef.current.get(video.id);
    if (existing) {
      return existing;
    }

    const fetchPromise = (async () => {
      const existingToken = tokenRef.current.get(video.id);
      const accessToken =
        existingToken ||
        (await (async () => {
          const accessUrl = `${getApiBaseUrl()}/videos/${video.id}/access-token`;
          const res = await fetch(accessUrl, { headers: { Authorization: `Bearer ${token}` } });
          if (!res.ok) {
            const text = await res.text().catch(() => "");
            let message = `${t("device.previewFailed")} (HTTP ${res.status})`;
            try {
              const parsed = JSON.parse(text) as { error?: string };
              if (parsed?.error) {
                message = `${parsed.error} (HTTP ${res.status})`;
              }
            } catch {
              if (text.trim()) {
                message = `${message}: ${text.slice(0, 120)}`;
              }
            }
            message = `${message}\n${accessUrl}`;
            throw new Error(message);
          }
          const data = (await res.json()) as { token?: string };
          if (!data?.token) {
            throw new Error(`${t("device.previewFailed")}: missing token`);
          }
          tokenRef.current.set(video.id, data.token);
          return data.token;
        })());

      const fileUrl = resolveVideoFileUrl(video, accessToken);
      const previewUrl = resolveVideoPreviewUrl(video, accessToken);
      if (previewUrl) {
        previewUrlRef.current.set(video.id, previewUrl);
      }
      if (!fileUrl) return null;
      cacheRef.current.set(video.id, fileUrl);
      return fileUrl;
    })()
      .catch((err) => {
        cacheRef.current.delete(video.id);
        throw err;
      })
      .finally(() => {
        inflightRef.current.delete(video.id);
      });

    inflightRef.current.set(video.id, fetchPromise);
    return fetchPromise;
  };

  const describeVideoSrcFailure = async (url: string): Promise<string | null> => {
    try {
      const res = await fetch(url, { method: "HEAD", cache: "no-store" });
      if (res.ok) {
        const type = res.headers.get("content-type") || "unknown";
        return `HTTP ${res.status} (${type})`;
      }
      const text = await res.text().catch(() => "");
      try {
        const parsed = JSON.parse(text) as { error?: string };
        if (parsed?.error) {
          return `HTTP ${res.status}: ${parsed.error}`;
        }
      } catch {
        // ignore
      }
      return `HTTP ${res.status}${text.trim() ? `: ${text.trim().slice(0, 120)}` : ""}`;
    } catch (err) {
      return err instanceof Error ? err.message : "Network error";
    }
  };

  const waitForPreviewReady = async (slot: Slot, videoId: string, mediaErrorCode: number | null) => {
    const previewUrl = previewUrlRef.current.get(videoId);
    if (!previewUrl) {
      const detail = mediaErrorCode ? `code=${mediaErrorCode}` : "unknown";
      setError(`${t("device.previewFailed")} (${detail})`);
      setPlaying(false);
      return;
    }

    previewPollNonceRef.current[slot] += 1;
    const nonce = previewPollNonceRef.current[slot];

    setLoading(true);
    setError(null);

    for (let attempt = 0; attempt < 120; attempt++) {
      if (previewPollNonceRef.current[slot] !== nonce) {
        return;
      }

      try {
        const res = await fetch(previewUrl, { method: "HEAD", cache: "no-store" });
        if (res.status === 202) {
          await new Promise((r) => setTimeout(r, 1000));
          continue;
        }
        if (res.ok) {
          cacheRef.current.set(videoId, previewUrl);
          setSlotSrc((prev) => {
            const next: [string | null, string | null] = [prev[0], prev[1]];
            next[slot] = previewUrl;
            return next;
          });
          return;
        }

        const text = await res.text().catch(() => "");
        let message = `${t("device.previewFailed")} (HTTP ${res.status})`;
        try {
          const parsed = JSON.parse(text) as { error?: string };
          if (parsed?.error) {
            message = `${parsed.error} (HTTP ${res.status})`;
          }
        } catch {
          if (text.trim()) {
            message = `${message}: ${text.trim().slice(0, 120)}`;
          }
        }
        setError(message);
        setPlaying(false);
        return;
      } catch (err) {
        setError(err instanceof Error ? err.message : t("device.previewFailed"));
        setPlaying(false);
        return;
      } finally {
        setLoading(false);
      }
    }

    setError(`${t("device.previewFailed")}: preview generation timeout`);
    setPlaying(false);
  };

  const handleMediaError = (slot: Slot, ref: React.RefObject<HTMLVideoElement>) => {
    const mediaError = ref.current?.error;
    const code = mediaError?.code ?? null;
    const videoId = slotVideoId[slot];
    const src = slotSrc[slot];
    if (videoId && code === 4) {
      void waitForPreviewReady(slot, videoId, code);
      return;
    }
    const detail = code ? `code=${code}` : "unknown";
    if (src) {
      void describeVideoSrcFailure(src).then((extra) => {
        setError(`${t("device.previewFailed")} (${detail})${extra ? `: ${extra}` : ""}`);
      });
    } else {
      setError(`${t("device.previewFailed")} (${detail})`);
    }
    setPlaying(false);
  };

  useEffect(() => {
    let canceled = false;
    const currentSlot = activeSlot;
    const preloadSlot = otherSlot(currentSlot);

    const run = async () => {
      if (!playing || !currentVideo || !token) {
        setLoading(false);
        setSlotSrc([null, null]);
        return;
      }

      setLoading(true);
      setError(null);
      try {
        const cached = cacheRef.current.get(currentVideo.id) ?? (await ensureCached(currentVideo));
        if (canceled) return;
        if (cached) {
          setSlotSrc((prev) => {
            const next: [string | null, string | null] = [prev[0], prev[1]];
            next[currentSlot] = cached;
            return next;
          });
          setSlotVideoId((prev) => {
            const next: [string | null, string | null] = [prev[0], prev[1]];
            next[currentSlot] = currentVideo.id;
            return next;
          });
        }
      } catch (err) {
        if (canceled) return;
        setError(err instanceof Error ? err.message : t("device.previewFailed"));
        setPlaying(false);
        return;
      } finally {
        if (!canceled) {
          setLoading(false);
        }
      }

      if (nextVideo && nextVideo.id !== currentVideo.id) {
        void ensureCached(nextVideo)
          .then((cachedNext) => {
            if (canceled) return;
            if (!cachedNext) return;
            setSlotSrc((prev) => {
              const next: [string | null, string | null] = [prev[0], prev[1]];
              next[preloadSlot] = cachedNext;
              return next;
            });
            setSlotVideoId((prev) => {
              const next: [string | null, string | null] = [prev[0], prev[1]];
              next[preloadSlot] = nextVideo.id;
              return next;
            });
          })
          .catch(() => {});
      } else {
        setSlotSrc((prev) => {
          const next: [string | null, string | null] = [prev[0], prev[1]];
          next[preloadSlot] = null;
          return next;
        });
        setSlotVideoId((prev) => {
          const next: [string | null, string | null] = [prev[0], prev[1]];
          next[preloadSlot] = null;
          return next;
        });
      }
    };

    void run();
    return () => {
      canceled = true;
    };
  }, [activeSlot, currentId, currentVideo, nextVideo, playing, token, t]);

  useEffect(() => {
    if (!playing) {
      slot0Ref.current?.pause();
      slot1Ref.current?.pause();
      return;
    }
    const element = activeSlot === 0 ? slot0Ref.current : slot1Ref.current;
    const src = slotSrc[activeSlot];
    if (!element || !src) return;
    element.load();
    element.play().catch(() => {});
  }, [activeSlot, playing, slotSrc]);

  const onPlay = () => {
    if (videoIds.length === 0) return;
    setIndex(0);
    setActiveSlot(0);
    setPlaying(true);
  };

  const onStop = () => {
    setPlaying(false);
    setIndex(0);
    setActiveSlot(0);
  };

  return (
    <div className="rounded-md border border-slate-800 bg-slate-950/40 p-3">
      <div className="flex items-center justify-between gap-3">
        <div className="text-sm font-semibold">{t("device.preview")}</div>
        <div className="flex gap-2">
          {!playing ? (
            <SecondaryButton onClick={onPlay} disabled={videoIds.length === 0 || !token}>
              {t("device.playPreview")}
            </SecondaryButton>
          ) : (
            <SecondaryButton onClick={onStop}>{t("device.stopPreview")}</SecondaryButton>
          )}
        </div>
      </div>

      <div className="mt-3 flex gap-2 overflow-x-auto pb-1">
        {videoIds.length === 0 ? (
          <div className="text-xs text-slate-500">{t("device.previewEmpty")}</div>
        ) : (
          videoIds.map((id, idx) => {
            const video = videoById.get(id);
            return (
              <button
                key={id}
                type="button"
                className={`h-14 w-24 shrink-0 overflow-hidden rounded-md border bg-slate-900 ${
                  idx === index && playing ? "border-accent" : "border-slate-800"
                }`}
                onClick={() => {
                  if (!token) return;
                  setIndex(idx);
                  setActiveSlot(0);
                  setPlaying(true);
                }}
                title={video?.filename ?? id}
              >
                {video ? <AuthThumb src={video.thumbUrl} token={token} alt={video.filename} /> : null}
              </button>
            );
          })
        )}
      </div>

      <div className="mt-3">
        {error && <div className="mb-2 text-xs text-red-200">{error}</div>}
        {playing && loading && <div className="text-xs text-slate-500">{t("device.previewLoadingVideo")}</div>}
        {playing && slotSrc[activeSlot] && (
          <div
            className="relative mx-auto w-full max-w-[640px] overflow-hidden rounded-md bg-black"
            style={{ aspectRatio: orientation === "Portrait" ? "9 / 16" : "16 / 9" }}
          >
            <video
              ref={slot0Ref}
              src={slotSrc[0] ?? undefined}
              className={`absolute inset-0 h-full w-full object-contain transition-opacity duration-75 ${
                activeSlot === 0 ? "opacity-100" : "pointer-events-none opacity-0"
              }`}
              autoPlay
              muted
              controls
              crossOrigin="anonymous"
              preload="auto"
              loop={videoIds.length === 1}
              playsInline
              onError={() => {
                handleMediaError(0, slot0Ref);
              }}
              onEnded={() => {
                if (activeSlot !== 0) return;
                if (videoIds.length <= 1) {
                  const element = slot0Ref.current;
                  if (element) {
                    element.currentTime = 0;
                    element.play().catch(() => {});
                  }
                  return;
                }
                const element = slot1Ref.current;
                if (element) {
                  element.currentTime = 0;
                  element.play().catch(() => {});
                }
                setActiveSlot(1);
                setIndex(nextIndex);
              }}
            />
            <video
              ref={slot1Ref}
              src={slotSrc[1] ?? undefined}
              className={`absolute inset-0 h-full w-full object-contain transition-opacity duration-75 ${
                activeSlot === 1 ? "opacity-100" : "pointer-events-none opacity-0"
              }`}
              autoPlay
              muted
              controls
              crossOrigin="anonymous"
              preload="auto"
              loop={videoIds.length === 1}
              playsInline
              onError={() => {
                handleMediaError(1, slot1Ref);
              }}
              onEnded={() => {
                if (activeSlot !== 1) return;
                if (videoIds.length <= 1) {
                  const element = slot1Ref.current;
                  if (element) {
                    element.currentTime = 0;
                    element.play().catch(() => {});
                  }
                  return;
                }
                const element = slot0Ref.current;
                if (element) {
                  element.currentTime = 0;
                  element.play().catch(() => {});
                }
                setActiveSlot(0);
                setIndex(nextIndex);
              }}
            />
          </div>
        )}
      </div>
    </div>
  );
}

function roundToStep(value: number, step: number): number {
  if (!Number.isFinite(value) || step <= 0) return 0;
  return Math.round(value / step) * step;
}

function segmentsForRange(start: number, end: number): Array<[number, number]> {
  if (start === end) {
    return [[0, 24 * 60]];
  }
  if (start < end) {
    return [[start, end]];
  }
  return [
    [start, 24 * 60],
    [0, end],
  ];
}

function formatDuration(durationSec: number | null | undefined): string {
  if (!durationSec || durationSec <= 0) return "-";
  const totalSeconds = Math.floor(durationSec);
  const hours = Math.floor(totalSeconds / 3600);
  const minutes = Math.floor((totalSeconds % 3600) / 60);
  const seconds = totalSeconds % 60;

  if (hours > 0) {
    return `${hours}:${String(minutes).padStart(2, "0")}:${String(seconds).padStart(2, "0")}`;
  }
  return `${minutes}:${String(seconds).padStart(2, "0")}`;
}

function stripExtension(filename: string): string {
  const dot = filename.lastIndexOf(".");
  if (dot <= 0) return filename;
  return filename.slice(0, dot);
}
