export function makeId(prefix = 'n'): string {
  return `${prefix}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;
}

export function formatExactDate(epochMs: number, use24h = false): string {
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
  }).format(date);
}

// Ultra-compact numeric date + localized time without month word or year (e.g. "8/27 · 1:24 PM")
export function formatCompactDate(epochMs: number, use24h = false): string {
  if (!Number.isFinite(epochMs) || epochMs <= 0) return '';
  const date = new Date(epochMs);
  if (Number.isNaN(date.getTime())) return '';
  const dayMonth = new Intl.DateTimeFormat(undefined, {
    month: 'numeric',
    day: 'numeric',
  }).format(date);
  const time = new Intl.DateTimeFormat(undefined, {
    hour: 'numeric',
    minute: '2-digit',
    hour12: !use24h,
  }).format(date);
  return `${dayMonth} · ${time}`;
}

export function formatShortDate(epochMs: number): string {
  if (!Number.isFinite(epochMs) || epochMs <= 0) return '';
  const date = new Date(epochMs);
  if (Number.isNaN(date.getTime())) return '';
  return date.toISOString().slice(0, 10);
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
  try {
    const pathname = new URL(url).pathname.toLowerCase();
    for (const ext of ['.mp4', '.webm', '.jpg', '.jpeg', '.png', '.webp', '.m4a', '.mp3', '.zip']) {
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
