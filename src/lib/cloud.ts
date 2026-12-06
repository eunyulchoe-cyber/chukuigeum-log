/** Public client config. The anon key is safe to ship; tables are locked down by RLS. */
export const SUPABASE_URL = 'https://foimbsbpgvcftjxkxiur.supabase.co';
export const SUPABASE_ANON_KEY = 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6ImZvaW1ic2JwZ3ZjZnRqeGt4aXVyIiwicm9sZSI6ImFub24iLCJpYXQiOjE3OTQ0NzE4NDYsImV4cCI6MjExMDA0Nzg0Nn0.wX9ZAQaYo0Zj76KBoRM4mDNRJsF2VgD5kjhvwjYV_7c';

const FUNCTIONS = `${SUPABASE_URL}/functions/v1`;

export const HOST_STORE_KEY = "hostAccount";

export type HostAccount = {
  hostId: string;
  hostSecret: string;
  googleEmail?: string | null;
  googleConnected: boolean;
};

export type RemoteDriveVideo = {
  guestId: string;
  fileId: string;
  mime: string | null;
  size: number | null;
  completedAt: string;
};

async function fn<T>(name: string, opts: {
  method?: string;
  body?: unknown;
  hostSecret?: string;
  token?: string;
} = {}): Promise<T> {
  const headers: Record<string, string> = {
    apikey: SUPABASE_ANON_KEY,
    Authorization: `Bearer ${SUPABASE_ANON_KEY}`,
    "Content-Type": "application/json",
  };
  if (opts.hostSecret) headers["x-host-key"] = opts.hostSecret;
  if (opts.token) headers["x-upload-token"] = opts.token;
  let res: Response;
  try {
    res = await fetch(`${FUNCTIONS}/${name}`, {
      method: opts.method ?? "POST",
      headers,
      body: opts.body === undefined ? undefined : JSON.stringify(opts.body),
    });
  } catch {
    const err = new Error("서버에 연결하지 못했습니다. 네트워크를 확인하고 잠시 후 다시 시도해 주세요.") as Error & { status?: number; code?: string };
    err.code = "server_unreachable";
    throw err;
  }
  const data = await res.json().catch(() => ({}));
  if (!res.ok || data.ok === false) {
    const err = new Error(data.error || `요청에 실패했습니다. (${res.status})`) as Error & { status?: number; code?: string };
    err.status = res.status;
    err.code = data.code;
    throw err;
  }
  return data as T;
}

export async function bootstrapHost(existing?: HostAccount | null): Promise<HostAccount> {
  const data = await fn<{
    hostId: string;
    hostSecret?: string;
    reused: boolean;
    googleConnected: boolean;
    googleEmail: string | null;
  }>("host-bootstrap", {
    body: existing ? { hostId: existing.hostId, hostSecret: existing.hostSecret } : {},
  });
  return {
    hostId: data.hostId,
    hostSecret: data.hostSecret ?? existing!.hostSecret,
    googleConnected: data.googleConnected,
    googleEmail: data.googleEmail,
  };
}

export async function getDriveStatus(hostSecret: string) {
  return fn<{
    googleConnected: boolean;
    googleEmail: string | null;
    googleConfigured: boolean;
    oauthRedirectUri: string | null;
  }>("drive-status", { method: "POST", hostSecret, body: {} });
}

export async function startGoogleOAuth(hostSecret: string, returnPath: string, fromApp = false) {
  return fn<{ url: string }>("google-oauth-start", {
    hostSecret,
    body: fromApp ? { returnPath, client: "app" } : { returnPath },
  });
}

export async function registerEvent(
  hostSecret: string,
  event: { id: string; date: string; name?: string },
) {
  return fn<{ eventId: string; folderReady: boolean; googleConnected: boolean }>("event-register", {
    hostSecret,
    body: { eventId: event.id, eventDate: event.date, folderLabel: event.name },
  });
}

export async function issueUploadToken(hostSecret: string, eventId: string, guestId: string) {
  return fn<{ token: string; uploadUrl: string; expiresAt: string }>("token-issue", {
    hostSecret,
    body: { eventId, guestId },
  });
}

