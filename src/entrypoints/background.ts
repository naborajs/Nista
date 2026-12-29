import JSZip from 'jszip';
import { syncDnrRules } from '../ghost/dnr-rules';
import {
  clearDownloadLog,
  deleteDownloadLogByIds,
  deleteScheduledDm,
  deleteScheduledStory,
  getDownloadCount,
  getDownloadLog,
  getScheduledDm,
  getScheduledStory,
  listScheduledDms,
  listScheduledStories,
  logDownload,
  markStoryAutoSaved,
  saveScheduledDm,
  saveScheduledStory,
} from '../storage/db';
import {
  clearAutoSaveHistory,
  getAutoSaveOverview,
  getStoryGqlTemplate,
  handlePassiveAutoSaveStory,
  needsImmediateAutoSaveRecheck,
  runAutoSaveCheck,
  saveStoryGqlTemplate,
  saveWwwClaim,
  updateAutoSaveAccountStatus,
} from '../storage/autosave-store';
import {
  autoCaptureCurrentProfile,
  beginAddAccountFlow,
  deleteProfile,
  getActiveUserId,
  isCookieSwitchInProgress,
  listProfiles,
  logoutCurrentSession,
  saveCurrentProfile,
  switchToProfile,
  updateProfileMeta,
} from '../storage/cookie-vault';
import { loadSettings, saveSettingsPatch, watchSettings } from '../storage/settings';
import { sendAnonymousHeartbeatIfDue } from '../shared/telemetry';
import { makeId, sanitizeFilename, sanitizeFolderName } from '../shared/format';
import type {
  AutoSaveMetaItem,
  BatchDownloadItem,
  BgMessage,
  DownloadLogEntry,
  DownloadRequest,
  ScheduledDmRecord,
  ScheduledStoryRecord,
} from '../shared/types';

const DM_ALARM_PREFIX = 'nista_dm_sched_';
const AUTOSAVE_ALARM_NAME = 'nista_autosave_poll';

// Only log a download to Vault AFTER Chrome confirms state === 'complete'
// (cancelled/interrupted downloads are dropped and never appear in Vault).
const pendingDownloads = new Map<
  number,
  Omit<DownloadLogEntry, 'id' | 'at'> & {
    autoSave?: AutoSaveMetaItem;
    autoSaveItems?: AutoSaveMetaItem[];
  }
>();

function notifyIgTabs(msg: Record<string, unknown>): void {
  chrome.tabs
    ?.query({ url: 'https://www.instagram.com/*' })
    .then((tabs) => {
      for (const tab of tabs) {
        if (typeof tab.id === 'number') {
          chrome.tabs.sendMessage(tab.id, msg).catch(() => {});
        }
      }
    })
    .catch(() => {});
}

async function blobToDataUrl(blob: Blob): Promise<string> {
  const buffer = await blob.arrayBuffer();
  const bytes = new Uint8Array(buffer);
  let binary = '';
  const chunkSize = 0x8000;
  for (let i = 0; i < bytes.length; i += chunkSize) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunkSize));
  }
  return `data:${blob.type || 'application/octet-stream'};base64,${btoa(binary)}`;
}

async function fetchAsDataUrl(url: string): Promise<string> {
  if (!/^https?:\/\//i.test(url)) {
    throw new Error('Unsupported URL scheme for media fetch.');
  }
  const resp = await fetch(url, { credentials: 'omit' });
  if (!resp.ok) throw new Error(`HTTP ${resp.status} while fetching media`);
  const blob = await resp.blob();
  if (blob.size === 0) throw new Error('Empty media response (0 bytes)');
  return blobToDataUrl(blob);
}

function buildDownloadPath(filename: string, category?: string): string {
  const cleanFile = sanitizeFilename(filename);
  const extMatch = filename.match(/\.([a-z0-9]{2,5})$/i);
  const ext = extMatch?.[1];
  const baseName = extMatch ? sanitizeFilename(filename.slice(0, -extMatch[0].length)) : cleanFile;
  const finalName = ext ? `${baseName}.${ext.toLowerCase()}` : cleanFile;
  const folder = category
    ? category
        .split('/')
        .map((seg) => sanitizeFolderName(seg))
        .filter(Boolean)
        .join('/')
    : '';
  return folder ? `Nista/${folder}/${finalName}` : `Nista/${finalName}`;
}

async function handleSingleDownload(
  payload: DownloadRequest,
  extraAutoSaveItems?: AutoSaveMetaItem[],
): Promise<{ ok: boolean; path?: string; error?: string }> {
  if (!/^(?:https?|data|blob):/i.test(payload.url)) {
    return { ok: false, error: 'Blocked unsupported download URL scheme.' };
  }
  const targetPath = buildDownloadPath(payload.filename, payload.category);
  const ownerUserId = await getActiveUserId().catch(() => undefined);
  const downloadId = await chrome.downloads.download({
    url: payload.url,
    filename: targetPath,
    saveAs: false,
    conflictAction: 'uniquify',
  });
  pendingDownloads.set(downloadId, {
    filename: targetPath,
    category: payload.category || 'Default',
    reason: payload.reason,
    mediaType: payload.mediaType,
    sourceUrl: payload.isDataUrl ? undefined : payload.url,
    username: payload.username,
    ownerUserId,
    autoSave: payload.autoSave,
    autoSaveItems: extraAutoSaveItems,
  });
  return { ok: true, path: targetPath };
}

