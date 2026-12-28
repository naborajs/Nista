import type { BgMessage } from './types';

export function isExtAlive(): boolean {
  try {
    return Boolean(typeof chrome !== 'undefined' && chrome.runtime && chrome.runtime.id);
  } catch {
    return false;
  }
}

export function safeSendBg<
  T = { ok: boolean; error?: string; [key: string]: unknown },
>(msg: BgMessage): Promise<T> {
  if (!isExtAlive()) {
    return Promise.resolve({ ok: false, error: 'Extension reloaded — refresh this tab.' } as T);
  }
  try {
    const p = chrome.runtime.sendMessage(msg) as Promise<T> | undefined;
    if (!p || typeof p.catch !== 'function') {
      return Promise.resolve({ ok: false, error: 'Extension context unavailable.' } as T);
    }
    return p.catch(() => ({ ok: false, error: 'Extension context unavailable.' }) as T);
  } catch {
    return Promise.resolve({ ok: false, error: 'Extension context invalidated.' } as T);
  }
}
