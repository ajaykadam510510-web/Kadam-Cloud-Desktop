import { PickedDesktopFile } from '../types/desktop';

export function isDesktopApp(): boolean {
  return Boolean(typeof window !== 'undefined' && window.kadamDesktop?.isElectron);
}

export function isPackagedDesktopFileProtocol(): boolean {
  return Boolean(
    typeof window !== 'undefined' &&
      window.kadamDesktop?.isElectron &&
      window.location?.protocol === 'file:'
  );
}

export async function apiFetch(input: string, init?: RequestInit): Promise<Response> {
  if (
    typeof window !== 'undefined' &&
    window.kadamDesktop?.apiRequest &&
    window.location?.protocol === 'file:' &&
    input.startsWith('/api/')
  ) {
    const headerRecord: Record<string, string> = {};
    if (init?.headers) {
      if (init.headers instanceof Headers) {
        init.headers.forEach((v, k) => {
          headerRecord[k] = v;
        });
      } else if (Array.isArray(init.headers)) {
        for (const [k, v] of init.headers) {
          headerRecord[k] = v;
        }
      } else {
        Object.assign(headerRecord, init.headers);
      }
    }

    const res = await window.kadamDesktop.apiRequest({
      path: input,
      method: init?.method || 'GET',
      headers: headerRecord,
      body: typeof init?.body === 'string' ? init.body : undefined,
    });

    return new Response(res.body, {
      status: res.status,
      headers: { 'Content-Type': 'application/json' },
    });
  }

  return fetch(input, init);
}

async function hydratePickedFile(item: PickedDesktopFile): Promise<File> {
  const api = window.kadamDesktop;
  if (!api) {
    throw new Error('Desktop file bridge is unavailable.');
  }

  const chunkSize = 8 * 1024 * 1024;
  const parts: BlobPart[] = [];
  let offset = 0;

  try {
    if (item.size === 0) {
      return new File([], item.name, {
        type: item.mimeType || 'application/octet-stream',
        lastModified: item.lastModified || Date.now(),
      });
    }

    while (offset < item.size) {
      const slice = await api.readAuthorizedFileSlice(
        item.token,
        offset,
        Math.min(chunkSize, item.size - offset)
      );
      if (!slice || slice.byteLength === 0) break;
      const copy = new Uint8Array(slice.byteLength);
      copy.set(slice);
      parts.push(copy);
      offset += slice.byteLength;
    }

    return new File(parts, item.name, {
      type: item.mimeType || 'application/octet-stream',
      lastModified: item.lastModified || Date.now(),
    });
  } finally {
    await api.releaseAuthorizedFile(item.token).catch(() => {});
  }
}

export async function pickDesktopFilesAsWebFiles(): Promise<File[] | null> {
  if (!isDesktopApp() || !window.kadamDesktop) return null;
  const picked = await window.kadamDesktop.pickFiles();
  if (picked.cancelled || picked.files.length === 0) {
    return [];
  }

  const result: File[] = [];
  for (const item of picked.files) {
    const webFile = await hydratePickedFile(item);
    result.push(webFile);
  }
  return result;
}

export async function sendDesktopNotification(
  title: string,
  body: string,
  enabled = true
): Promise<void> {
  if (!enabled) return;
  if (typeof window === 'undefined') return;

  if (window.kadamDesktop?.notify) {
    await window.kadamDesktop.notify({ title, body }).catch(() => {});
    return;
  }

  if ('Notification' in window && Notification.permission === 'granted') {
    try {
      new Notification(title, { body });
    } catch {
      // ignore browser notification failures
    }
  }
}

export function setDesktopTaskbarProgress(progress: number): void {
  if (typeof window !== 'undefined' && window.kadamDesktop?.setTaskbarProgress) {
    void window.kadamDesktop.setTaskbarProgress(progress).catch(() => {});
  }
}

export async function openExternalUrl(url: string): Promise<void> {
  if (typeof window !== 'undefined' && window.kadamDesktop?.openExternal) {
    await window.kadamDesktop.openExternal(url);
    return;
  }
  window.open(url, '_blank', 'noopener,noreferrer');
}