async function handleBatchDownload(
  items: BatchDownloadItem[],
  category?: string,
  reason?: string,
  username?: string,
  asZip?: boolean,
  zipName?: string,
  autoSaveItems?: AutoSaveMetaItem[],
): Promise<{ ok: boolean; count: number; error?: string }> {
  if (!items.length) return { ok: false, count: 0, error: 'No media items found' };

  if (asZip) {
    const zip = new JSZip();
    const addedAutoSave: AutoSaveMetaItem[] = [];
    let addedFiles = 0;
    let lastError: string | undefined;
    for (let i = 0; i < items.length; i += 1) {
      const item = items[i]!;
      try {
        const resp = await fetch(item.url, { credentials: 'omit' });
        if (!resp.ok) {
          lastError = `HTTP ${resp.status}`;
          continue;
        }
        const buf = await resp.arrayBuffer();
        if (buf.byteLength === 0) {
          lastError = 'Empty media response (0 bytes)';
          continue;
        }
        const safeSub = item.subfolder
          ? item.subfolder
              .split('/')
              .map((seg) => sanitizeFolderName(seg))
              .filter(Boolean)
              .join('/')
          : '';
        const extMatch = item.filename.match(/\.([a-z0-9]{2,5})$/i);
        const cleanEntryName = extMatch
          ? `${sanitizeFilename(item.filename.slice(0, -extMatch[0].length))}.${extMatch[1]!.toLowerCase()}`
          : sanitizeFilename(item.filename);
        const entryPath = safeSub ? `${safeSub}/${cleanEntryName}` : cleanEntryName;
        zip.file(entryPath, buf);
        addedFiles += 1;
        if (autoSaveItems?.[i]) addedAutoSave.push(autoSaveItems[i]!);
      } catch (err) {
        lastError = err instanceof Error ? err.message : String(err);
      }
    }
    if (addedFiles === 0) {
      return {
        ok: false,
        count: 0,
        error: lastError
          ? `Could not fetch any media files to zip (${lastError}).`
          : 'Could not fetch any media files to zip.',
      };
    }
    const zipBlob = await zip.generateAsync({ type: 'blob' });
    const dataUrl = await blobToDataUrl(zipBlob);
    const targetName = zipName || `${username || 'instagram'}_carousel_${Date.now()}.zip`;
    await handleSingleDownload(
      {
        url: dataUrl,
        filename: targetName,
        category,
        reason,
        mediaType: 'zip',
        username,
        isDataUrl: true,
      },
      addedAutoSave.length ? addedAutoSave : undefined,
    );
    return { ok: true, count: addedFiles };
  }

  let saved = 0;
  for (let i = 0; i < items.length; i += 1) {
    const item = items[i]!;
    try {
      const safeSub = item.subfolder
        ? item.subfolder
            .split('/')
            .map((seg) => sanitizeFolderName(seg))
            .filter(Boolean)
            .join('/')
        : '';
      const itemCategory = safeSub
        ? category
          ? `${category}/${safeSub}`
          : safeSub
        : category;
      await handleSingleDownload({
        url: item.url,
        filename: item.filename,
        category: itemCategory,
        reason,
        mediaType: item.kind,
        username,
        autoSave: autoSaveItems?.[i],
      });
      saved += 1;
    } catch {
      // continue saving remaining slides
    }
  }
  return { ok: saved > 0, count: saved };
}

let lastBadgeBlocked = 0;
let lastBadgeGhost = true;

function isInstagramTabUrl(url?: string): boolean {
  if (!url) return false;
  try {
    const u = new URL(url);
    return u.hostname === 'www.instagram.com' || u.hostname === 'instagram.com';
  } catch {
    return false;
  }
}

function buildToolbarIconData(size: number, active: boolean): ImageData | null {
  try {
    const canvas = new OffscreenCanvas(size, size);
    const ctx = canvas.getContext('2d');
    if (!ctx) return null;
    ctx.clearRect(0, 0, size, size);
    const tileFill = active ? '#09090b' : '#1f2023';
    // Rounded tile
    const pad = Math.max(1, size * 0.06);
    const r = size * 0.22;
    ctx.fillStyle = tileFill;
    ctx.beginPath();
    ctx.roundRect(pad, pad, size - pad * 2, size - pad * 2, r);
    ctx.fill();
    ctx.strokeStyle = active ? '#3f3f46' : '#323238';
    ctx.lineWidth = Math.max(1, size * 0.06);
    ctx.stroke();
    // Ghost silhouette
    ctx.fillStyle = active ? '#fafafa' : '#6e6e77';
    ctx.beginPath();
    ctx.arc(size / 2, size * 0.44, size * 0.22, Math.PI, 0, false);
    ctx.lineTo(size * 0.72, size * 0.74);
    ctx.lineTo(size * 0.58, size * 0.66);
    ctx.lineTo(size * 0.5, size * 0.74);
    ctx.lineTo(size * 0.42, size * 0.66);
    ctx.lineTo(size * 0.28, size * 0.74);
    ctx.closePath();
    ctx.fill();
    // Eyes
    if (active) {
      ctx.fillStyle = tileFill;
      const eyeR = Math.max(1, size * 0.055);
      ctx.beginPath();
      ctx.arc(size * 0.42, size * 0.45, eyeR, 0, Math.PI * 2);
      ctx.arc(size * 0.58, size * 0.45, eyeR, 0, Math.PI * 2);
      ctx.fill();
    }
    return ctx.getImageData(0, 0, size, size);
  } catch {
    return null;
  }
}

function safeActionCall(p: Promise<unknown> | undefined): void {
  if (p && typeof p.catch === 'function') {
    p.catch(() => {});
  }
}

async function applyToolbarPresenceForUrl(url?: string): Promise<void> {
  if (!chrome.action) return;
  const onIg = isInstagramTabUrl(url);
  // Use in-memory OffscreenCanvas imageData instead of path fetches so Brave/Chrome MV3
  // never throws "Failed to set icon 'icons/icon-16.png': Failed to fetch" on reload or tab switch.
  const d16 = buildToolbarIconData(16, onIg);
  const d32 = buildToolbarIconData(32, onIg);
  if (d16 && d32) {
    safeActionCall(chrome.action.setIcon?.({ imageData: { 16: d16, 32: d32 } }));
  }
  if (onIg) {
    updateBadge(lastBadgeBlocked, lastBadgeGhost, true);
  } else {
    safeActionCall(chrome.action.setBadgeText?.({ text: '' }));
  }
}

function updateBadge(blockedCount: number, ghostEnabled: boolean, onIg = true): void {
  lastBadgeBlocked = blockedCount;
  lastBadgeGhost = ghostEnabled;
  if (!chrome.action) return;
  if (!onIg || !ghostEnabled) {
    safeActionCall(chrome.action.setBadgeText?.({ text: '' }));
    return;
  }
  const text = blockedCount > 0 ? (blockedCount > 99 ? '99+' : String(blockedCount)) : 'ON';
  safeActionCall(chrome.action.setBadgeBackgroundColor?.({ color: '#18181b' }));
  safeActionCall(chrome.action.setBadgeTextColor?.({ color: '#fafafa' }));
  safeActionCall(chrome.action.setBadgeText?.({ text }));
}

let storyBypassTimer: ReturnType<typeof setTimeout> | null = null;
let cookieCaptureTimer: ReturnType<typeof setTimeout> | null = null;

