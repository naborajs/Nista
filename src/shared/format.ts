export function makeId(prefix = 'n'): string {
  return `${prefix}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;
}

// Read the currently logged-in Instagram account ID (ds_user_id cookie is readable in content scripts).
export function getActiveIgUserIdFromCookie(): string | undefined {
  if (typeof document === 'undefined') return undefined;
  const m = document.cookie.match(/(?:^|;\s*)ds_user_id=([^;]+)/);
  return m?.[1] ? decodeURIComponent(m[1]).trim() : undefined;
}

function resolveTimeZone(timeZone?: string): string | undefined {
  if (!timeZone || timeZone === 'auto') return undefined;
  try {
    new Intl.DateTimeFormat(undefined, { timeZone });
    return timeZone;
  } catch {
    return undefined;
  }
}

export function formatExactDate(epochMs: number, use24h = false, timeZone?: string): string {
  if (!Number.isFinite(epochMs) || epochMs <= 0) return '';
  const date = new Date(epochMs);
  if (Number.isNaN(date.getTime())) return '';
  return new Intl.DateTimeFormat(undefined, {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    hour12: !use24h,
    timeZone: resolveTimeZone(timeZone),
  }).format(date);
}

// Ultra-compact numeric date + localized time without month word or year (e.g. "8/27 · 1:24 PM")
export function formatCompactDate(epochMs: number, use24h = false, timeZone?: string): string {
  if (!Number.isFinite(epochMs) || epochMs <= 0) return '';
  const date = new Date(epochMs);
  if (Number.isNaN(date.getTime())) return '';
  const tz = resolveTimeZone(timeZone);
  const dayMonth = new Intl.DateTimeFormat(undefined, {
    month: 'numeric',
    day: 'numeric',
    timeZone: tz,
  }).format(date);
  const time = new Intl.DateTimeFormat(undefined, {
    hour: 'numeric',
    minute: '2-digit',
    hour12: !use24h,
    timeZone: tz,
  }).format(date);
  return `${dayMonth} · ${time}`;
}

export function formatShortDate(epochMs: number): string {
  if (!Number.isFinite(epochMs) || epochMs <= 0) return '';
  const date = new Date(epochMs);
  if (Number.isNaN(date.getTime())) return '';
  return date.toISOString().slice(0, 10);
}

// Filesystem-safe local timestamp for filenames (e.g. "2026-12-28_20-34-16")
export function formatTimestampForFile(epochMs: number): string {
  if (!Number.isFinite(epochMs) || epochMs <= 0) return formatShortDate(Date.now()) || 'date';
  const d = new Date(epochMs);
  if (Number.isNaN(d.getTime())) return formatShortDate(Date.now()) || 'date';
  const p = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}_${p(d.getHours())}-${p(d.getMinutes())}-${p(d.getSeconds())}`;
}

export type NistaMediaFolderKind =
  | 'Stories'
  | 'Posts'
  | 'Reels'
  | 'Videos'
  | 'Highlights'
  | 'Profiles'
  | 'Audio'
  | 'Pinned';

/**
 * Canonical organized folder path under Downloads/Nista/ (or a user-picked bulk folder):
 *   Nista/Stories/@username/
 *   Nista/Stories/@username/AutoSaved/
 *   Nista/Highlights/@username/<HighlightTitle>/
 *   Nista/Posts/@username/Single/
 *   Nista/Posts/@username/Carousels/<date>_<code>/
 *   Nista/Reels/@username/
 *   Nista/Videos/@username/
 *   Nista/Profiles/@username/
 *   Nista/Audio/@username/
 *   Nista/Pinned/@username/
 */
export function buildStructuredPath(
  kind: NistaMediaFolderKind,
  username?: string,
  sub?: string,
): string {
  const cleanUser = sanitizeFolderName((username || 'instagram').replace(/^@+/, '')) || 'instagram';
  const userSeg = `@${cleanUser}`;
  const cleanSub = sub
    ? sub
        .split('/')
        .map((s) => sanitizeFolderName(s))
        .filter(Boolean)
        .join('/')
    : '';
  return cleanSub ? `${kind}/${userSeg}/${cleanSub}` : `${kind}/${userSeg}`;
}

