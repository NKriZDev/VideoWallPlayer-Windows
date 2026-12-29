export type DeviceConfigRule = {
  Name: string;
  FolderPath: string;
  StartTime: string;
  EndTime: string;
  Enabled: boolean;
  OrderMode: "RandomShuffle" | "Alphabetical";
  VideoIds?: string[];
};

export type DeviceConfig = {
  DefaultVideosRoot: string;
  FallbackFolder: string;
  AudioEnabled: boolean;
  Orientation: "Portrait" | "Landscape";
  EventsEnabled?: boolean;
  FallbackVideoIds?: string[];
  Schedules: DeviceConfigRule[];
  Events: DeviceConfigRule[];
};

export type VideoItem = {
  id: string;
  filename: string;
  ext: string;
  sizeBytes: number;
  sha256: string;
  durationSec?: number | null;
  createdAt: string;
  thumbUrl: string;
  fileUrl?: string;
};

export type Device = {
  id: string;
  name: string;
  lastSeen?: string | null;
  lastSyncAt?: string | null;
  appVersion?: string | null;
  hostname?: string | null;
  diskFreeBytes?: number | null;
  currentActiveRule?: string | null;
  online: boolean;
};
