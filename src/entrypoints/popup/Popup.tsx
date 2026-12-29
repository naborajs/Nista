import React, { useEffect, useState } from 'react';
import { ExternalLink, EyeOff, Focus, Ghost, Moon, Settings, ShieldCheck, Sun } from 'lucide-react';
import { countActiveFeatures, DEFAULT_SETTINGS } from '../../shared/constants';
import { countSavedStoriesToday, getAutoSaveStatusKey, getTrackedUsersForAccount, normalizeUsername } from '../../shared/autosave';
import type { AutoSaveAccountStatus, AutoSavedStoryRecord, NistaSettings, NistaTheme, ProfileSummary } from '../../shared/types';
import type { SettingsPatch } from '../../storage/settings';

const THEME_ORDER: NistaTheme[] = [
  'royal-dark',
  'royal-black',
  'cream-white',
  'coral-light',
  'coral-dark',
];

const THEME_NAMES: Record<NistaTheme, string> = {
  'royal-dark': 'Royal Dark',
  'royal-black': 'Royal Black',
  'cream-white': 'Cream White',
  'coral-light': 'Coral Light',
  'coral-dark': 'Coral Dark',
};

interface Palette {
  bg: string;
  card: string;
  fg: string;
  muted: string;
  border: string;
  accentBg: string;
  accentFg: string;
  isLight: boolean;
  pillRadius: number;
}

function getPalette(theme: NistaTheme): Palette {
  switch (theme) {
    case 'royal-black':
      return {
        bg: '#000000',
        card: '#080808',
        fg: '#ffffff',
        muted: '#8a8a92',
        border: 'rgba(255,255,255,0.1)',
        accentBg: '#ffffff',
        accentFg: '#000000',
        isLight: false,
        pillRadius: 8,
      };
    case 'cream-white':
      return {
        bg: '#f7f4ee',
        card: '#fcfaf6',
        fg: '#141414',
        muted: '#6b665f',
        border: '#dfd9ce',
        accentBg: '#141414',
        accentFg: '#f7f4ee',
        isLight: true,
        pillRadius: 8,
      };
    case 'coral-light':
      return {
        bg: '#fcfcfc',
        card: '#ffffff',
        fg: '#2a373a',
        muted: '#425659',
        border: '#d0e1e3',
        accentBg: '#ff4f64',
        accentFg: '#ffffff',
        isLight: true,
        pillRadius: 9999,
      };
    case 'coral-dark':
      return {
        bg: '#0f1111',
        card: '#1b1d1d',
        fg: '#fcfcfc',
        muted: '#bababa',
        border: '#2b2d2d',
        accentBg: '#ff4f64',
        accentFg: '#ffffff',
        isLight: false,
        pillRadius: 9999,
      };
    default:
      return {
        bg: '#0e0e11',
        card: '#141418',
        fg: '#f5f5f7',
        muted: '#8e8e96',
        border: 'rgba(255,255,255,0.09)',
        accentBg: '#ffffff',
        accentFg: '#09090b',
        isLight: false,
        pillRadius: 8,
      };
  }
}

type PresetKey = 'basic' | 'recommended' | 'advanced';