// Pick the highest-resolution URL from an <img> srcset attribute (handles w & x descriptors and IG CDN URLs).
export function pickBestSrcset(
  srcset?: string | null,
  fallback?: string | null,
): string | undefined {
  const cleanFallback = fallback && fallback.trim() ? fallback.trim() : undefined;
  if (!srcset || !srcset.trim()) return cleanFallback;

  const entries = srcset
    .trim()
    .split(/,\s+(?=https?:\/\/|data:)/i)
    .map((part) => part.trim())
    .filter(Boolean);

  let bestUrl: string | undefined;
  let bestWidth = -1;
  let bestDensity = -1;

  for (const entry of entries) {
    const m = entry.match(/^(\S+)(?:\s+(\d+(?:\.\d+)?)(w|x))?$/i);
    if (!m?.[1]) continue;
    const url = m[1];
    const num = m[2] ? Number.parseFloat(m[2]) : 1;
    const unit = (m[3] || 'x').toLowerCase();
    if (!Number.isFinite(num)) continue;

    if (unit === 'w') {
      if (num > bestWidth) {
        bestWidth = num;
        bestUrl = url;
      }
    } else if (bestWidth < 0 && num > bestDensity) {
      bestDensity = num;
      bestUrl = url;
    }
  }

  return bestUrl || cleanFallback;
}

export function sanitizeFilename(name: string): string {
  return (
    name
      .replace(/[<>:"/\\|?*\x00-\x1f]/g, '_')
      .replace(/\s+/g, '_')
      .replace(/_+/g, '_')
      .replace(/^[._]+|[._]+$/g, '')
      .slice(0, 120) || 'instagram_media'
  );
}

export function sanitizeFolderName(name: string): string {
  return name
    .replace(/[<>:"/\\|?*\x00-\x1f]/g, '')
    .trim()
    .slice(0, 48);
}

export function guessExtension(url: string, kind: 'image' | 'video' | 'audio' | 'zip'): string {
  const allowedByKind: Record<'image' | 'video' | 'audio' | 'zip', string[]> = {
    video: ['.mp4', '.webm', '.mov', '.m4v'],
    image: ['.jpg', '.jpeg', '.png', '.webp'],
    audio: ['.m4a', '.mp3', '.ogg', '.wav'],
    zip: ['.zip'],
  };
  try {
    const pathname = new URL(url).pathname.toLowerCase();
    for (const ext of allowedByKind[kind]) {
      if (pathname.endsWith(ext)) return ext.slice(1);
    }
  } catch {
    // ignore invalid URL
  }
  switch (kind) {
    case 'video':
      return 'mp4';
    case 'audio':
      return 'm4a';
    case 'zip':
      return 'zip';
    default:
      return 'jpg';
  }
}

export function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 B';
  const units = ['B', 'KB', 'MB', 'GB'];
  let value = bytes;
  let idx = 0;
  while (value >= 1024 && idx < units.length - 1) {
    value /= 1024;
    idx += 1;
  }
  return `${value.toFixed(value >= 10 || idx === 0 ? 0 : 1)} ${units[idx]}`;
}

export function timeAgoShort(epochMs: number): string {
  const diff = Math.max(0, Date.now() - epochMs);
  const sec = Math.floor(diff / 1000);
  if (sec < 60) return `${sec}s ago`;
  const min = Math.floor(sec / 60);
  if (min < 60) return `${min}m ago`;
  const hr = Math.floor(min / 60);
  if (hr < 24) return `${hr}h ago`;
  const days = Math.floor(hr / 24);
  return `${days}d ago`;
}

export function extractShortcodeFromPath(pathname: string): string | undefined {
  const m = pathname.match(/\/(?:p|reel|reels|tv)\/([A-Za-z0-9_-]+)/);
  return m?.[1];
}

export function extractThreadIdFromPath(pathname: string): string | undefined {
  const m = pathname.match(/\/direct\/t\/([0-9]+)/);
  return m?.[1];
}

export function extractUsernameFromPath(pathname: string): string | undefined {
  const m = pathname.match(/^\/([A-Za-z0-9._]+)\/?$/);
  const seg = m?.[1];
  if (!seg) return undefined;
  const reserved = new Set([
    'explore',
    'reels',
    'reel',
    'direct',
    'stories',
    'accounts',
    'p',
    'tv',
    'notifications',
    'your_activity',
    'archive',
    'saved',
    'live',
  ]);
  return reserved.has(seg.toLowerCase()) ? undefined : seg;
}

export function isInstagramSafeUrl(url: string): boolean {
  try {
    const u = new URL(url);
    return u.protocol === 'https:' || u.protocol === 'http:' || u.protocol === 'blob:';
  } catch {
    return false;
  }
}
