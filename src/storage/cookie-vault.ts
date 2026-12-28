import { PROFILE_COLORS, PROFILES_STORAGE_KEY } from '../shared/constants';
import type {
  EncryptedCookiePayload,
  ProfileSummary,
  SavedProfileMeta,
  StoredProfileRecord,
} from '../shared/types';
import { getDb } from './db';

const COOKIE_KEY_ID = 'nista_cookie_aes_gcm_v1';

function bytesToBase64(bytes: Uint8Array): string {
  let binary = '';
  for (let i = 0; i < bytes.byteLength; i += 1) {
    binary += String.fromCharCode(bytes[i] ?? 0);
  }
  return btoa(binary);
}

function base64ToBytes(b64: string): Uint8Array {
  const binary = atob(b64);
  const out = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) {
    out[i] = binary.charCodeAt(i);
  }
  return out;
}

async function getOrCreateEncryptionKey(): Promise<CryptoKey> {
  const db = await getDb();
  const existing = await db.get('crypto_keys', COOKIE_KEY_ID);
  if (existing?.key) return existing.key;

  const key = await crypto.subtle.generateKey(
    { name: 'AES-GCM', length: 256 },
    false, // non-extractable: stored as CryptoKey handle inside IndexedDB
    ['encrypt', 'decrypt'],
  );
  await db.put('crypto_keys', { id: COOKIE_KEY_ID, key });
  return key;
}

async function encryptCookies(cookies: chrome.cookies.Cookie[]): Promise<EncryptedCookiePayload> {
  const key = await getOrCreateEncryptionKey();
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const encoded = new TextEncoder().encode(JSON.stringify(cookies));
  const cipher = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, encoded);
  return {
    iv: bytesToBase64(iv),
    data: bytesToBase64(new Uint8Array(cipher)),
  };
}

async function decryptCookies(payload: EncryptedCookiePayload): Promise<chrome.cookies.Cookie[]> {
  const key = await getOrCreateEncryptionKey();
  const iv = base64ToBytes(payload.iv);
  const cipher = base64ToBytes(payload.data);
  const plain = await crypto.subtle.decrypt(
    { name: 'AES-GCM', iv: iv.buffer as ArrayBuffer },
    key,
    cipher.buffer as ArrayBuffer,
  );
  return JSON.parse(new TextDecoder().decode(plain)) as chrome.cookies.Cookie[];
}

async function loadAllRecords(): Promise<StoredProfileRecord[]> {
  const raw = await chrome.storage.local.get(PROFILES_STORAGE_KEY);
  const list = raw[PROFILES_STORAGE_KEY];
  return Array.isArray(list) ? (list as StoredProfileRecord[]) : [];
}

async function saveAllRecords(records: StoredProfileRecord[]): Promise<void> {
  await chrome.storage.local.set({ [PROFILES_STORAGE_KEY]: records });
}

export async function getActiveUserId(): Promise<string | undefined> {
  const cookie = await chrome.cookies.get({
    url: 'https://www.instagram.com/',
    name: 'ds_user_id',
  });
  return cookie?.value;
}

export async function listProfiles(): Promise<ProfileSummary[]> {
  const [records, activeId] = await Promise.all([loadAllRecords(), getActiveUserId()]);
  return records
    .map((r) => ({
      meta: r.meta,
      isActive: Boolean(activeId && r.meta.id === activeId),
    }))
    .sort((a, b) => Number(b.isActive) - Number(a.isActive) || b.meta.lastUsedAt - a.meta.lastUsedAt);
}