function detectActivePreset(s: NistaSettings): PresetKey | null {
  if (
    s.ghost.enabled &&
    s.ghost.hideStorySeen &&
    s.ghost.autoViewOnStoryLike &&
    s.ghost.hideDmSeen &&
    s.ghost.autoMarkReadOnReply &&
    s.ghost.hideTypingStatus &&
    !s.ghost.pauseReelsWatchHistory &&
    !s.ghost.anonymousLive &&
    !s.ghost.strictLockMode &&
    !s.focus.hideReels &&
    !s.focus.hideExplore &&
    !s.focus.hideSuggested &&
    !s.focus.hideHomeFeed &&
    !s.focus.panicBlur &&
    !s.loopGuard.enabled
  ) {
    return 'basic';
  }
  if (
    s.ghost.enabled &&
    s.ghost.hideStorySeen &&
    s.ghost.autoViewOnStoryLike &&
    s.ghost.hideDmSeen &&
    s.ghost.autoMarkReadOnReply &&
    s.ghost.hideTypingStatus &&
    s.ghost.pauseReelsWatchHistory &&
    s.ghost.anonymousLive &&
    s.ghost.disableScreenshotDetection &&
    s.ghost.strictLockMode &&
    s.focus.hideReels &&
    s.focus.hideExplore &&
    s.focus.hideSuggested &&
    s.loopGuard.enabled &&
    s.loopGuard.reelThreshold === 3 &&
    s.downloads.bundleCarouselAsZip &&
    s.downloads.preferPhotoForMusicStories &&
    s.downloads.autoSaveStories &&
    s.vault.enabled &&
    s.vault.trackOwnStoryViewers &&
    s.vault.showInlineViewerTimes &&
    s.vault.trackLikeChanges &&
    s.vault.cacheMediaLocally
  ) {
    return 'advanced';
  }
  if (
    s.ghost.enabled &&
    s.ghost.hideStorySeen &&
    s.ghost.autoViewOnStoryLike &&
    s.ghost.hideDmSeen &&
    s.ghost.autoMarkReadOnReply &&
    s.ghost.hideTypingStatus &&
    s.ghost.pauseReelsWatchHistory &&
    s.ghost.anonymousLive &&
    s.ghost.disableScreenshotDetection &&
    !s.ghost.strictLockMode &&
    !s.focus.hideReels &&
    !s.focus.hideExplore &&
    !s.focus.hideSuggested &&
    !s.focus.hideHomeFeed &&
    !s.focus.panicBlur &&
    s.loopGuard.enabled &&
    s.loopGuard.reelThreshold === 5 &&
    s.downloads.bundleCarouselAsZip &&
    s.downloads.preferPhotoForMusicStories &&
    s.ux.videoControlsEnabled &&
    s.ux.loopStories &&
    s.ux.exactDatesEnabled &&
    s.vault.enabled &&
    s.vault.trackOwnStoryViewers &&
    s.vault.showInlineViewerTimes &&
    s.vault.trackLikeChanges
  ) {
    return 'recommended';
  }
  return null;
}