export async function initGuestUpload(token: string, mime: string, size: number) {
  return fn<{ sessionUrl: string; origin: string; maxBytes: number }>("upload-init", {
    token,
    body: { token, mime, size },
  });
}

export async function completeGuestUpload(token: string, fileId: string) {
  return fn<{ fileId: string; already?: boolean }>("upload-complete", {
    body: { token, fileId },
  });
}

export async function listEventVideos(hostSecret: string, eventId: string) {
  const data = await fn<{ videos: RemoteDriveVideo[] }>("event-videos", {
    hostSecret,
    body: { eventId },
  });
  return data.videos ?? [];
}

export async function getVideoMediaUrl(hostSecret: string, eventId: string, guestId: string) {
  return fn<{ mediaUrl: string; mime: string | null; fileId: string }>("video-ticket", {
    hostSecret,
    body: { eventId, guestId },
  });
}

export async function getPassStatus(hostSecret: string, eventId: string) {
  return fn<{ required: boolean; entitled: boolean; productId: string }>("pass-status", {
    hostSecret,
    body: { eventId },
  });
}

export async function verifyVideoPass(hostSecret: string, eventId: string, purchaseToken: string, productId: string) {
  return fn<{ entitled: boolean; consumed: boolean; already?: boolean }>("pass-verify", {
    hostSecret,
    body: { eventId, purchaseToken, productId },
  });
}

export async function disconnectDrive(hostSecret: string) {
  return fn<Record<string, never>>("drive-disconnect", { hostSecret, body: {} });
}

/** Upload a blob to a Google Drive resumable session URL. Returns the created file id if present. */
/** Drop codec parameters: "video/webm;codecs=vp9,opus" -> "video/webm". Keeps init, PUT and Drive in agreement. */
export function baseMime(mime: string | undefined | null, fallback = "video/webm"): string {
  const base = (mime || "").split(";")[0].trim().toLowerCase();
  return base.startsWith("video/") ? base : fallback;
}

export class DriveUploadError extends Error {
  kind: "network" | "http";
  status: number;
  constructor(message: string, kind: "network" | "http", status = 0) {
    super(message);
    this.kind = kind;
    this.status = status;
  }
}

/**
 * Sends the whole file to the Drive resumable session with ONE request (files are capped at 150 MB).
 * Chunked 308 replies from the session URL are awkward for browsers (cross-origin, no Location),
 * and a single PUT also gives reliable progress via XHR.
 */
export async function putResumable(sessionUrl: string, blob: Blob, onProgress?: (pct: number) => void): Promise<string> {
  const type = baseMime(blob.type);
  return await new Promise<string>((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open("PUT", sessionUrl);
    xhr.setRequestHeader("Content-Type", type);
    xhr.upload.onprogress = (e) => {
      if (e.lengthComputable && e.total > 0) onProgress?.(Math.min(99, Math.round((e.loaded / e.total) * 100)));
    };
    xhr.onerror = () => reject(new DriveUploadError("드라이브로 영상을 보내지 못했습니다. 네트워크 연결을 확인해 주세요.", "network"));
    xhr.ontimeout = () => reject(new DriveUploadError("드라이브 전송 시간이 초과되었습니다. 네트워크 연결을 확인해 주세요.", "network"));
    xhr.onload = () => {
      if (xhr.status >= 200 && xhr.status < 300) {
        let id = "";
        try { id = (JSON.parse(xhr.responseText) as { id?: string }).id || ""; } catch { /* empty */ }
        if (!id) {
          reject(new DriveUploadError("드라이브가 파일 아이디를 돌려주지 않았습니다.", "http", xhr.status));
          return;
        }
        onProgress?.(100);
        resolve(id);
        return;
      }
      const hint = xhr.status === 401 || xhr.status === 403
        ? "드라이브 업로드 권한이 거부되었습니다."
        : xhr.status === 404 || xhr.status === 410
          ? "업로드 세션이 만료되었습니다."
          : "드라이브 업로드에 실패했습니다.";
      reject(new DriveUploadError(`${hint} (${xhr.status})`, "http", xhr.status));
    };
    xhr.timeout = 10 * 60 * 1000;
    xhr.send(blob);
  });
}