async function fetchActiveIgUserMeta(): Promise<{ username?: string; fullName?: string; avatarUrl?: string }> {
  try {
    const uidCookie = await chrome.cookies.get({ url: 'https://www.instagram.com/', name: 'ds_user_id' });
    const csrfCookie = await chrome.cookies.get({ url: 'https://www.instagram.com/', name: 'csrftoken' });
    if (!uidCookie?.value) return {};
    const headers: Record<string, string> = {
      'x-ig-app-id': '936619743392459',
      'x-requested-with': 'XMLHttpRequest',
    };
    if (csrfCookie?.value) headers['x-csrftoken'] = csrfCookie.value;

    let username: string | undefined;
    let fullName: string | undefined;
    let avatarUrl: string | undefined;

    const r1 = await fetch(`https://www.instagram.com/api/v1/users/${uidCookie.value}/info/`, {
      credentials: 'include',
      headers,
    });
    if (r1.ok) {
      const json = (await r1.json()) as { user?: { username?: string; full_name?: string; profile_pic_url?: string } };
      if (json.user?.username) {
        username = json.user.username;
        fullName = json.user.full_name;
        avatarUrl = json.user.profile_pic_url;
      }
    }

    if (!username || !avatarUrl) {
      const r2 = await fetch('https://www.instagram.com/api/v1/accounts/current_user/?edit=true', {
        credentials: 'include',
        headers,
      });
      if (r2.ok) {
        const json = (await r2.json()) as { user?: { username?: string; full_name?: string; profile_pic_url?: string } };
        if (json.user) {
          username = username || json.user.username;
          fullName = fullName || json.user.full_name;
          avatarUrl = avatarUrl || json.user.profile_pic_url;
        }
      }
    }

    return { username, fullName, avatarUrl };
  } catch {
    // fallback empty
  }
  return {};
}

async function autoCaptureActiveSession(hint?: {
  username?: string;
  fullName?: string;
  avatarUrl?: string;
  source?: 'api' | 'dom';
  expectedUserId?: string;
}) {
  if (isCookieSwitchInProgress()) return null;
  const cookies = await chrome.cookies.getAll({ domain: 'instagram.com' });
  const uidCookie = cookies.find((c) => c.name === 'ds_user_id');
  const sessionCookie = cookies.find((c) => c.name === 'sessionid');
  if (!uidCookie?.value || !sessionCookie?.value) return null;

  const initialUid = uidCookie.value;
  if (hint?.expectedUserId && hint.expectedUserId !== initialUid) return null;

  const existing = (await listProfiles()).find((p) => p.meta.id === initialUid)?.meta;
  const existingName = existing?.username ?? '';
  const hasRealStoredUsername =
    Boolean(existingName) &&
    existingName.toLowerCase() !== 'account' &&
    !/^@?user_[0-9a-z_-]+$/i.test(existingName) &&
    !/^ig_[0-9a-z_-]+$/i.test(existingName);

  const isDomHint = hint?.source === 'dom';
  const needsRemoteMeta =
    !hasRealStoredUsername ||
    !existing?.avatarUrl ||
    (!isDomHint && (!hint?.username || !hint?.avatarUrl));

  const fetched = needsRemoteMeta ? await fetchActiveIgUserMeta() : {};
  if (isCookieSwitchInProgress()) return null;

  const hasApiMeta = Boolean(fetched.username || fetched.avatarUrl || fetched.fullName);
  return autoCaptureCurrentProfile({
    username: fetched.username || hint?.username,
    fullName: fetched.fullName || hint?.fullName,
    avatarUrl: fetched.avatarUrl || hint?.avatarUrl,
    source: hasApiMeta ? 'api' : (hint?.source ?? 'api'),
    expectedUserId: hint?.expectedUserId ?? initialUid,
  });
}

const STORY_ALARM_PREFIX = 'nista_story_';

async function publishStoryPhotoFromDataUrl(
  dataUrl: string,
  caption?: string,
  options?: { closeFriendsOnly?: boolean; linkUrl?: string },
): Promise<{ ok: boolean; error?: string; mediaId?: string }> {
  try {
    const csrfCookie = await chrome.cookies.get({ url: 'https://www.instagram.com/', name: 'csrftoken' });
    if (!csrfCookie?.value) {
      return { ok: false, error: 'Missing csrftoken cookie. Log into Instagram Web first.' };
    }

    const resp = await fetch(dataUrl);
    const blob = await resp.blob();
    const buffer = await blob.arrayBuffer();
    if (buffer.byteLength === 0) {
      return { ok: false, error: 'Story image data is empty (0 bytes).' };
    }
    const uploadId = String(Date.now());
    const uploadName = `fb_uploader_${uploadId}`;
    const ruploadParams = JSON.stringify({
      media_type: 1,
      upload_id: uploadId,
      upload_media_height: 1920,
      upload_media_width: 1080,
    });

    const uploadRes = await fetch(`https://i.instagram.com/rupload_igphoto/${uploadName}`, {
      method: 'POST',
      credentials: 'include',
      headers: {
        'x-csrftoken': csrfCookie.value,
        'x-ig-app-id': '936619743392459',
        'x-instagram-rupload-params': ruploadParams,
        'x-entity-name': uploadName,
        'x-entity-length': String(buffer.byteLength),
        'x-entity-type': blob.type || 'image/jpeg',
        offset: '0',
        'content-type': 'application/octet-stream',
      },
      body: buffer,
    });

    if (!uploadRes.ok) {
      const txt = await uploadRes.text().catch(() => '');
      return {
        ok: false,
        error: `Upload step rejected by Instagram (HTTP ${uploadRes.status}). ${txt.slice(0, 120)}`,
      };
    }

    const body = new URLSearchParams({
      upload_id: uploadId,
      configure_mode: '1',
      source_type: '3',
    });
    if (caption?.trim()) body.set('caption', caption.trim());
    if (options?.closeFriendsOnly) {
      body.set('audience', 'besties');
    }
    if (options?.linkUrl?.trim() && /^https?:\/\//i.test(options.linkUrl.trim())) {
      body.set(
        'story_cta',
        JSON.stringify([{ links: [{ webUri: options.linkUrl.trim() }] }]),
      );
    }

    const cfgRes = await fetch('https://www.instagram.com/api/v1/media/configure_to_story/', {
      method: 'POST',
      credentials: 'include',
      headers: {
        'content-type': 'application/x-www-form-urlencoded',
        'x-csrftoken': csrfCookie.value,
        'x-ig-app-id': '936619743392459',
        'x-requested-with': 'XMLHttpRequest',
      },
      body: body.toString(),
    });

    if (!cfgRes.ok) {
      const txt = await cfgRes.text().catch(() => '');
      return {
        ok: false,
        error: `Story publish rejected by Instagram (HTTP ${cfgRes.status}). You can download the ready 9:16 file from Story Studio instead. ${txt.slice(0, 100)}`,
      };
    }

    const json = (await cfgRes.json()) as {
      status?: string;
      message?: string;
      media?: { id?: string };
    };
    if (json.status === 'fail') {
      return {
        ok: false,
        error: json.message || 'Story publish rejected by Instagram (status=fail).',
      };
    }
    return { ok: true, mediaId: json.media?.id };
  } catch (err) {
    return {
      ok: false,
      error: err instanceof Error ? err.message : 'Story upload failed in browser.',
    };
  }
}

