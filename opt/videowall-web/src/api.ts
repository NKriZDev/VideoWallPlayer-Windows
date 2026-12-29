const baseUrl = import.meta.env.VITE_API_BASE_URL || "http://localhost:4000";

export type ApiError = { error: string };

export type UploadProgress = {
  loaded: number;
  total: number;
  percent: number;
  speedBps: number;
};

export type UploadResult<T = unknown> = {
  ok: boolean;
  status: number;
  data: T | null;
  rawText: string;
};

export async function apiRequest<T>(path: string, token: string | null, options: RequestInit = {}): Promise<T> {
  const headers: Record<string, string> = {
    "Content-Type": "application/json",
    ...(options.headers as Record<string, string>),
  };
  if (token) {
    headers.Authorization = `Bearer ${token}`;
  }
  const res = await fetch(`${baseUrl}${path}`, { ...options, headers });
  if (!res.ok) {
    const data = (await res.json().catch(() => ({ error: "Request failed" }))) as ApiError;
    throw new Error(data.error || "Request failed");
  }
  if (res.status === 204) {
    return {} as T;
  }
  return res.json() as Promise<T>;
}

export async function uploadFile(path: string, token: string, file: File): Promise<Response> {
  const formData = new FormData();
  formData.append("file", file);
  return fetch(`${baseUrl}${path}`, {
    method: "POST",
    headers: { Authorization: `Bearer ${token}` },
    body: formData,
  });
}

export function uploadFileWithProgress<T = unknown>(
  path: string,
  token: string,
  file: File,
  onProgress: (progress: UploadProgress) => void
): Promise<UploadResult<T>> {
  return new Promise((resolve, reject) => {
    const formData = new FormData();
    formData.append("file", file);

    const xhr = new XMLHttpRequest();
    xhr.open("POST", `${baseUrl}${path}`);
    xhr.setRequestHeader("Authorization", `Bearer ${token}`);

    const total = file.size;
    let lastLoaded = 0;
    let lastTime = performance.now();

    xhr.upload.onprogress = (event) => {
      const now = performance.now();
      const loaded = event.loaded;
      const dtMs = Math.max(1, now - lastTime);
      const dBytes = Math.max(0, loaded - lastLoaded);
      const speedBps = (dBytes / dtMs) * 1000;
      lastLoaded = loaded;
      lastTime = now;

      const percent = total > 0 ? Math.min(100, (loaded / total) * 100) : 0;
      onProgress({ loaded, total, percent, speedBps });
    };

    xhr.onerror = () => {
      reject(new Error("Failed to fetch"));
    };
    xhr.onabort = () => {
      reject(new Error("Upload aborted"));
    };
    xhr.onload = () => {
      const rawText = typeof xhr.responseText === "string" ? xhr.responseText : "";
      let data: T | null = null;
      try {
        data = rawText ? (JSON.parse(rawText) as T) : null;
      } catch {
        data = null;
      }
      resolve({ ok: xhr.status >= 200 && xhr.status < 300, status: xhr.status, data, rawText });
    };

    xhr.send(formData);
  });
}