export const Popup: React.FC = () => {
  const [settings, setSettings] = useState<NistaSettings>(DEFAULT_SETTINGS);
  const [onInstagram, setOnInstagram] = useState(true);
  const [autoStatuses, setAutoStatuses] = useState<Record<string, AutoSaveAccountStatus>>({});
  const [autoSavedRows, setAutoSavedRows] = useState<AutoSavedStoryRecord[]>([]);
  const [activeProfileId, setActiveProfileId] = useState<string | undefined>();

  useEffect(() => {
    chrome.runtime.sendMessage({ type: 'NISTA_GET_SETTINGS' }, (res) => {
      if (chrome.runtime.lastError) return;
      if (res?.ok && res.settings) setSettings(res.settings);
    });
    chrome.runtime.sendMessage({ type: 'NISTA_AUTOSAVE_STATUS' }, (res) => {
      if (chrome.runtime.lastError) return;
      if (res?.ok) {
        if (res.statuses) setAutoStatuses(res.statuses);
        if (res.saved) setAutoSavedRows(res.saved);
      }
    });
    chrome.runtime.sendMessage({ type: 'NISTA_PROFILES_LIST' }, (res) => {
      if (chrome.runtime.lastError) return;
      if (res?.ok && Array.isArray(res.profiles)) {
        const active = (res.profiles as ProfileSummary[]).find((p) => p.isActive);
        if (active?.meta?.id) setActiveProfileId(active.meta.id);
      }
    });
    chrome.tabs?.query({ active: true, currentWindow: true }, (tabs) => {
      const url = tabs?.[0]?.url || '';
      try {
        const host = new URL(url).hostname;
        setOnInstagram(host === 'www.instagram.com' || host === 'instagram.com');
      } catch {
        setOnInstagram(false);
      }
    });
  }, []);

  const update = (patch: SettingsPatch) => {
    chrome.runtime.sendMessage({ type: 'NISTA_UPDATE_SETTINGS', patch }, (res) => {
      if (res?.ok && res.settings) setSettings(res.settings);
    });
  };

  const applyPreset = (preset: PresetKey) => {
    if (preset === 'basic') {
      update({
        ghost: {
          enabled: true,
          hideStorySeen: true,
          autoViewOnStoryLike: true,
          hideDmSeen: true,
          autoMarkReadOnReply: true,
          hideTypingStatus: true,
          pauseReelsWatchHistory: false,
          anonymousLive: false,
          strictLockMode: false,
        },
        focus: {
          hideReels: false,
          hideExplore: false,
          hideSuggested: false,
          hideHomeFeed: false,
          panicBlur: false,
        },
        loopGuard: { enabled: false },
      });
    } else if (preset === 'recommended') {
      update({
        ghost: {
          enabled: true,
          hideStorySeen: true,
          autoViewOnStoryLike: true,
          hideDmSeen: true,
          autoMarkReadOnReply: true,
          hideTypingStatus: true,
          pauseReelsWatchHistory: true,
          anonymousLive: true,
          disableScreenshotDetection: true,
          strictLockMode: false,
        },
        focus: {
          hideReels: false,
          hideExplore: false,
          hideSuggested: false,
          hideHomeFeed: false,
          panicBlur: false,
        },
        loopGuard: { enabled: true, reelThreshold: 5 },
        downloads: { bundleCarouselAsZip: true, preferPhotoForMusicStories: true },
        ux: { videoControlsEnabled: true, loopStories: true, exactDatesEnabled: true },
        vault: { enabled: true, trackOwnStoryViewers: true, showInlineViewerTimes: true, trackLikeChanges: true },
      });
    } else {
      update({
        ghost: {
          enabled: true,
          hideStorySeen: true,
          autoViewOnStoryLike: true,
          hideDmSeen: true,
          autoMarkReadOnReply: true,
          hideTypingStatus: true,
          pauseReelsWatchHistory: true,
          anonymousLive: true,
          disableScreenshotDetection: true,
          strictLockMode: true,
        },
        focus: { hideReels: true, hideExplore: true, hideSuggested: true },
        loopGuard: { enabled: true, reelThreshold: 3 },
        downloads: { bundleCarouselAsZip: true, preferPhotoForMusicStories: true, autoSaveStories: true },
        vault: { enabled: true, trackOwnStoryViewers: true, showInlineViewerTimes: true, trackLikeChanges: true, cacheMediaLocally: true },
      });
    }
  };

  const theme: NistaTheme = settings.focus.theme || (settings.focus.oledDark ? 'royal-black' : 'royal-dark');
  const rawPalette = getPalette(theme);
  const p: Palette = onInstagram
    ? rawPalette
    : {
        bg: '#101012',
        card: '#161619',
        fg: '#c9cbd1',
        muted: '#7c8089',
        border: 'rgba(255,255,255,0.1)',
        accentBg: '#d4d4d8',
        accentFg: '#101012',
        isLight: false,
        pillRadius: rawPalette.pillRadius,
      };
  const counts = countActiveFeatures(settings);
  const focusOn = settings.focus.hideReels || settings.focus.hideExplore || settings.focus.hideHomeFeed;
  const activePreset = detectActivePreset(settings);
  const trackedUsers = getTrackedUsersForAccount(settings.downloads, activeProfileId);
  const autoSaveToday = trackedUsers.reduce(
    (sum, u) => sum + countSavedStoriesToday(autoSavedRows, u, Date.now(), settings.ux.timeZone),
    0,
  );
  const autoSaveIssue = trackedUsers.some((u) => {
    const key = normalizeUsername(u);
    const st = autoStatuses[getAutoSaveStatusKey(key, activeProfileId)] || autoStatuses[key];
    return st?.lastResult === 'error' || st?.lastResult === 'needs_permission';
  });
  const toggleFocusMode = () => {
    if (focusOn) {
      update({
        focus: {
          hideReels: false,
          hideExplore: false,
          hideSuggested: false,
          hideHomeFeed: false,
        },
      });
    } else {
      update({
        focus: {
          hideReels: true,
          hideExplore: true,
          hideSuggested: true,
        },
      });
    }
  };

  const cycleTheme = () => {
    const next = THEME_ORDER[(THEME_ORDER.indexOf(theme) + 1) % THEME_ORDER.length] ?? 'royal-dark';
    update({ focus: { theme: next } });
  };

  const Row: React.FC<{ label: string; checked: boolean; onToggle: () => void }> = ({
    label,
    checked,
    onToggle,
  }) => (
    <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: '7px 0', borderBottom: `1px solid ${p.border}` }}>
      <span style={{ fontSize: 12, fontWeight: 600 }}>{label}</span>
      <button
        type="button"
        onClick={onToggle}
        aria-label={label}
        aria-pressed={checked}
        style={{
          width: 36,
          height: 20,
          borderRadius: 999,
          border: `1px solid ${checked ? p.accentBg : p.border}`,
          background: checked ? p.accentBg : 'transparent',
          position: 'relative',
          cursor: 'pointer',
          padding: 0,
        }}
      >
        <span
          style={{
            position: 'absolute',
            top: 2,
            left: checked ? 17 : 2,
            width: 14,
            height: 14,
            borderRadius: 999,
            background: checked ? p.accentFg : p.muted,
            transition: 'left 0.14s ease',
          }}
        />
      </button>
    </div>
  );

  return (
    <div
      style={{
        padding: 14,
        fontFamily:
          theme === 'coral-light' || theme === 'coral-dark'
            ? '"Space Grotesk", system-ui, sans-serif'
            : '-apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif',
        background: onInstagram ? p.bg : '#101012',
        color: onInstagram ? p.fg : '#9ca3af',
        opacity: onInstagram ? 1 : 0.78,
        transition: 'background 0.2s ease, color 0.2s ease, opacity 0.2s ease',
      }}
    >
      {/* Header */}
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 10 }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
          <div
            style={{
              width: 30,
              height: 30,
              borderRadius: 8,
              background: onInstagram && settings.ghost.enabled ? p.accentBg : 'transparent',
              border: `1px solid ${p.border}`,
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              color: onInstagram && settings.ghost.enabled ? p.accentFg : p.muted,
            }}
          >
            <Ghost size={16} />
          </div>
          <div>
            <div style={{ fontWeight: 700, fontSize: 14 }}>Nista</div>
            <div style={{ fontSize: 10, color: onInstagram ? p.muted : '#6b7280' }}>
              {onInstagram ? `${counts.active}/${counts.total} active` : 'Idle · Instagram only'}
            </div>
          </div>
        </div>
        <button
          type="button"
          onClick={() => update({ ghost: { enabled: !settings.ghost.enabled } })}
          style={{
            padding: '5px 12px',
            borderRadius: p.pillRadius,
            border: `1px solid ${settings.ghost.enabled ? p.accentBg : p.border}`,
            background: settings.ghost.enabled ? p.accentBg : 'transparent',
            color: settings.ghost.enabled ? p.accentFg : p.fg,
            fontWeight: 700,
            fontSize: 11,
            cursor: 'pointer',
          }}
        >
          {settings.ghost.enabled ? 'Ghost ON' : 'Ghost OFF'}
        </button>
      </div>

      {/* Mode Presets: Basic / Recommended / Advanced */}
      <div
        style={{
          display: 'grid',
          gridTemplateColumns: 'repeat(3, 1fr)',
          gap: 5,
          marginBottom: 10,
          padding: 4,
          borderRadius: p.pillRadius === 9999 ? 9999 : 10,
          border: `1px solid ${p.border}`,
          background: onInstagram ? p.card : '#161618',
        }}
      >
        {(['basic', 'recommended', 'advanced'] as const).map((preset) => {
          const isActive = activePreset === preset;
          return (
            <button
              key={preset}
              type="button"
              aria-pressed={isActive}
              onClick={() => applyPreset(preset)}
              style={{
                padding: '5px 4px',
                borderRadius: p.pillRadius === 9999 ? 9999 : 7,
                border: 'none',
                background: isActive ? p.accentBg : 'transparent',
                color: isActive ? p.accentFg : p.fg,
                opacity: isActive ? 1 : 0.82,
                fontSize: 10,
                fontWeight: 700,
                textTransform: 'capitalize',
                cursor: 'pointer',
                transition: 'background 0.14s ease, color 0.14s ease, opacity 0.14s ease',
              }}
            >
              {preset}
            </button>
          );
        })}
      </div>

      {/* Basic Controls */}
      <Row label="Anonymous Stories" checked={settings.ghost.hideStorySeen} onToggle={() => update({ ghost: { hideStorySeen: !settings.ghost.hideStorySeen } })} />
      <Row label="Anonymous DMs" checked={settings.ghost.hideDmSeen} onToggle={() => update({ ghost: { hideDmSeen: !settings.ghost.hideDmSeen } })} />
      <Row label="Disable Typing" checked={settings.ghost.hideTypingStatus} onToggle={() => update({ ghost: { hideTypingStatus: !settings.ghost.hideTypingStatus } })} />
      <Row
        label="Focus Mode"
        checked={focusOn}
        onToggle={toggleFocusMode}
      />

      {/* Quick Action Bar */}
      <div style={{ marginTop: 10, padding: '6px 9px', borderRadius: p.pillRadius === 9999 ? 12 : 8, border: `1px solid ${autoSaveIssue && settings.downloads.autoSaveStories ? '#f43f5e' : p.border}`, background: p.card, display: 'flex', alignItems: 'center', justifyContent: 'space-between', fontSize: 10.5 }}>
        <span style={{ color: p.muted, fontWeight: 600 }}>Auto-Save Stories</span>
        <span style={{ fontWeight: 700, color: !settings.downloads.autoSaveStories ? p.muted : autoSaveIssue ? '#f43f5e' : p.fg }}>
          {!settings.downloads.autoSaveStories
            ? 'OFF'
            : trackedUsers.length === 0
              ? 'ON · 0 tracked'
              : autoSaveIssue
                ? `Needs check · ${autoSaveToday} today`
                : `${trackedUsers.length} tracked · ${autoSaveToday} today`}
        </span>
      </div>

      <div style={{ display: 'flex', gap: 6, marginTop: 10 }}>
        <button
          type="button"
          aria-pressed={settings.focus.panicBlur}
          onClick={() => update({ focus: { panicBlur: !settings.focus.panicBlur } })}
          style={{
            flex: 1,
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            gap: 4,
            padding: '7px 6px',
            borderRadius: p.pillRadius,
            border: `1px solid ${settings.focus.panicBlur ? p.accentBg : p.border}`,
            background: settings.focus.panicBlur ? p.accentBg : 'transparent',
            color: settings.focus.panicBlur ? p.accentFg : p.fg,
            fontSize: 11,
            fontWeight: 600,
            cursor: 'pointer',
          }}
        >
          <EyeOff size={13} /> Blur
        </button>
        <button
          type="button"
          aria-pressed={focusOn}
          onClick={toggleFocusMode}
          style={{
            flex: 1,
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            gap: 4,
            padding: '7px 6px',
            borderRadius: p.pillRadius,
            border: `1px solid ${focusOn ? p.accentBg : p.border}`,
            background: focusOn ? p.accentBg : 'transparent',
            color: focusOn ? p.accentFg : p.fg,
            fontSize: 11,
            fontWeight: 600,
            cursor: 'pointer',
          }}
        >
          <Focus size={13} /> Focus
        </button>
        <button
          type="button"
          onClick={cycleTheme}
          style={{
            flex: 1.35,
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            gap: 4,
            padding: '7px 6px',
            borderRadius: p.pillRadius,
            border: `1px solid ${p.border}`,
            background: 'transparent',
            color: p.fg,
            fontSize: 11,
            fontWeight: 600,
            cursor: 'pointer',
          }}
        >
          {p.isLight ? <Sun size={13} /> : <Moon size={13} />} {THEME_NAMES[theme]}
        </button>
      </div>

      <div style={{ display: 'flex', gap: 6, marginTop: 8 }}>
        <button
          type="button"
          onClick={() => {
            chrome.tabs?.query({ active: true, currentWindow: true }, async (tabs) => {
              const tab = tabs?.[0];
              if (tab?.id && onInstagram) {
                try {
                  await chrome.tabs.sendMessage(tab.id, { type: 'NISTA_OPEN_SETTINGS_MODAL' });
                } catch {
                  // Content script may need tab reload
                } finally {
                  window.close();
                }
              } else {
                chrome.tabs.create({ url: 'https://www.instagram.com/' });
              }
            });
          }}
          style={{
            flex: 1,
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            gap: 5,
            padding: '8px 10px',
            borderRadius: p.pillRadius,
            border: `1px solid ${p.border}`,
            background: 'transparent',
            color: p.fg,
            fontSize: 11.5,
            fontWeight: 600,
            cursor: 'pointer',
          }}
        >
          <Settings size={13} /> Settings
        </button>
        <button
          type="button"
          onClick={() => chrome.tabs.create({ url: 'https://www.instagram.com/' })}
          style={{
            flex: 1.3,
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            gap: 5,
            padding: '8px 10px',
            borderRadius: p.pillRadius,
            border: `1px solid ${p.accentBg}`,
            background: p.accentBg,
            color: p.accentFg,
            fontSize: 11.5,
            fontWeight: 700,
            cursor: 'pointer',
          }}
        >
          <ExternalLink size={13} /> Open IG
        </button>
      </div>

      <div style={{ marginTop: 9, display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 5, fontSize: 10, color: p.muted }}>
        <ShieldCheck size={11} /> Local-first · Chrome & Brave
      </div>
    </div>
  );
};