async function runScheduledStoryById(id: string): Promise<{ ok: boolean; error?: string; mediaId?: string }> {
  const rec = await getScheduledStory(id);
  if (!rec) return { ok: false, error: 'Scheduled story not found.' };
  if (rec.status === 'published' || rec.status === 'publishing') {
    return { ok: rec.status === 'published', mediaId: rec.mediaId };
  }

  await saveScheduledStory({ ...rec, status: 'publishing', error: undefined });
  const res = await publishStoryPhotoFromDataUrl(rec.dataUrl, rec.caption, {
    closeFriendsOnly: rec.closeFriendsOnly,
    linkUrl: rec.linkUrl,
  });

  await saveScheduledStory({
    ...rec,
    status: res.ok ? 'published' : 'failed',
    error: res.ok ? undefined : res.error,
    mediaId: res.mediaId,
  });
  await chrome.alarms?.clear(`${STORY_ALARM_PREFIX}${id}`).catch(() => {});
  return res;
}

async function sendScheduledDmDirect(
  threadId: string,
  text: string,
): Promise<{ ok: boolean; error?: string }> {
  try {
    const csrfCookie = await chrome.cookies.get({
      url: 'https://www.instagram.com/',
      name: 'csrftoken',
    });
    const headers: Record<string, string> = {
      accept: '*/*',
      'content-type': 'application/x-www-form-urlencoded',
      'x-ig-app-id': '936619743392459',
      'x-asbd-id': '129477',
      'x-requested-with': 'XMLHttpRequest',
    };
    if (csrfCookie?.value) headers['x-csrftoken'] = csrfCookie.value;

    const clientContext = `${Date.now()}${Math.floor(Math.random() * 1e6)}`;
    const body = new URLSearchParams({
      action: 'send_item',
      thread_ids: JSON.stringify([threadId]),
      client_context: clientContext,
      mutation_token: clientContext,
      offline_threading_id: clientContext,
      text,
    });

    // Direct API send: NEVER emits typing indicator and NEVER marks unread messages as seen!
    const res = await fetch('https://www.instagram.com/api/v1/direct_v2/threads/broadcast/text/', {
      method: 'POST',
      credentials: 'include',
      headers,
      body: body.toString(),
    });
    if (!res.ok) {
      const txt = await res.text().catch(() => '');
      return { ok: false, error: `Instagram returned HTTP ${res.status}. ${txt.slice(0, 90)}` };
    }
    const ct = (res.headers.get('content-type') || '').toLowerCase();
    if (ct.includes('json')) {
      const json = (await res.json().catch(() => null)) as { status?: string; message?: string } | null;
      if (json?.status === 'fail') {
        return { ok: false, error: json.message || 'Instagram rejected the scheduled DM.' };
      }
    }
    return { ok: true };
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : 'Network error sending DM.' };
  }
}

async function runScheduledDmById(id: string): Promise<{ ok: boolean; error?: string }> {
  const rec = await getScheduledDm(id);
  if (!rec) return { ok: false, error: 'Scheduled message not found.' };
  if (rec.status === 'sent' || rec.status === 'sending') {
    return { ok: rec.status === 'sent' };
  }

  const activeUid = await getActiveUserId().catch(() => undefined);
  if (rec.ownerUserId && activeUid && rec.ownerUserId !== activeUid) {
    await saveScheduledDm({
      ...rec,
      status: 'pending',
      error: 'Waiting for original account to be active.',
    });
    return { ok: false, error: 'Switch back to the original account to send this scheduled DM.' };
  }

  await saveScheduledDm({ ...rec, status: 'sending', error: undefined });
  const res = await sendScheduledDmDirect(rec.threadId, rec.text);
  await saveScheduledDm({
    ...rec,
    status: res.ok ? 'sent' : 'failed',
    error: res.ok ? undefined : res.error,
  });
  await chrome.alarms?.clear(`${DM_ALARM_PREFIX}${id}`).catch(() => {});
  return res;
}

async function reconcileScheduledDms(): Promise<void> {
  const rows = await listScheduledDms().catch(() => [] as ScheduledDmRecord[]);
  const now = Date.now();
  for (const rec of rows) {
    if (rec.status !== 'pending') continue;
    if (rec.scheduledAt <= now) {
      void runScheduledDmById(rec.id);
    } else if (chrome.alarms) {
      chrome.alarms.create(`${DM_ALARM_PREFIX}${rec.id}`, { when: rec.scheduledAt });
    }
  }
}

async function reconcileScheduledStories(): Promise<void> {
  const rows = await listScheduledStories().catch(() => [] as ScheduledStoryRecord[]);
  const now = Date.now();
  for (const rec of rows) {
    if (rec.status !== 'pending') continue;
    if (rec.scheduledAt <= now) {
      void runScheduledStoryById(rec.id);
    } else if (chrome.alarms) {
      chrome.alarms.create(`${STORY_ALARM_PREFIX}${rec.id}`, { when: rec.scheduledAt });
    }
  }
}

