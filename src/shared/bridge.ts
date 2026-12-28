import { EVENT_ISO_TO_MAIN, EVENT_MAIN_TO_ISO } from './constants';
import type { IsoToMainEvent, MainToIsoEvent } from './types';

export function emitMainToIso(payload: MainToIsoEvent): void {
  try {
    window.dispatchEvent(
      new CustomEvent(EVENT_MAIN_TO_ISO, {
        detail: JSON.stringify(payload),
      }),
    );
  } catch {
    // Never break host page execution
  }
}

export function onMainToIso(handler: (payload: MainToIsoEvent) => void): () => void {
  const listener = (ev: Event) => {
    try {
      const raw = (ev as CustomEvent<string>).detail;
      if (typeof raw !== 'string') return;
      const parsed = JSON.parse(raw) as MainToIsoEvent;
      if (parsed && typeof parsed.kind === 'string') {
        handler(parsed);
      }
    } catch {
      // Ignore malformed events
    }
  };
  window.addEventListener(EVENT_MAIN_TO_ISO, listener);
  return () => window.removeEventListener(EVENT_MAIN_TO_ISO, listener);
}

export function emitIsoToMain(payload: IsoToMainEvent): void {
  try {
    window.dispatchEvent(
      new CustomEvent(EVENT_ISO_TO_MAIN, {
        detail: JSON.stringify(payload),
      }),
    );
  } catch {
    // Ignore errors
  }
}

export function onIsoToMain(handler: (payload: IsoToMainEvent) => void): () => void {
  const listener = (ev: Event) => {
    try {
      const raw = (ev as CustomEvent<string>).detail;
      if (typeof raw !== 'string') return;
      const parsed = JSON.parse(raw) as IsoToMainEvent;
      if (parsed && typeof parsed.kind === 'string') {
        handler(parsed);
      }
    } catch {
      // Ignore malformed events
    }
  };
  window.addEventListener(EVENT_ISO_TO_MAIN, listener);
  return () => window.removeEventListener(EVENT_ISO_TO_MAIN, listener);
}