export async function saveCurrentProfile(input: {
  label?: string;
  color?: string;
  username?: string;
  fullName?: string;
  avatarUrl?: string;
}): Promise<SavedProfileMeta> {
  const cookies = await chrome.cookies.getAll({ domain: 'instagram.com' });
  const userCookie = cookies.find((c) => c.name === 'ds_user_id');
  const sessionCookie = cookies.find((c) => c.name === 'sessionid');
  if (!userCookie?.value || !sessionCookie?.value) {
    throw new Error('Log into an Instagram account in this browser first.');
  }

  const id = userCookie.value;
  const records = await loadAllRecords();
  const existingIdx = records.findIndex((r) => r.meta.id === id);
  const existingRecord = existingIdx >= 0 ? records[existingIdx] : undefined;
  const prev = existingRecord?.meta;
  const now = Date.now();
  const fallbackColor = PROFILE_COLORS[records.length % PROFILE_COLORS.length] ?? '#10b981';

  const meta: SavedProfileMeta = {
    id,
    username: input.username || prev?.username || `user_${id.slice(-4)}`,
    fullName: input.fullName || prev?.fullName,
    avatarUrl: input.avatarUrl || prev?.avatarUrl,
    label: input.label || prev?.label || (records.length === 0 ? 'Main' : `Account ${records.length + 1}`),
    color: input.color || prev?.color || fallbackColor,
    savedAt: prev?.savedAt ?? now,
    lastUsedAt: now,
  };

  const cookiesEnc = await encryptCookies(cookies);
  const nextRecord: StoredProfileRecord = { meta, cookiesEnc };

  if (existingIdx >= 0) {
    records[existingIdx] = nextRecord;
  } else {
    records.push(nextRecord);
  }
  await saveAllRecords(records);
  return meta;
}

export async function updateProfileMeta(
  profileId: string,
  patch: Partial<Pick<SavedProfileMeta, 'label' | 'color' | 'username' | 'avatarUrl'>>,
): Promise<void> {
  const records = await loadAllRecords();
  const idx = records.findIndex((r) => r.meta.id === profileId);
  const existing = idx >= 0 ? records[idx] : undefined;
  if (!existing) return;
  records[idx] = {
    cookiesEnc: existing.cookiesEnc,
    meta: {
      ...existing.meta,
      ...patch,
      username: patch.username || existing.meta.username,
      label: patch.label || existing.meta.label,
      color: patch.color || existing.meta.color,
    },
  };
  await saveAllRecords(records);
}

export async function deleteProfile(profileId: string): Promise<void> {
  const records = await loadAllRecords();
  const next = records.filter((r) => r.meta.id !== profileId);
  await saveAllRecords(next);
}

export async function switchToProfile(profileId: string): Promise<SavedProfileMeta> {
  const records = await loadAllRecords();
  const target = records.find((r) => r.meta.id === profileId);
  if (!target) {
    throw new Error('Saved profile not found.');
  }

  // Backup current session first if it already exists in the vault so tokens stay fresh
  const activeId = await getActiveUserId();
  if (activeId && activeId !== profileId) {
    const activeRecord = records.find((r) => r.meta.id === activeId);
    if (activeRecord) {
      const currentCookies = await chrome.cookies.getAll({ domain: 'instagram.com' });
      if (currentCookies.some((c) => c.name === 'sessionid')) {
        activeRecord.cookiesEnc = await encryptCookies(currentCookies);
        activeRecord.meta.lastUsedAt = Date.now();
      }
    }
  }

  const targetCookies = await decryptCookies(target.cookiesEnc);
  const existingCookies = await chrome.cookies.getAll({ domain: 'instagram.com' });

  // Clear existing instagram.com cookies
  await Promise.all(
    existingCookies.map((c) => {
      const host = c.domain.startsWith('.') ? c.domain.slice(1) : c.domain;
      const url = `https://${host}${c.path || '/'}`;
      return chrome.cookies.remove({ url, name: c.name, storeId: c.storeId });
    }),
  );

  // Restore target cookies
  for (const c of targetCookies) {
    const host = c.domain.startsWith('.') ? c.domain.slice(1) : c.domain;
    const details: chrome.cookies.SetDetails = {
      url: `https://${host}${c.path || '/'}`,
      name: c.name,
      value: c.value,
      path: c.path || '/',
      secure: c.secure,
      httpOnly: c.httpOnly,
      sameSite: c.sameSite,
      storeId: c.storeId,
    };
    if (!c.hostOnly && c.domain) {
      details.domain = c.domain;
    }
    if (!c.session && typeof c.expirationDate === 'number') {
      details.expirationDate = c.expirationDate;
    }
    try {
      await chrome.cookies.set(details);
    } catch {
      // Skip restricted/expired cookie variants cleanly
    }
  }

  target.meta.lastUsedAt = Date.now();
  await saveAllRecords(records);

  // Reload active Instagram tabs so the switched session takes effect immediately
  const tabs = await chrome.tabs.query({ url: 'https://www.instagram.com/*' });
  await Promise.all(
    tabs.map((tab) => (typeof tab.id === 'number' ? chrome.tabs.reload(tab.id) : Promise.resolve())),
  );

  return target.meta;
}
