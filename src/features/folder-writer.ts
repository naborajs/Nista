import { sanitizeFilename, sanitizeFolderName } from '../shared/format';
import { safeSendBg } from '../shared/runtime';
import type { BatchDownloadItem, BgMessage } from '../shared/types';

// Separate lightweight IndexedDB db solely for persisting FileSystemDirectoryHandle
// so we never bump or risk migrating nista_vault v6.
const FS_DB_NAME = 'nista_fs_handles';
const FS_STORE = 'handles';
const BULK_DIR_KEY = 'bulk_download_dir';

interface PickerWindow extends Window {
  showDirectoryPicker?: (options?: {
    id?: string;
    mode?: 'read' | 'readwrite';
    startIn?: 'desktop' | 'documents' | 'downloads' | 'music' | 'pictures' | 'videos';
  }) => Promise<FileSystemDirectoryHandle>;
}

interface PermHandle extends FileSystemDirectoryHandle {
  queryPermission?: (desc: { mode: 'read' | 'readwrite' }) => Promise<'granted' | 'prompt' | 'denied'>;
  requestPermission?: (desc: { mode: 'read' | 'readwrite' }) => Promise<'granted' | 'prompt' | 'denied'>;
}

let cachedHandle: FileSystemDirectoryHandle | null = null;

export function isDirectoryPickerSupported(): boolean {
  return typeof window !== 'undefined' && typeof (window as PickerWindow).showDirectoryPicker === 'function';
}

