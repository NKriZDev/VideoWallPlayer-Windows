import React, { useEffect, useState } from "react";
import { apiRequest, uploadFileWithProgress, type ApiError, type UploadProgress } from "../api";
import { useAuth } from "../auth";
import { Card, SecondaryButton } from "../components/ui";
import { useI18n } from "../i18n";
import type { VideoItem } from "../types";

const allowedText = ".mp4, .mkv, .mov, .avi, .wmv, .webm";

export function VideosPage() {
  const { token } = useAuth();
  const { t, locale } = useI18n();
  const [videos, setVideos] = useState<VideoItem[]>([]);
  const [uploading, setUploading] = useState(false);
  const [uploadFileName, setUploadFileName] = useState<string | null>(null);
  const [uploadProgress, setUploadProgress] = useState<UploadProgress | null>(null);
  const [error, setError] = useState<string | null>(null);

  const load = () => {
    apiRequest<VideoItem[]>("/videos", token)
      .then(setVideos)
      .catch((err) => setError(err.message));
  };

  useEffect(() => {
    load();
  }, [token]);

  const onUpload = async (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    if (!file || !token) return;
    setUploading(true);
    setUploadFileName(file.name);
    setUploadProgress({ loaded: 0, total: file.size, percent: 0, speedBps: 0 });
    setError(null);
    try {
      const result = await uploadFileWithProgress("/videos/upload", token, file, setUploadProgress);
      if (!result.ok) {
        const parsed = (result.data ?? {}) as Partial<ApiError>;
        setError(parsed.error || t("videos.uploadFailed"));
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : t("videos.uploadFailed"));
    } finally {
      setUploading(false);
      setUploadFileName(null);
      setUploadProgress(null);
      event.target.value = "";
    }
    load();
  };

  const onDelete = async (id: string) => {
    if (!confirm(t("videos.deleteConfirm"))) return;
    await apiRequest(`/videos/${id}`, token, { method: "DELETE" });
    load();
  };

  return (
    <div>
      <h1 className="text-2xl font-semibold">{t("videos.title")}</h1>
      <Card className="mt-6">
        <div className="flex flex-col gap-4 md:flex-row md:items-center md:justify-between">
          <div>
            <div className="text-sm text-slate-400">
              {t("videos.allowedFormats")}: {allowedText}
            </div>
            {error && <div className="mt-2 text-sm text-red-200">{error}</div>}
            {uploading && uploadProgress && (
              <div className="mt-3 max-w-xl">
                <div className="text-xs text-slate-400" dir="auto" style={{ unicodeBidi: "plaintext" }}>
                  {t("videos.uploadProgress")}: {uploadFileName || ""}
                </div>
                <div className="mt-2 h-2 w-full overflow-hidden rounded-full bg-slate-800">
                  <div
                    className="h-2 rounded-full bg-accent transition-[width] duration-100"
                    style={{ width: `${Math.max(1, Math.min(100, uploadProgress.percent))}%` }}
                  />
                </div>
                <div className="mt-2 flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-500">
                  <div>
                    {formatBytes(uploadProgress.loaded)} / {formatBytes(uploadProgress.total)} (
                    {uploadProgress.percent.toFixed(0)}%)
                  </div>
                  <div>
                    {t("videos.uploadSpeed")}: {formatBytes(uploadProgress.speedBps)}/s
                  </div>
                </div>
              </div>
            )}
          </div>
          <label className="inline-flex cursor-pointer items-center gap-3 rounded-md border border-slate-700 px-4 py-2 text-sm">
            <input type="file" className="hidden" onChange={onUpload} />
            {uploading ? t("videos.uploading") : t("videos.uploadVideo")}
          </label>
        </div>
      </Card>

      <div className="mt-6 grid gap-4 md:grid-cols-3">
        {videos.map((video) => (
          <Card key={video.id} className="overflow-hidden">
            <div className="aspect-video w-full overflow-hidden rounded-md bg-slate-900">
              <VideoThumb src={video.thumbUrl} alt={video.filename} token={token} />
            </div>
            <div className="mt-3 text-sm font-semibold" dir="auto" style={{ unicodeBidi: "plaintext" }}>
              {video.filename}
            </div>
            <div className="text-xs text-slate-500">
              {(video.sizeBytes / (1024 * 1024)).toFixed(1)} MB • {new Date(video.createdAt).toLocaleDateString(locale)}
            </div>
            <div className="mt-1 text-xs text-slate-500">
              {t("common.duration")}: {formatDuration(video.durationSec)}
            </div>
            <div className="mt-3 flex justify-end">
              <SecondaryButton onClick={() => onDelete(video.id)}>{t("common.delete")}</SecondaryButton>
            </div>
          </Card>
        ))}
      </div>
    </div>
  );
}

function VideoThumb({ src, alt, token }: { src: string; alt: string; token: string | null }) {
  const { t } = useI18n();
  const [failed, setFailed] = useState(false);
  const [blobUrl, setBlobUrl] = useState<string | null>(null);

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
    return <div className="flex h-full w-full items-center justify-center text-xs text-slate-500">{t("common.noPreview")}</div>;
  }
  if (!blobUrl) {
    return (
      <div className="flex h-full w-full items-center justify-center text-xs text-slate-500">{t("common.loadingPreview")}</div>
    );
  }
  return <img src={blobUrl} alt={alt} className="h-full w-full object-cover" onError={() => setFailed(true)} />;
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

function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return "0 B";
  const units = ["B", "KB", "MB", "GB", "TB"];
  let value = bytes;
  let unit = 0;
  while (value >= 1024 && unit < units.length - 1) {
    value /= 1024;
    unit++;
  }
  return `${value.toFixed(unit === 0 ? 0 : 1)} ${units[unit]}`;
}
