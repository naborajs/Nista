import JSZip from 'jszip';
import { syncDnrRules } from '../ghost/dnr-rules';
import { clearDownloadLog, getDownloadCount, getDownloadLog, logDownload } from '../storage/db';
import {
  autoCaptureCurrentProfile,
  beginAddAccountFlow,
  deleteProfile,
  isCookieSwitchInProgress,
  listProfiles,
  logoutCurrentSession,
  saveCurrentProfile,
  switchToProfile,
  updateProfileMeta,
} from '../storage/cookie-vault';
import { loadSettings, saveSettingsPatch, watchSettings } from '../storage/settings';
import { makeId, sanitizeFilename, sanitizeFolderName } from '../shared/format';
import type { BatchDownloadItem, BgMessage, DownloadRequest } from '../shared/types';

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
  const resp = await fetch(url, { credentials: 'omit' });
  if (!resp.ok) throw new Error(`HTTP ${resp.status} while fetching media`);
  const blob = await resp.blob();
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

async function handleSingleDownload(payload: DownloadRequest): Promise<{ ok: boolean; path?: string; error?: string }> {
  const targetPath = buildDownloadPath(payload.filename, payload.category);
  await chrome.downloads.download({
    url: payload.url,
    filename: targetPath,
    saveAs: false,
    conflictAction: 'uniquify',
  });
  await logDownload({
    id: makeId('dl'),
    filename: targetPath,
    category: payload.category || 'Default',
    reason: payload.reason,
    mediaType: payload.mediaType,
    sourceUrl: payload.isDataUrl ? undefined : payload.url,
    username: payload.username,
    at: Date.now(),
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
): Promise<{ ok: boolean; count: number; error?: string }> {
  if (!items.length) return { ok: false, count: 0, error: 'No media items found' };

  if (asZip) {
    const zip = new JSZip();
    for (const item of items) {
      const resp = await fetch(item.url, { credentials: 'omit' });
      if (!resp.ok) continue;
      const buf = await resp.arrayBuffer();
      const safeSub = item.subfolder
        ? item.subfolder
            .split('/')
            .map((seg) => sanitizeFolderName(seg))
            .filter(Boolean)
            .join('/')
        : '';
      const entryPath = safeSub ? `${safeSub}/${item.filename}` : item.filename;
      zip.file(entryPath, buf);
    }
    const zipBlob = await zip.generateAsync({ type: 'blob' });
    const dataUrl = await blobToDataUrl(zipBlob);
    const targetName = zipName || `${username || 'instagram'}_carousel_${Date.now()}.zip`;
    await handleSingleDownload({
      url: dataUrl,
      filename: targetName,
      category,
      reason,
      mediaType: 'zip',
      username,
      isDataUrl: true,
    });
    return { ok: true, count: items.length };
  }

  let saved = 0;
  for (const item of items) {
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

function buildDimmedIconData(size: number): ImageData | null {
  try {
    const canvas = new OffscreenCanvas(size, size);
    const ctx = canvas.getContext('2d');
    if (!ctx) return null;
    ctx.clearRect(0, 0, size, size);
    // Muted dark rounded tile
    const pad = Math.max(1, size * 0.08);
    const r = size * 0.22;
    ctx.fillStyle = '#1f2023';
    ctx.beginPath();
    ctx.roundRect(pad, pad, size - pad * 2, size - pad * 2, r);
    ctx.fill();
    ctx.strokeStyle = '#3f3f46';
    ctx.lineWidth = Math.max(1, size * 0.05);
    ctx.stroke();
    // Dimmed ghost glyph
    ctx.fillStyle = '#6e6e77';
    ctx.beginPath();
    ctx.arc(size / 2, size * 0.44, size * 0.21, Math.PI, 0, false);
    ctx.lineTo(size * 0.71, size * 0.74);
    ctx.lineTo(size * 0.57, size * 0.66);
    ctx.lineTo(size * 0.5, size * 0.74);
    ctx.lineTo(size * 0.43, size * 0.66);
    ctx.lineTo(size * 0.29, size * 0.74);
    ctx.closePath();
    ctx.fill();
    return ctx.getImageData(0, 0, size, size);
  } catch {
    return null;
  }
}

async function applyToolbarPresenceForUrl(url?: string): Promise<void> {
  if (!chrome.action) return;
  const onIg = isInstagramTabUrl(url);
  if (onIg) {
    void chrome.action.setIcon?.({
      path: {
        '16': 'icons/icon-16.png',
        '32': 'icons/icon-32.png',
        '48': 'icons/icon-48.png',
        '128': 'icons/icon-128.png',
      },
    });
    updateBadge(lastBadgeBlocked, lastBadgeGhost, true);
  } else {
    const d16 = buildDimmedIconData(16);
    const d32 = buildDimmedIconData(32);
    if (d16 && d32) {
      void chrome.action.setIcon?.({ imageData: { 16: d16, 32: d32 } });
    }
    void chrome.action.setBadgeText({ text: '' });
  }
}

function updateBadge(blockedCount: number, ghostEnabled: boolean, onIg = true): void {
  lastBadgeBlocked = blockedCount;
  lastBadgeGhost = ghostEnabled;
  if (!chrome.action) return;
  if (!onIg || !ghostEnabled) {
    void chrome.action.setBadgeText({ text: '' });
    return;
  }
  const text = blockedCount > 0 ? (blockedCount > 99 ? '99+' : String(blockedCount)) : 'ON';
  void chrome.action.setBadgeBackgroundColor({ color: '#18181b' });
  void chrome.action.setBadgeTextColor?.({ color: '#fafafa' });
  void chrome.action.setBadgeText({ text });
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

async function publishStoryPhotoFromDataUrl(
  dataUrl: string,
  caption?: string,
): Promise<{ ok: boolean; error?: string; mediaId?: string }> {
  try {
    const csrfCookie = await chrome.cookies.get({ url: 'https://www.instagram.com/', name: 'csrftoken' });
    if (!csrfCookie?.value) {
      return { ok: false, error: 'Missing csrftoken cookie. Log into Instagram Web first.' };
    }

    const resp = await fetch(dataUrl);
    const blob = await resp.blob();
    const buffer = await blob.arrayBuffer();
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

    const json = (await cfgRes.json()) as { media?: { id?: string } };
    return { ok: true, mediaId: json.media?.id };
  } catch (err) {
    return {
      ok: false,
      error: err instanceof Error ? err.message : 'Story upload failed in browser.',
    };
  }
}

export default defineBackground(() => {
  const initSync = async () => {
    const settings = await loadSettings();
    await syncDnrRules(settings.ghost).catch(() => false);
    const [activeTab] = await chrome.tabs.query({ active: true, currentWindow: true }).catch(() => []);
    updateBadge(0, settings.ghost.enabled, isInstagramTabUrl(activeTab?.url));
    await applyToolbarPresenceForUrl(activeTab?.url).catch(() => {});
    await autoCaptureActiveSession().catch(() => null);
  };

  void initSync();
  watchSettings((next) => {
    void syncDnrRules(next.ghost).catch(() => false);
    void chrome.tabs.query({ active: true, currentWindow: true }).then(([tab]) => {
      updateBadge(lastBadgeBlocked, next.ghost.enabled, isInstagramTabUrl(tab?.url));
    });
  });

  chrome.tabs?.onActivated?.addListener(({ tabId }) => {
    void chrome.tabs.get(tabId).then((tab) => applyToolbarPresenceForUrl(tab.url)).catch(() => {});
  });
  chrome.tabs?.onUpdated?.addListener((_tabId, changeInfo, tab) => {
    if (tab.active && (changeInfo.url || changeInfo.status === 'complete')) {
      void applyToolbarPresenceForUrl(changeInfo.url || tab.url).catch(() => {});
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
            );
            const count = await getDownloadCount().catch(() => 0);
            sendResponse({ ...res, count });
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
            updateBadge(msg.blockedCount, msg.ghostEnabled);
            sendResponse({ ok: true });
            return;
          }
          case 'NISTA_OPEN_TAB': {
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
            const result = await publishStoryPhotoFromDataUrl(msg.dataUrl, msg.caption);
            sendResponse(result);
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