function openFsDb(): Promise<IDBDatabase | null> {
  if (typeof indexedDB === 'undefined') return Promise.resolve(null);
  return new Promise((resolve) => {
    try {
      const req = indexedDB.open(FS_DB_NAME, 1);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains(FS_STORE)) {
          db.createObjectStore(FS_STORE);
        }
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
}

async function readSavedHandle(): Promise<FileSystemDirectoryHandle | null> {
  if (cachedHandle) return cachedHandle;
  const db = await openFsDb();
  if (!db) return null;
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(FS_STORE, 'readonly');
      const req = tx.objectStore(FS_STORE).get(BULK_DIR_KEY);
      req.onsuccess = () => {
        const h = (req.result as FileSystemDirectoryHandle | undefined) ?? null;
        if (h) cachedHandle = h;
        resolve(h);
      };
      req.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
}

async function persistHandle(handle: FileSystemDirectoryHandle): Promise<void> {
  cachedHandle = handle;
  const db = await openFsDb();
  if (!db) return;
  await new Promise<void>((resolve) => {
    try {
      const tx = db.transaction(FS_STORE, 'readwrite');
      tx.objectStore(FS_STORE).put(handle, BULK_DIR_KEY);
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
    } catch {
      resolve();
    }
  });
}

export async function getRememberedFolderName(): Promise<string | null> {
  const h = await readSavedHandle();
  return h?.name ?? null;
}

export type FolderPermissionState = 'granted' | 'prompt' | 'denied' | 'none';

/**
 * Inspect the saved folder handle and its current readwrite permission without
 * triggering any browser prompt. Note: Chromium resets handle permissions to
 * 'prompt' on every browser restart.
 */
export async function getRememberedFolderStatus(): Promise<{
  name: string | null;
  permission: FolderPermissionState;
}> {
  if (!isDirectoryPickerSupported()) return { name: null, permission: 'none' };
  const h = (await readSavedHandle()) as PermHandle | null;
  if (!h) return { name: null, permission: 'none' };
  try {
    const perm = (await h.queryPermission?.({ mode: 'readwrite' })) ?? 'prompt';
    return { name: h.name, permission: perm };
  } catch {
    return { name: h.name, permission: 'prompt' };
  }
}

/**
 * Must be called inside a user click gesture to re-authorize the remembered
 * download folder after a browser restart without forcing the user to browse again.
 */
export async function regrantRememberedFolderPermission(): Promise<AcquireDirResult> {
  if (!isDirectoryPickerSupported()) return { status: 'unsupported' };
  const existing = (await readSavedHandle()) as PermHandle | null;
  if (existing) {
    try {
      let perm = await existing.queryPermission?.({ mode: 'readwrite' }).catch(() => 'prompt' as const);
      if (perm !== 'granted') {
        perm = await existing.requestPermission?.({ mode: 'readwrite' }).catch(() => 'denied' as const);
      }
      if (perm === 'granted') {
        return { status: 'granted', handle: existing };
      }
    } catch {
      // fall through to picker
    }
  }
  return acquireBulkDownloadDirectory({ forcePick: true });
}

export async function clearRememberedFolder(): Promise<void> {
  cachedHandle = null;
  const db = await openFsDb();
  if (!db) return;
  await new Promise<void>((resolve) => {
    try {
      const tx = db.transaction(FS_STORE, 'readwrite');
      tx.objectStore(FS_STORE).delete(BULK_DIR_KEY);
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
    } catch {
      resolve();
    }
  });
}

export type AcquireDirResult =
  | { status: 'granted'; handle: FileSystemDirectoryHandle }
  | { status: 'cancelled' }
  | { status: 'unsupported' };

/**
 * Call inside the user click handler BEFORE awaiting slow network calls so Chrome/Brave
 * preserves transient user activation and opens ONE single folder picker.
 */
export async function acquireBulkDownloadDirectory(options?: {
  forcePick?: boolean;
}): Promise<AcquireDirResult> {
  if (!isDirectoryPickerSupported()) {
    return { status: 'unsupported' };
  }
  const win = window as PickerWindow;
  try {
    if (!options?.forcePick) {
      const existing = (await readSavedHandle()) as PermHandle | null;
      if (existing) {
        let perm = await existing.queryPermission?.({ mode: 'readwrite' }).catch(() => 'prompt' as const);
        if (perm !== 'granted') {
          perm = await existing.requestPermission?.({ mode: 'readwrite' }).catch(() => 'denied' as const);
        }
        if (perm === 'granted') {
          return { status: 'granted', handle: existing };
        }
      }
    }

    const picked = await win.showDirectoryPicker!({
      id: 'nista-bulk-downloads',
      mode: 'readwrite',
      startIn: 'downloads',
    });
    await persistHandle(picked);
    return { status: 'granted', handle: picked };
  } catch (err) {
    if ((err as Error)?.name === 'AbortError') {
      return { status: 'cancelled' };
    }
    return { status: 'unsupported' };
  }
}

async function fetchMediaBlob(
  url: string,
  expectedKind?: 'image' | 'video' | 'audio',
): Promise<Blob> {
  const validateBlob = (blob: Blob): Blob => {
    if (blob.size === 0) throw new Error('Empty media response (0 bytes).');
    if (expectedKind === 'video' && /text\/html/i.test(blob.type || '')) {
      throw new Error('Instagram returned an HTML page instead of video.');
    }
    return blob;
  };
  try {
    const resp = await fetch(url, { credentials: 'omit' });
    if (resp.ok) return validateBlob(await resp.blob());
  } catch {
    // Fall back to extension background fetch to bypass page CORS restrictions
  }
  const bgRes = (await safeSendBg({
    type: 'NISTA_FETCH_DATA_URL',
    url,
  } satisfies BgMessage)) as { ok: boolean; dataUrl?: string; error?: string };
  if (!bgRes?.ok || !bgRes.dataUrl) {
    throw new Error(bgRes?.error || 'Could not fetch media file.');
  }
  const dataResp = await fetch(bgRes.dataUrl);
  return validateBlob(await dataResp.blob());
}

function splitCleanFilename(rawName: string): { base: string; ext: string } {
  const extMatch = rawName.match(/\.([a-z0-9]{2,5})$/i);
  const ext = extMatch?.[1]?.toLowerCase() ?? '';
  const baseRaw = extMatch ? rawName.slice(0, -extMatch[0].length) : rawName;
  return { base: sanitizeFilename(baseRaw), ext };
}

async function getUniqueFileHandle(
  dir: FileSystemDirectoryHandle,
  rawName: string,
): Promise<{ handle: FileSystemFileHandle; finalName: string }> {
  const { base, ext } = splitCleanFilename(rawName);
  const buildName = (idx: number) => {
    const suffix = idx === 0 ? '' : `_${idx}`;
    return ext ? `${base}${suffix}.${ext}` : `${base}${suffix}`;
  };
  for (let i = 0; i < 500; i += 1) {
    const candidate = buildName(i);
    try {
      await dir.getFileHandle(candidate, { create: false });
      // File already exists; pick next index so nothing is silently overwritten
    } catch (err) {
      if ((err as Error)?.name !== 'NotFoundError') throw err;
      const handle = await dir.getFileHandle(candidate, { create: true });
      return { handle, finalName: candidate };
    }
  }
  const fallbackName = ext ? `${base}_${Date.now()}.${ext}` : `${base}_${Date.now()}`;
  return { handle: await dir.getFileHandle(fallbackName, { create: true }), finalName: fallbackName };
}

async function ensureNestedSubdir(
  root: FileSystemDirectoryHandle,
  relPath: string,
): Promise<FileSystemDirectoryHandle> {
  let cur = root;
  const parts = relPath
    .split('/')
    .map((p) => sanitizeFolderName(p))
    .filter(Boolean);
  for (const part of parts) {
    cur = await cur.getDirectoryHandle(part, { create: true });
  }
  return cur;
}

export async function saveBatchToDirectoryHandle(
  dirHandle: FileSystemDirectoryHandle,
  items: BatchDownloadItem[],
  options: {
    rootFolder?: string;
    reason?: string;
    username?: string;
    onProgress?: (saved: number, total: number) => void;
    signal?: AbortSignal;
  } = {},
): Promise<{ ok: boolean; count: number; folderName: string; error?: string }> {
  if (!items.length) {
    return { ok: false, count: 0, folderName: dirHandle.name, error: 'No media items found.' };
  }

  let saved = 0;
  let lastError: string | undefined;
  for (let i = 0; i < items.length; i += 1) {
    if (options.signal?.aborted) break;
    const item = items[i]!;
    try {
      const blob = await fetchMediaBlob(item.url, item.kind);
      const relFolder = [options.rootFolder, item.subfolder].filter(Boolean).join('/');
      const targetDir = relFolder ? await ensureNestedSubdir(dirHandle, relFolder) : dirHandle;
      const { handle: fileHandle, finalName } = await getUniqueFileHandle(targetDir, item.filename);
      const writable = await fileHandle.createWritable();
      await writable.write(blob);
      await writable.close();

      saved += 1;
      options.onProgress?.(saved, items.length);

      const displayPath = relFolder
        ? `${dirHandle.name}/${relFolder}/${finalName}`
        : `${dirHandle.name}/${finalName}`;
      void safeSendBg({
        type: 'NISTA_LOG_DIRECT_DOWNLOAD',
        filename: displayPath,
        category: options.rootFolder || 'Default',
        reason: options.reason,
        mediaType: item.kind,
        sourceUrl: item.url,
        username: options.username,
        fileSize: blob.size,
      } satisfies BgMessage);
    } catch (err) {
      lastError = err instanceof Error ? err.message : String(err);
    }
  }

  if (saved === 0) {
    return {
      ok: false,
      count: 0,
      folderName: dirHandle.name,
      error: lastError
        ? `Could not save files to ${dirHandle.name}: ${lastError}`
        : 'Could not save any files to the selected folder.',
    };
  }
  return { ok: true, count: saved, folderName: dirHandle.name };
}

/**
 * Silent auto-save writer using a previously granted FileSystemDirectoryHandle.
 * Never opens a picker or Windows Save As dialog — returns ok:false if no handle or permission expired.
 */
export async function tryWriteAutoSaveToRememberedFolder(item: {
  url: string;
  filename: string;
  category: string;
  kind: 'image' | 'video' | 'audio';
  reason?: string;
  username?: string;
}): Promise<{ ok: boolean; reason?: 'no_folder' | 'no_permission' | 'error'; path?: string; error?: string }> {
  try {
    const existing = (await readSavedHandle()) as PermHandle | null;
    if (!existing) return { ok: false, reason: 'no_folder' };
    const perm = await existing.queryPermission?.({ mode: 'readwrite' }).catch(() => 'denied' as const);
    if (perm !== 'granted') return { ok: false, reason: 'no_permission' };

    const blob = await fetchMediaBlob(item.url, item.kind);
    const targetDir = item.category ? await ensureNestedSubdir(existing, item.category) : existing;
    const { handle: fileHandle, finalName } = await getUniqueFileHandle(targetDir, item.filename);
    const writable = await fileHandle.createWritable();
    await writable.write(blob);
    await writable.close();

    const displayPath = item.category
      ? `${existing.name}/${item.category}/${finalName}`
      : `${existing.name}/${finalName}`;
    void safeSendBg({
      type: 'NISTA_LOG_DIRECT_DOWNLOAD',
      filename: displayPath,
      category: item.category || 'Default',
      reason: item.reason,
      mediaType: item.kind,
      sourceUrl: item.url,
      username: item.username,
      fileSize: blob.size,
    } satisfies BgMessage);
    return { ok: true, path: displayPath };
  } catch (err) {
    const name = (err as Error)?.name || '';
    if (name === 'NotAllowedError' || name === 'SecurityError') {
      return {
        ok: false,
        reason: 'no_permission',
        error: 'Download folder permission expired or denied.',
      };
    }
    if (name === 'NotFoundError') {
      return {
        ok: false,
        reason: 'no_folder',
        error: 'Remembered download folder was moved or deleted.',
      };
    }
    return {
      ok: false,
      reason: 'error',
      error: err instanceof Error ? err.message : String(err),
    };
  }
}
