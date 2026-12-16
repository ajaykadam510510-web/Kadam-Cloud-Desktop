import path from 'node:path';

const WINDOWS_RESERVED_NAMES = new Set([
  'CON',
  'PRN',
  'AUX',
  'NUL',
  'COM1',
  'COM2',
  'COM3',
  'COM4',
  'COM5',
  'COM6',
  'COM7',
  'COM8',
  'COM9',
  'LPT1',
  'LPT2',
  'LPT3',
  'LPT4',
  'LPT5',
  'LPT6',
  'LPT7',
  'LPT8',
  'LPT9',
]);

export function isSafeExternalUrl(rawUrl: string): boolean {
  if (typeof rawUrl !== 'string' || !rawUrl.trim()) return false;
  try {
    const parsed = new URL(rawUrl.trim());
    return parsed.protocol === 'https:' || parsed.protocol === 'http:';
  } catch {
    return false;
  }
}

export function isAllowedBackendOrigin(
  rawUrl: string,
  allowHttpLocalhost = true,
  extraAllowedHosts: string[] = []
): boolean {
  if (typeof rawUrl !== 'string' || !rawUrl.trim()) return false;
  try {
    const parsed = new URL(rawUrl.trim());
    if (parsed.username || parsed.password) return false;
    const host = parsed.hostname.toLowerCase();
    if (!host) return false;

    if (parsed.protocol === 'https:') {
      if (
        host === 'kadam-cloud.onrender.com' ||
        host.endsWith('.supabase.co') ||
        host.endsWith('.supabase.in') ||
        extraAllowedHosts.some((allowed) => allowed.toLowerCase() === host)
      ) {
        return true;
      }
      return false;
    }
    if (
      allowHttpLocalhost &&
      parsed.protocol === 'http:' &&
      (host === 'localhost' || host === '127.0.0.1')
    ) {
      return true;
    }
    return false;
  } catch {
    return false;
  }
}

export function isAllowedApiPath(apiPath: string): boolean {
  if (typeof apiPath !== 'string') return false;
  const trimmed = apiPath.trim();
  if (!trimmed.startsWith('/api/')) return false;
  if (trimmed.startsWith('//')) return false;
  if (/[\r\n\0]/.test(trimmed)) return false;
  // Block path traversal segments like /api/../
  const pathOnly = trimmed.split('?')[0].split('#')[0];
  const segments = pathOnly.split('/');
  if (segments.some((seg) => seg === '..' || seg === '.')) return false;
  return trimmed.length <= 2048;
}

export function isAllowedDownloadUrl(
  rawUrl: string,
  allowedBackendUrl?: string,
  isDev = false
): boolean {
  if (typeof rawUrl !== 'string' || !rawUrl.trim()) return false;
  try {
    const parsed = new URL(rawUrl.trim());
    const host = parsed.hostname.toLowerCase();

    if (parsed.protocol === 'https:') {
      if (host.endsWith('.supabase.co') || host.endsWith('.supabase.in')) {
        return true;
      }
      if (allowedBackendUrl) {
        try {
          const backendHost = new URL(allowedBackendUrl).hostname.toLowerCase();
          if (host === backendHost) return true;
        } catch {
          // ignore
        }
      }
      return false;
    }

    if (
      isDev &&
      parsed.protocol === 'http:' &&
      (host === 'localhost' || host === '127.0.0.1')
    ) {
      return true;
    }

    return false;
  } catch {
    return false;
  }
}

export function sanitizeLocalFilename(rawName: string, fallback = 'download'): string {
  if (typeof rawName !== 'string') return fallback;
  const base = path.basename(rawName.trim());
  // eslint-disable-next-line no-control-regex
  let cleaned = base.replace(/[<>:"/\\|?*\x00-\x1f]/g, '_').replace(/^\.+/, '');
  cleaned = cleaned.replace(/[. ]+$/, '');
  if (!cleaned) cleaned = fallback;

  const stem = cleaned.split('.')[0]?.toUpperCase() || '';
  if (WINDOWS_RESERVED_NAMES.has(stem)) {
    cleaned = `_${cleaned}`;
  }
  return cleaned.slice(0, 200);
}

export function isPathInsideBase(targetPath: string, baseDir: string): boolean {
  if (typeof targetPath !== 'string' || typeof baseDir !== 'string') return false;
  if (!targetPath.trim() || !baseDir.trim()) return false;
  const resolvedBase = path.resolve(baseDir);
  const resolvedTarget = path.resolve(targetPath);
  if (process.platform === 'win32') {
    const baseLower = resolvedBase.toLowerCase();
    const targetLower = resolvedTarget.toLowerCase();
    const normalizedBase = baseLower.endsWith(path.sep) ? baseLower : baseLower + path.sep;
    return targetLower === baseLower || targetLower.startsWith(normalizedBase);
  }
  const normalizedBase = resolvedBase.endsWith(path.sep) ? resolvedBase : resolvedBase + path.sep;
  return resolvedTarget === resolvedBase || resolvedTarget.startsWith(normalizedBase);
}

export function isSafeLocalSyncDirectory(dirPath: string): { valid: boolean; reason?: string } {
  if (typeof dirPath !== 'string' || !dirPath.trim()) {
    return { valid: false, reason: 'Please select a valid local folder.' };
  }
  const trimmed = dirPath.trim();
  const isWindowsDrivePath = /^[a-zA-Z]:[\\/]/.test(trimmed);
  const resolved = isWindowsDrivePath
    ? path.win32.resolve(trimmed)
    : path.resolve(trimmed);
  const parsed = isWindowsDrivePath
    ? path.win32.parse(resolved)
    : path.parse(resolved);
  // Reject filesystem roots like "/" or "C:\"
  if (resolved === parsed.root) {
    return { valid: false, reason: 'Cannot sync an entire drive root. Choose a subfolder instead.' };
  }

  const normalizedLower = resolved.replace(/\\/g, '/').toLowerCase();
  const forbiddenPrefixes = [
    '/windows',
    '/program files',
    '/program files (x86)',
    '/programdata',
    '/system',
    '/usr',
    '/bin',
    '/sbin',
    '/etc',
    '/var',
    '/proc',
    '/sys',
    '/dev',
  ];

  const driveStripped = normalizedLower.replace(/^[a-z]:/, '');
  for (const prefix of forbiddenPrefixes) {
    if (driveStripped === prefix || driveStripped.startsWith(`${prefix}/`)) {
      return {
        valid: false,
        reason: 'System folders cannot be linked for cloud sync. Choose a user folder.',
      };
    }
  }

  return { valid: true };
}

export function isAllowedRendererSender(
  senderUrl: string,
  allowedDevOrigin?: string,
  allowedFileBaseDir?: string
): boolean {
  if (typeof senderUrl !== 'string' || !senderUrl.trim()) return false;
  try {
    const parsed = new URL(senderUrl);
    if (allowedDevOrigin) {
      const devParsed = new URL(allowedDevOrigin);
      if (parsed.origin === devParsed.origin) {
        return true;
      }
    }
    if (parsed.protocol === 'file:') {
      if (!allowedFileBaseDir) return true;
      // Convert file:// URL pathname cleanly
      let filePath = decodeURIComponent(parsed.pathname);
      if (process.platform === 'win32' && /^\/[a-zA-Z]:/.test(filePath)) {
        filePath = filePath.slice(1);
      }
      return isPathInsideBase(filePath, allowedFileBaseDir);
    }
    return false;
  } catch {
    return false;
  }
}
