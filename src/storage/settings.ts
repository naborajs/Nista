import { DEFAULT_SETTINGS, SETTINGS_STORAGE_KEY, mergeSettings } from '../shared/constants';
import type { NistaSettings } from '../shared/types';

export type SettingsPatch = Partial<{
  [K in keyof NistaSettings]: Partial<NistaSettings[K]>;
}>;

export async function loadSettings(): Promise<NistaSettings> {
  const raw = await chrome.storage.local.get(SETTINGS_STORAGE_KEY);
  const stored = raw[SETTINGS_STORAGE_KEY] as SettingsPatch | undefined;
  return mergeSettings(DEFAULT_SETTINGS, stored);
}

export async function saveSettingsPatch(patch: SettingsPatch): Promise<NistaSettings> {
  const current = await loadSettings();
  const next = mergeSettings(current, patch);
  await chrome.storage.local.set({ [SETTINGS_STORAGE_KEY]: next });
  return next;
}

export function watchSettings(listener: (next: NistaSettings) => void): () => void {
  const onChange = (
    changes: Record<string, chrome.storage.StorageChange>,
    areaName: string,
  ) => {
    if (areaName !== 'local' || !changes[SETTINGS_STORAGE_KEY]) return;
    const val = changes[SETTINGS_STORAGE_KEY].newValue as SettingsPatch | undefined;
    listener(mergeSettings(DEFAULT_SETTINGS, val));
  };
  chrome.storage.onChanged.addListener(onChange);
  return () => chrome.storage.onChanged.removeListener(onChange);
}
