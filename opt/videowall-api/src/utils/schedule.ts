export type ScheduleRule = {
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
  Schedules: ScheduleRule[];
  Events: ScheduleRule[];
};

export function parseTime(text: string): number | null {
  const parts = text.split(":");
  if (parts.length !== 2) {
    return null;
  }
  const hours = Number(parts[0]);
  const minutes = Number(parts[1]);
  if (!Number.isFinite(hours) || !Number.isFinite(minutes)) {
    return null;
  }
  if (hours < 0 || hours > 24 || minutes < 0 || minutes > 59) {
    return null;
  }
  if (hours === 24 && minutes !== 0) {
    return null;
  }
  return hours * 60 + minutes;
}

export function containsRange(start: number, end: number, value: number): boolean {
  if (start === end) {
    return true;
  }
  if (start < end) {
    return value >= start && value < end;
  }
  return value >= start || value < end;
}

export function segmentsForRange(start: number, end: number): Array<[number, number]> {
  if (start === end) {
    return [
      [0, 24 * 60],
    ];
  }
  if (start < end) {
    return [[start, end]];
  }
  return [
    [start, 24 * 60],
    [0, end],
  ];
}

export function rangesOverlap(leftStart: number, leftEnd: number, rightStart: number, rightEnd: number): boolean {
  const leftSegs = segmentsForRange(leftStart, leftEnd);
  const rightSegs = segmentsForRange(rightStart, rightEnd);
  for (const [ls, le] of leftSegs) {
    for (const [rs, re] of rightSegs) {
      if (ls < re && rs < le) {
        return true;
      }
    }
  }
  return false;
}

export function validateSchedules(config: DeviceConfig): string[] {
  const errors: string[] = [];
  for (const rule of [...config.Schedules, ...config.Events]) {
    if (parseTime(rule.StartTime) === null) {
      errors.push(`Invalid StartTime in '${rule.Name}'.`);
    }
    if (parseTime(rule.EndTime) === null) {
      errors.push(`Invalid EndTime in '${rule.Name}'.`);
    }
  }

  const enabled = config.Schedules.filter((r) => r.Enabled);
  for (let i = 0; i < enabled.length; i++) {
    for (let j = i + 1; j < enabled.length; j++) {
      const a = enabled[i];
      const b = enabled[j];
      const aStart = parseTime(a.StartTime);
      const aEnd = parseTime(a.EndTime);
      const bStart = parseTime(b.StartTime);
      const bEnd = parseTime(b.EndTime);
      if (aStart === null || aEnd === null || bStart === null || bEnd === null) {
        continue;
      }
      if (rangesOverlap(aStart, aEnd, bStart, bEnd)) {
        errors.push("Normal schedules overlap.");
        return errors;
      }
    }
  }

  return errors;
}

export function getActiveRule(config: DeviceConfig, now: Date): { rule: ScheduleRule | null; isEvent: boolean } {
  const minutes = now.getHours() * 60 + now.getMinutes();
  if (config.EventsEnabled !== false) {
    for (const rule of config.Events) {
      if (!rule.Enabled) {
        continue;
      }
      const start = parseTime(rule.StartTime);
      const end = parseTime(rule.EndTime);
      if (start === null || end === null) {
        continue;
      }
      if (containsRange(start, end, minutes)) {
        return { rule, isEvent: true };
      }
    }
  }

  for (const rule of config.Schedules) {
    if (!rule.Enabled) {
      continue;
    }
    const start = parseTime(rule.StartTime);
    const end = parseTime(rule.EndTime);
    if (start === null || end === null) {
      continue;
    }
    if (containsRange(start, end, minutes)) {
      return { rule, isEvent: false };
    }
  }

  return { rule: null, isEvent: false };
}