export default defineBackground(() => {
  let lastTabTriggeredAutoSaveAt = 0;
  const TAB_AUTOSAVE_DEBOUNCE_MS = 45_000;

  async function trySilentFolderWrite(
    req: DownloadRequest,
  ): Promise<{ ok: boolean; path?: string; reason?: 'no_folder' | 'no_permission' | 'error'; error?: string }> {
    let sawNoPermission = false;
    let lastError: string | undefined;
    try {
      const tabs = await chrome.tabs.query({ url: 'https://www.instagram.com/*' });
      const sorted = [...tabs].sort((a, b) => Number(Boolean(b.active)) - Number(Boolean(a.active)));
      for (const tab of sorted) {
        if (typeof tab.id !== 'number') continue;
        try {
          const res = (await chrome.tabs.sendMessage(tab.id, {
            type: 'NISTA_WRITE_AUTOSAVE_TO_FOLDER',
            item: {
              url: req.url,
              filename: req.filename,
              category: req.category || 'Stories',
              kind: req.mediaType === 'zip' ? 'video' : req.mediaType,
              reason: req.reason,
              username: req.username,
            },
          })) as { ok?: boolean; path?: string; reason?: 'no_folder' | 'no_permission' | 'error'; error?: string } | undefined;
          if (!res) continue;
          if (res.ok) {
            if (req.autoSave) {
              const storyId = String(req.autoSave.storyId).split('_')[0] || req.autoSave.storyId;
              await markStoryAutoSaved({
                storyId,
                username: req.autoSave.username,
                mediaType: req.autoSave.mediaType,
                savedAt: Date.now(),
              });
              notifyIgTabs({ type: 'NISTA_AUTOSAVE_UPDATED' });
            }
            return { ok: true, path: res.path };
          }
          if (res.reason === 'no_permission') {
            sawNoPermission = true;
            lastError = res.error;
            break;
          }
          if (res.reason === 'no_folder') {
            return { ok: false, reason: 'no_folder', error: res.error };
          }
          if (res.reason === 'error') {
            return { ok: false, reason: 'error', error: res.error || 'Folder write failed' };
          }
        } catch {
          // Tab sleeping or not ready; try next
        }
      }
    } catch (err) {
      lastError = err instanceof Error ? err.message : String(err);
    }
    return {
      ok: false,
      reason: sawNoPermission ? 'no_permission' : 'no_folder',
      error: lastError,
    };
  }

  const autoSaveDeps = {
    downloadSingle: async (req: DownloadRequest) => {
      // Prefer silent write to remembered Download Folder (bypasses Brave's Save As dialog!)
      const silent = await trySilentFolderWrite(req);
      if (silent.ok) return { ok: true, confirmed: true, path: silent.path };
      if (silent.reason === 'no_permission') {
        // Folder handle exists, permission expired after browser restart — do NOT spam Save As!
        return {
          ok: false,
          needsFolderPermission: true,
          error: silent.error || 'Download folder permission expired after restart.',
        };
      }
      if (silent.reason === 'error') {
        return {
          ok: false,
          error: silent.error || 'Could not write auto-saved story to folder.',
        };
      }
      const dlRes = await handleSingleDownload(req);
      return { ...dlRes, confirmed: false };
    },
    downloadBatch: async (
      items: BatchDownloadItem[],
      category: string,
      reason: string,
      username: string,
      asZip: boolean,
      zipName: string,
      autoSaveItems: AutoSaveMetaItem[],
    ) => {
      // Always attempt silent per-file writes to the remembered folder first (even if asZip=true):
      // avoids Save As prompts and large base64 ZIP spikes in the MV3 service worker!
      const remainingItems: BatchDownloadItem[] = [];
      const remainingMeta: AutoSaveMetaItem[] = [];
      let savedSilently = 0;
      let sawNoPermission = false;
      let lastSilentError: string | undefined;
      for (let i = 0; i < items.length; i += 1) {
        const it = items[i]!;
        const silent = await trySilentFolderWrite({
          url: it.url,
          filename: it.filename,
          category: it.subfolder ? `${category}/${it.subfolder}` : category,
          reason,
          mediaType: it.kind,
          username,
          autoSave: autoSaveItems[i],
        });
        if (silent.ok) {
          savedSilently += 1;
        } else if (silent.reason === 'no_permission') {
          sawNoPermission = true;
          lastSilentError = silent.error;
          break;
        } else if (silent.reason === 'error') {
          lastSilentError = silent.error;
        } else {
          remainingItems.push(it);
          if (autoSaveItems[i]) remainingMeta.push(autoSaveItems[i]!);
        }
      }
      if (sawNoPermission) {
        return {
          ok: false,
          needsFolderPermission: true,
          count: savedSilently,
          error: lastSilentError || 'Download folder permission expired after restart.',
        };
      }
      if (savedSilently > 0 && remainingItems.length === 0) {
        return { ok: true, confirmed: true, count: savedSilently };
      }
      if (savedSilently === 0 && remainingItems.length === 0 && lastSilentError) {
        return { ok: false, count: 0, error: lastSilentError };
      }
      if (savedSilently > 0) {
        // Folder handled some items; do not trigger a duplicate ZIP prompt for errors
        return { ok: true, confirmed: true, count: savedSilently };
      }
      const restRes = await handleBatchDownload(
        remainingItems,
        category,
        reason,
        username,
        asZip,
        zipName,
        remainingMeta,
      );
      return {
        ...restRes,
        count: savedSilently + (restRes.count ?? 0),
        confirmed: false,
      };
    },
  };

  const triggerDebouncedBootAutoSave = (reason: 'startup' | 'tab') => {
    const now = Date.now();
    if (reason === 'tab' && now - lastTabTriggeredAutoSaveAt < TAB_AUTOSAVE_DEBOUNCE_MS) return;
    lastTabTriggeredAutoSaveAt = now;
    void runAutoSaveCheck(autoSaveDeps, { force: reason === 'startup' })
      .then((r) => {
        if (r.saved > 0) notifyIgTabs({ type: 'NISTA_AUTOSAVE_UPDATED' });
        if (r.needsFolderPermission) {
          notifyIgTabs({
            type: 'NISTA_AUTOSAVE_NEEDS_PERMISSION',
            pendingCount: r.pendingPermissionCount,
          });
        }
      })
      .catch(() => {});
  };

  const initSync = async () => {
    try {
      const settings = await loadSettings();
      await syncDnrRules(settings.ghost).catch(() => false);
      const [activeTab] = await chrome.tabs.query({ active: true, currentWindow: true }).catch(() => []);
      updateBadge(0, settings.ghost.enabled, isInstagramTabUrl(activeTab?.url));
      await applyToolbarPresenceForUrl(activeTab?.url).catch(() => {});
      await autoCaptureActiveSession().catch(() => null);
      await reconcileScheduledStories().catch(() => {});
      await reconcileScheduledDms().catch(() => {});
      if (chrome.alarms) {
        chrome.alarms.create(AUTOSAVE_ALARM_NAME, { periodInMinutes: 10 });
      }
      await sendAnonymousHeartbeatIfDue(chrome.runtime.getManifest().version).catch(() => {});
      // Check immediately on worker startup / PC boot if today's stories are saved
      triggerDebouncedBootAutoSave('startup');
    } catch {
      // Never let startup errors surface as uncaught rejections in the MV3 worker
    }
  };

  void initSync();
  chrome.runtime.onStartup?.addListener(() => {
    void initSync();
  });

  chrome.downloads?.onChanged?.addListener((delta) => {
    const entry = pendingDownloads.get(delta.id);
    if (!entry) return;
    if (delta.state?.current === 'interrupted') {
      // User cancelled or download failed — discard without logging or marking auto-saved!
      pendingDownloads.delete(delta.id);
      const interruptedUser =
        entry.autoSave?.username || entry.autoSaveItems?.[0]?.username;
      if (interruptedUser) {
        const errCode = delta.error?.current || '';
        const isUserCancel = /USER_CANCELED/i.test(errCode);
        const hint = isUserCancel
          ? "Save dialog canceled — pick a folder in Settings → Downloads or turn off 'Ask where to save each file' in brave://settings/downloads."
          : 'Download interrupted — will retry.';
        void updateAutoSaveAccountStatus(
          interruptedUser,
          { lastResult: 'error', lastError: hint },
          // Avoid immediately spamming another Save As dialog when user clicked Cancel
          isUserCancel,
          entry.ownerUserId,
        ).then(() => notifyIgTabs({ type: 'NISTA_AUTOSAVE_UPDATED' }));
      }
      return;
    }
    if (delta.state?.current === 'complete') {
      pendingDownloads.delete(delta.id);
      void (async () => {
        const [item] = await chrome.downloads.search({ id: delta.id }).catch(() => []);
        const realSize = item && item.fileSize > 0 ? item.fileSize : undefined;
        const { autoSave, autoSaveItems, ...logEntry } = entry;
        await logDownload({
          ...logEntry,
          id: makeId('dl'),
          fileSize: realSize,
          at: Date.now(),
        });
        const confirmedItems: AutoSaveMetaItem[] = [];
        if (autoSave) confirmedItems.push(autoSave);
        if (Array.isArray(autoSaveItems)) confirmedItems.push(...autoSaveItems);
        if (confirmedItems.length > 0) {
          const usersUpdated = new Set<string>();
          for (const asItem of confirmedItems) {
            const cleanStoryId = String(asItem.storyId).split('_')[0] || asItem.storyId;
            await markStoryAutoSaved({
              storyId: cleanStoryId,
              username: asItem.username,
              mediaType: asItem.mediaType,
              savedAt: Date.now(),
            });
            usersUpdated.add(asItem.username);
          }
          for (const u of usersUpdated) {
            await updateAutoSaveAccountStatus(
              u,
              { lastResult: 'saved', lastSavedAt: Date.now(), lastError: undefined },
              true,
              entry.ownerUserId,
            );
          }
          notifyIgTabs({ type: 'NISTA_AUTOSAVE_UPDATED' });
        }
      })();
    }
  });

  chrome.idle?.setDetectionInterval?.(120);
  const activateAutoBlur = async (reason: 'screenshare' | 'lock') => {
    const settings = await loadSettings();
    if (reason === 'screenshare' && settings.focus.autoBlurOnScreenShare === false) return;
    if (reason === 'lock' && settings.focus.autoBlurOnIdleLock === false) return;
    if (!settings.focus.panicBlur) {
      await saveSettingsPatch({ focus: { panicBlur: true } });
    }
    const tabs = await chrome.tabs.query({ url: 'https://www.instagram.com/*' }).catch(() => []);
    for (const tab of tabs) {
      if (typeof tab.id === 'number') {
        chrome.tabs.sendMessage(tab.id, { type: 'NISTA_AUTO_BLUR_ACTIVATED', reason }).catch(() => {});
      }
    }
  };

  const checkActiveTabCapture = () => {
    try {
      chrome.tabCapture?.getCapturedTabs?.((capturedTabs) => {
        if (chrome.runtime.lastError || !capturedTabs) return;
        if (capturedTabs.some((t) => t.status === 'active')) {
          void activateAutoBlur('screenshare');
        }
      });
    } catch {
      // ignore if tabCapture unavailable in host browser
    }
  };

  chrome.idle?.onStateChanged?.addListener((newState) => {
    if (newState !== 'locked' && newState !== 'idle') return;
    void activateAutoBlur('lock');
  });

  chrome.tabCapture?.onStatusChanged?.addListener((info) => {
    if (info?.status === 'active') {
      void activateAutoBlur('screenshare');
    }
  });

  checkActiveTabCapture();

  chrome.alarms?.onAlarm?.addListener((alarm) => {
    if (alarm.name === AUTOSAVE_ALARM_NAME) {
      void runAutoSaveCheck(autoSaveDeps)
        .then((r) => {
          if (r.saved > 0) notifyIgTabs({ type: 'NISTA_AUTOSAVE_UPDATED' });
          if (r.needsFolderPermission) {
            notifyIgTabs({
              type: 'NISTA_AUTOSAVE_NEEDS_PERMISSION',
              pendingCount: r.pendingPermissionCount,
            });
          }
        })
        .catch(() => {});
    } else if (alarm.name.startsWith(STORY_ALARM_PREFIX)) {
      const id = alarm.name.slice(STORY_ALARM_PREFIX.length);
      void runScheduledStoryById(id).catch(() => {});
    } else if (alarm.name.startsWith(DM_ALARM_PREFIX)) {
      const id = alarm.name.slice(DM_ALARM_PREFIX.length);
      void runScheduledDmById(id).catch(() => {});
    }
  });
  watchSettings((next) => {
    void syncDnrRules(next.ghost).catch(() => false);
    void chrome.tabs
      .query({ active: true, currentWindow: true })
      .then(([tab]) => {
        updateBadge(lastBadgeBlocked, next.ghost.enabled, isInstagramTabUrl(tab?.url));
      })
      .catch(() => {});
  });

  chrome.tabs?.onActivated?.addListener(({ tabId }) => {
    void chrome.tabs.get(tabId).then((tab) => applyToolbarPresenceForUrl(tab.url)).catch(() => {});
    checkActiveTabCapture();
  });
  chrome.tabs?.onUpdated?.addListener((_tabId, changeInfo, tab) => {
    if (tab.active && (changeInfo.url || changeInfo.status === 'complete')) {
      void applyToolbarPresenceForUrl(changeInfo.url || tab.url).catch(() => {});
      checkActiveTabCapture();
    }
    if (changeInfo.status === 'complete' && isInstagramTabUrl(tab.url)) {
      triggerDebouncedBootAutoSave('tab');
    }
  });

  chrome.cookies?.onChanged?.addListener((changeInfo) => {
    if (changeInfo.removed) return;
    if (isCookieSwitchInProgress()) return;
    const domain = changeInfo.cookie.domain || '';
    const name = changeInfo.cookie.name || '';
    if (!domain.includes('instagram.com')) return;
    if (name !== 'ds_user_id' && name !== 'sessionid') return;

    if (cookieCaptureTimer) clearTimeout(cookieCaptureTimer);
    cookieCaptureTimer = setTimeout(() => {
      cookieCaptureTimer = null;
      if (!isCookieSwitchInProgress()) {
        void autoCaptureActiveSession().catch(() => null);
      }
    }, 1200);
  });

  chrome.runtime.onMessage.addListener((msg: BgMessage, _sender, sendResponse) => {
    (async () => {
      try {
        switch (msg.type) {
          case 'NISTA_GET_SETTINGS': {
            const settings = await loadSettings();
            sendResponse({ ok: true, settings });
            return;
          }
          case 'NISTA_UPDATE_SETTINGS': {
            const settings = await saveSettingsPatch(msg.patch);
            const dnrActive = await syncDnrRules(settings.ghost).catch(() => false);
            sendResponse({ ok: true, settings, dnrActive });
            return;
          }
          case 'NISTA_DOWNLOAD_SINGLE': {
            const res = await handleSingleDownload(msg.payload);
            const count = await getDownloadCount().catch(() => 0);
            sendResponse({ ...res, count });
            return;
          }
          case 'NISTA_DOWNLOAD_BATCH': {
            const res = await handleBatchDownload(
              msg.items,
              msg.category,
              msg.reason,
              msg.username,
              msg.asZip,
              msg.zipName,
              msg.autoSaveItems,
            );
            const count = await getDownloadCount().catch(() => 0);
            sendResponse({ ...res, count });
            return;
          }
          case 'NISTA_LOG_DIRECT_DOWNLOAD': {
            const ownerUserId = await getActiveUserId().catch(() => undefined);
            await logDownload({
              id: makeId('dl'),
              filename: msg.filename,
              category: msg.category || 'Default',
              reason: msg.reason,
              mediaType: msg.mediaType,
              sourceUrl: msg.sourceUrl,
              username: msg.username,
              fileSize: msg.fileSize,
              ownerUserId,
              at: Date.now(),
            });
            const count = await getDownloadCount().catch(() => 0);
            sendResponse({ ok: true, count });
            return;
          }
          case 'NISTA_FETCH_DATA_URL': {
            const dataUrl = await fetchAsDataUrl(msg.url);
            sendResponse({ ok: true, dataUrl });
            return;
          }
          case 'NISTA_PROFILES_LIST': {
            if (!isCookieSwitchInProgress()) {
              await autoCaptureActiveSession().catch(() => null);
            }
            const profiles = await listProfiles();
            sendResponse({ ok: true, profiles });
            return;
          }
          case 'NISTA_PROFILES_AUTO_CAPTURE': {
            const meta = await autoCaptureActiveSession({
              username: msg.username,
              fullName: msg.fullName,
              avatarUrl: msg.avatarUrl,
              source: msg.source ?? 'dom',
              expectedUserId: msg.expectedUserId,
            });
            const profiles = await listProfiles();
            sendResponse({ ok: true, meta, profiles });
            return;
          }
          case 'NISTA_PROFILES_SAVE_CURRENT': {
            const fetchedMeta =
              !msg.username || !msg.avatarUrl ? await fetchActiveIgUserMeta() : {};
            const meta = await saveCurrentProfile({
              label: msg.label,
              color: msg.color,
              username: msg.username || fetchedMeta.username,
              fullName: msg.fullName || fetchedMeta.fullName,
              avatarUrl: msg.avatarUrl || fetchedMeta.avatarUrl,
            });
            const profiles = await listProfiles();
            sendResponse({ ok: true, meta, profiles });
            return;
          }
          case 'NISTA_PROFILES_SWITCH': {
            const meta = await switchToProfile(msg.profileId);
            sendResponse({ ok: true, meta });
            return;
          }
          case 'NISTA_PROFILES_ADD_ACCOUNT': {
            const uidCookie = await chrome.cookies.get({
              url: 'https://www.instagram.com/',
              name: 'ds_user_id',
            });
            const meta = await fetchActiveIgUserMeta();
            await beginAddAccountFlow({
              ...meta,
              source: 'api',
              expectedUserId: uidCookie?.value,
            });
            const profiles = await listProfiles();
            sendResponse({ ok: true, profiles });
            return;
          }
          case 'NISTA_PROFILES_LOGOUT': {
            await logoutCurrentSession();
            const profiles = await listProfiles();
            sendResponse({ ok: true, profiles });
            return;
          }
          case 'NISTA_PROFILES_DELETE': {
            await deleteProfile(msg.profileId);
            const profiles = await listProfiles();
            sendResponse({ ok: true, profiles });
            return;
          }
          case 'NISTA_PROFILES_UPDATE_META': {
            await updateProfileMeta(msg.profileId, {
              label: msg.label,
              color: msg.color,
              username: msg.username,
              avatarUrl: msg.avatarUrl,
            });
            const profiles = await listProfiles();
            sendResponse({ ok: true, profiles });
            return;
          }
          case 'NISTA_UPDATE_BADGE': {
            const [activeTab] = await chrome.tabs.query({ active: true, currentWindow: true }).catch(() => []);
            const onIg = isInstagramTabUrl(activeTab?.url);
            const fromActiveTab = typeof _sender.tab?.id === 'number' && _sender.tab.id === activeTab?.id;
            if (fromActiveTab || !activeTab) {
              updateBadge(msg.blockedCount, msg.ghostEnabled, onIg);
            } else if (!onIg) {
              safeActionCall(chrome.action?.setBadgeText?.({ text: '' }));
            }
            sendResponse({ ok: true });
            return;
          }
          case 'NISTA_OPEN_TAB': {
            if (!/^https?:\/\//i.test(msg.url)) {
              sendResponse({ ok: false, error: 'Blocked unsupported URL scheme.' });
              return;
            }
            await chrome.tabs.create({ url: msg.url });
            sendResponse({ ok: true });
            return;
          }
          case 'NISTA_GET_DOWNLOAD_LOG': {
            const log = await getDownloadLog();
            sendResponse({ ok: true, log });
            return;
          }
          case 'NISTA_GET_DOWNLOAD_COUNT': {
            const count = await getDownloadCount();
            sendResponse({ ok: true, count });
            return;
          }
          case 'NISTA_CLEAR_DOWNLOAD_LOG': {
            await clearDownloadLog();
            sendResponse({ ok: true, count: 0 });
            return;
          }
          case 'NISTA_DELETE_DOWNLOAD_LOG_IDS': {
            await deleteDownloadLogByIds(msg.ids || []);
            const count = await getDownloadCount();
            sendResponse({ ok: true, count });
            return;
          }
          case 'NISTA_TEMP_ALLOW_STORY_SEEN': {
            const settings = await loadSettings();
            await syncDnrRules(settings.ghost, { allowStorySeenTemporarily: true }).catch(() => false);
            if (storyBypassTimer) clearTimeout(storyBypassTimer);
            const waitMs = Math.min(30000, Math.max(2000, msg.durationMs || 10000));
            storyBypassTimer = setTimeout(() => {
              void loadSettings().then((latest) => syncDnrRules(latest.ghost).catch(() => false));
              storyBypassTimer = null;
            }, waitMs);
            sendResponse({ ok: true });
            return;
          }
          case 'NISTA_PUBLISH_STORY_PHOTO': {
            const result = await publishStoryPhotoFromDataUrl(msg.dataUrl, msg.caption, {
              closeFriendsOnly: msg.closeFriendsOnly,
              linkUrl: msg.linkUrl,
            });
            sendResponse(result);
            return;
          }
          case 'NISTA_SCHEDULE_STORY': {
            const id = makeId('sched');
            const record: ScheduledStoryRecord = {
              id,
              dataUrl: msg.record.dataUrl,
              caption: msg.record.caption,
              overlayText: msg.record.overlayText,
              linkUrl: msg.record.linkUrl,
              linkLabel: msg.record.linkLabel,
              closeFriendsOnly: msg.record.closeFriendsOnly,
              scheduledAt: msg.record.scheduledAt,
              createdAt: Date.now(),
              status: 'pending',
              fileName: msg.record.fileName,
            };
            await saveScheduledStory(record);
            if (record.scheduledAt <= Date.now() + 5000) {
              const res = await runScheduledStoryById(id);
              const stories = await listScheduledStories();
              sendResponse({ ok: res.ok, error: res.error, record: await getScheduledStory(id), stories });
              return;
            }
            if (chrome.alarms) {
              chrome.alarms.create(`${STORY_ALARM_PREFIX}${id}`, { when: record.scheduledAt });
            }
            const stories = await listScheduledStories();
            sendResponse({ ok: true, record, stories });
            return;
          }
          case 'NISTA_LIST_SCHEDULED_STORIES': {
            const stories = await listScheduledStories();
            sendResponse({ ok: true, stories });
            return;
          }
          case 'NISTA_CANCEL_SCHEDULED_STORY': {
            await chrome.alarms?.clear(`${STORY_ALARM_PREFIX}${msg.id}`).catch(() => {});
            await deleteScheduledStory(msg.id);
            const stories = await listScheduledStories();
            sendResponse({ ok: true, stories });
            return;
          }
          case 'NISTA_PUBLISH_SCHEDULED_NOW': {
            const res = await runScheduledStoryById(msg.id);
            const stories = await listScheduledStories();
            sendResponse({ ok: res.ok, error: res.error, stories });
            return;
          }
          case 'NISTA_SCHEDULE_DM': {
            const ownerUserId = msg.record.ownerUserId || (await getActiveUserId().catch(() => undefined));
            const id = makeId('dms');
            const record: ScheduledDmRecord = {
              id,
              threadId: msg.record.threadId,
              recipientName: msg.record.recipientName,
              text: msg.record.text,
              scheduledAt: msg.record.scheduledAt,
              createdAt: Date.now(),
              status: 'pending',
              ownerUserId,
            };
            await saveScheduledDm(record);
            if (record.scheduledAt <= Date.now() + 4000) {
              const res = await runScheduledDmById(id);
              const messages = await listScheduledDms(record.threadId);
              sendResponse({ ok: res.ok, error: res.error, record: await getScheduledDm(id), messages });
              return;
            }
            if (chrome.alarms) {
              chrome.alarms.create(`${DM_ALARM_PREFIX}${id}`, { when: record.scheduledAt });
            }
            const messages = await listScheduledDms(record.threadId);
            sendResponse({ ok: true, record, messages });
            return;
          }
          case 'NISTA_LIST_SCHEDULED_DMS': {
            const messages = await listScheduledDms(msg.threadId);
            sendResponse({ ok: true, messages });
            return;
          }
          case 'NISTA_CANCEL_SCHEDULED_DM': {
            await chrome.alarms?.clear(`${DM_ALARM_PREFIX}${msg.id}`).catch(() => {});
            await deleteScheduledDm(msg.id);
            const messages = await listScheduledDms();
            sendResponse({ ok: true, messages });
            return;
          }
          case 'NISTA_SEND_SCHEDULED_DM_NOW': {
            const res = await runScheduledDmById(msg.id);
            const messages = await listScheduledDms();
            sendResponse({ ok: res.ok, error: res.error, messages });
            return;
          }
          case 'NISTA_SYNC_WWW_CLAIM': {
            await saveWwwClaim(msg.claim);
            sendResponse({ ok: true });
            return;
          }
          case 'NISTA_SAVE_STORY_GQL_TEMPLATE': {
            const prev = await getStoryGqlTemplate();
            const isNewDoc = !prev || prev.docId !== msg.template.docId;
            const tokensChanged =
              !prev ||
              prev.extraFields?.fb_dtsg !== msg.template.extraFields?.fb_dtsg ||
              prev.extraFields?.lsd !== msg.template.extraFields?.lsd ||
              prev.extraFields?.__rev !== msg.template.extraFields?.__rev;
            await saveStoryGqlTemplate(msg.template);
            sendResponse({ ok: true, isNewDoc, tokensChanged });
            if (isNewDoc || (tokensChanged && (await needsImmediateAutoSaveRecheck()))) {
              // Immediately re-check tracked accounts once a fresh live doc_id or fb_dtsg/lsd is captured!
              void runAutoSaveCheck(autoSaveDeps, { force: true })
                .then((r) => {
                  if (r.saved > 0) notifyIgTabs({ type: 'NISTA_AUTOSAVE_UPDATED' });
                  if (r.needsFolderPermission) {
                    notifyIgTabs({
                      type: 'NISTA_AUTOSAVE_NEEDS_PERMISSION',
                      pendingCount: r.pendingPermissionCount,
                    });
                  }
                })
                .catch(() => {});
            }
            return;
          }
          case 'NISTA_GET_ACTIVE_USER_ID': {
            const userId = await getActiveUserId().catch(() => undefined);
            sendResponse({ ok: true, userId });
            return;
          }
          case 'NISTA_AUTOSAVE_STATUS': {
            const [overview, activeUserId] = await Promise.all([
              getAutoSaveOverview(),
              getActiveUserId().catch(() => undefined),
            ]);
            sendResponse({ ok: true, activeUserId, ...overview });
            return;
          }
          case 'NISTA_AUTOSAVE_CHECK_NOW': {
            const [result, activeUserId] = await Promise.all([
              runAutoSaveCheck(autoSaveDeps, {
                usernames: msg.usernames,
                force: msg.force,
              }),
              getActiveUserId().catch(() => undefined),
            ]);
            if (result.saved > 0) notifyIgTabs({ type: 'NISTA_AUTOSAVE_UPDATED' });
            if (result.needsFolderPermission) {
              notifyIgTabs({
                type: 'NISTA_AUTOSAVE_NEEDS_PERMISSION',
                pendingCount: result.pendingPermissionCount,
              });
            }
            const overview = await getAutoSaveOverview();
            sendResponse({ ok: true, activeUserId, ...result, savedRecords: overview.saved });
            return;
          }
          case 'NISTA_AUTOSAVE_CLEAR_HISTORY': {
            await clearAutoSaveHistory();
            notifyIgTabs({ type: 'NISTA_AUTOSAVE_UPDATED' });
            sendResponse({ ok: true });
            return;
          }
          case 'NISTA_AUTOSAVE_PASSIVE_STORY': {
            const res = await handlePassiveAutoSaveStory(autoSaveDeps, {
              storyId: msg.storyId,
              username: msg.username,
              url: msg.url,
              mediaType: msg.mediaType,
              takenAt: msg.takenAt,
            });
            if (res.started) notifyIgTabs({ type: 'NISTA_AUTOSAVE_UPDATED' });
            if (res.needsFolderPermission) {
              notifyIgTabs({ type: 'NISTA_AUTOSAVE_NEEDS_PERMISSION', pendingCount: 1 });
            }
            sendResponse(res);
            return;
          }
          default:
            sendResponse({ ok: false, error: 'Unknown message type' });
        }
      } catch (err) {
        sendResponse({
          ok: false,
          error: err instanceof Error ? err.message : String(err),
        });
      }
    })();
    return true;
  });
});
