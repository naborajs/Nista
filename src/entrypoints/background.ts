import JSZip from 'jszip';
import { syncDnrRules } from '../ghost/dnr-rules';
import { clearDownloadLog, getDownloadLog, logDownload } from '../storage/db';
import {
  deleteProfile,
  listProfiles,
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
  const folder = category ? sanitizeFolderName(category) : '';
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
      zip.file(item.filename, buf);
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
      await handleSingleDownload({
        url: item.url,
        filename: item.filename,
        category,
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

function updateBadge(blockedCount: number, ghostEnabled: boolean): void {
  if (!chrome.action) return;
  if (!ghostEnabled) {
    void chrome.action.setBadgeText({ text: '' });
    return;
  }
  const text = blockedCount > 0 ? (blockedCount > 99 ? '99+' : String(blockedCount)) : 'ON';
  void chrome.action.setBadgeBackgroundColor({ color: '#18181b' });
  void chrome.action.setBadgeTextColor?.({ color: '#fafafa' });
  void chrome.action.setBadgeText({ text });
}

let storyBypassTimer: ReturnType<typeof setTimeout> | null = null;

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

    const r1 = await fetch(`https://www.instagram.com/api/v1/users/${uidCookie.value}/info/`, {
      credentials: 'include',
      headers,
    });
    if (r1.ok) {
      const json = (await r1.json()) as { user?: { username?: string; full_name?: string; profile_pic_url?: string } };
      if (json.user?.username) {
        return {
          username: json.user.username,
          fullName: json.user.full_name,
          avatarUrl: json.user.profile_pic_url,
        };
      }
    }
  } catch {
    // fallback empty
  }
  return {};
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
    updateBadge(0, settings.ghost.enabled);
  };

  void initSync();
  watchSettings((next) => {
    void syncDnrRules(next.ghost).catch(() => false);
    updateBadge(0, next.ghost.enabled);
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
            sendResponse(res);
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
            sendResponse(res);
            return;
          }
          case 'NISTA_FETCH_DATA_URL': {
            const dataUrl = await fetchAsDataUrl(msg.url);
            sendResponse({ ok: true, dataUrl });
            return;
          }
          case 'NISTA_PROFILES_LIST': {
            const profiles = await listProfiles();
            sendResponse({ ok: true, profiles });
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
          case 'NISTA_CLEAR_DOWNLOAD_LOG': {
            await clearDownloadLog();
            sendResponse({ ok: true });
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
