import React, { useEffect, useState } from 'react';
import {
  Activity,
  Archive,
  Download,
  Focus,
  FolderOpen,
  Ghost,
  Palette,
  Trash2,
  X,
} from 'lucide-react';
import { countActiveFeatures } from '../shared/constants';
import {
  countOtherTrackedAccounts,
  countSavedStoriesToday,
  formatAutoSaveStatusLine,
  getAutoSaveStatus,
  getTrackedUsersForAccount,
  normalizeUsername,
  setTrackedUsersForAccount,
} from '../shared/autosave';
import { getActiveIgUserIdFromCookie, timeAgoShort } from '../shared/format';
import { safeSendBg } from '../shared/runtime';
import {
  acquireBulkDownloadDirectory,
  clearRememberedFolder,
  getRememberedFolderStatus,
  isDirectoryPickerSupported,
  regrantRememberedFolderPermission,
  type FolderPermissionState,
} from '../features/folder-writer';
import { checkAutoSaveStoriesForUsers } from '../features/profile-downloader';
import { clearMediaBlobCache, clearStoryViewers } from '../storage/db';
import type {
  AutoSaveAccountStatus,
  AutoSavedStoryRecord,
  NistaSettings,
  NistaTheme,
  ProfileSummary,
} from '../shared/types';
import type { SettingsPatch } from '../storage/settings';

type FolderKey = 'ghost' | 'focus' | 'downloads' | 'vault' | 'appearance';

interface Props {
  settings: NistaSettings;
  activeUsername?: string;
  onUpdate: (patch: SettingsPatch) => void;
  onOpenDiagnostics: () => void;
  onClose: () => void;
}

const ToggleRow: React.FC<{
  title: string;
  info: string;
  value: boolean;
  onChange: (v: boolean) => void;
}> = ({ title, info, value, onChange }) => (
  <div className="nista-row" style={{ padding: '9px 0' }}>
    <div style={{ display: 'inline-flex', alignItems: 'center', minWidth: 0 }}>
      <span style={{ fontWeight: 600, fontSize: 12.5 }}>{title}</span>
      <span className="nista-help-wrap" tabIndex={0}>
        <button type="button" className="nista-help-btn" aria-label={`About ${title}`}>
          ?
        </button>
        <span className="nista-help-tip">{info}</span>
      </span>
    </div>
    <button
      type="button"
      className={`nista-switch ${value ? 'on' : ''}`}
      onClick={() => onChange(!value)}
      aria-label={title}
    >
      <span className="nista-switch-thumb" />
    </button>
  </div>
);

const THEMES: Array<{ id: NistaTheme; name: string; desc: string; bg: string; fg: string; accent?: string }> = [
  { id: 'royal-dark', name: 'ROYAL DARK', desc: '#0e0e11', bg: '#0e0e11', fg: '#f5f5f7' },
  { id: 'royal-black', name: 'ROYAL BLACK', desc: '#000000', bg: '#000000', fg: '#ffffff' },
  { id: 'cream-white', name: 'CREAM WHITE', desc: '#f7f4ee', bg: '#f7f4ee', fg: '#141414' },
  { id: 'coral-light', name: 'CORAL LIGHT', desc: '#fcfcfc', bg: '#fcfcfc', fg: '#2a373a', accent: '#ff4f64' },
  { id: 'coral-dark', name: 'CORAL DARK', desc: '#0f1111', bg: '#0f1111', fg: '#fcfcfc', accent: '#ff4f64' },
];

export const SettingsPanel: React.FC<Props> = ({
  settings,
  activeUsername: activeUsernameProp,
  onUpdate,
  onOpenDiagnostics,
  onClose,
}) => {
  const [folder, setFolder] = useState<FolderKey>('ghost');
  const [newCategory, setNewCategory] = useState('');
  const [newAutoUser, setNewAutoUser] = useState('');
  const [checkingStories, setCheckingStories] = useState(false);
  const [statusLine, setStatusLine] = useState<string | null>(null);
  const [savedFolder, setSavedFolder] = useState<string | null>(null);
  const [folderPerm, setFolderPerm] = useState<FolderPermissionState>('none');
  const [autoStatuses, setAutoStatuses] = useState<Record<string, AutoSaveAccountStatus>>({});
  const [autoSavedRows, setAutoSavedRows] = useState<AutoSavedStoryRecord[]>([]);
  const [detectedUsername, setDetectedUsername] = useState<string | undefined>(activeUsernameProp);
  const [confirmReset, setConfirmReset] = useState<'viewers' | 'autosave' | 'media' | 'downloads' | null>(null);
  const canPickFolder = isDirectoryPickerSupported();
  const counts = countActiveFeatures(settings);

  const loadFolderStatus = () => {
    if (!canPickFolder) return;
    void getRememberedFolderStatus().then((st) => {
      setSavedFolder(st.name);
      setFolderPerm(st.permission);
    });
  };

  const loadAutoSaveStatus = () => {
    void safeSendBg<{
      ok: boolean;
      statuses?: Record<string, AutoSaveAccountStatus>;
      saved?: AutoSavedStoryRecord[];
    }>({ type: 'NISTA_AUTOSAVE_STATUS' }).then((res) => {
      if (res?.ok) {
        if (res.statuses) setAutoStatuses(res.statuses);
        if (res.saved) setAutoSavedRows(res.saved);
      }
    });
  };

  useEffect(() => {
    setDetectedUsername(activeUsernameProp);
  }, [activeUsernameProp]);

  useEffect(() => {
    loadFolderStatus();
    loadAutoSaveStatus();
    if (!activeUsernameProp) {
      void safeSendBg<{ ok: boolean; profiles?: ProfileSummary[] }>({
        type: 'NISTA_PROFILES_LIST',
      }).then((res) => {
        if (!res?.ok || !Array.isArray(res.profiles)) return;
        const active = res.profiles.find((p) => p.isActive);
        if (active?.meta?.username) setDetectedUsername(active.meta.username);
      });
    }
    const onUpdated = () => {
      loadFolderStatus();
      loadAutoSaveStatus();
    };
    window.addEventListener('nista:autosave-updated', onUpdated);
    return () => window.removeEventListener('nista:autosave-updated', onUpdated);
  }, [canPickFolder, activeUsernameProp]);

  const folders: Array<{ id: FolderKey; label: string; icon: React.ReactNode }> = [
    { id: 'ghost', label: 'GHOST', icon: <Ghost size={13} /> },
    { id: 'focus', label: 'FOCUS', icon: <Focus size={13} /> },
    { id: 'downloads', label: 'DOWNLOADS', icon: <Download size={13} /> },
    { id: 'vault', label: 'VAULT', icon: <Archive size={13} /> },
    { id: 'appearance', label: 'APPEARANCE', icon: <Palette size={13} /> },
  ];

  return (
    <div className="nista-drawer-backdrop" onClick={onClose}>
      <div
        className="nista-modal nista-terminal-modal"
        style={{ height: '78vh', width: 'min(760px, 95vw)' }}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="nista-modal-header">
          <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
            <span style={{ fontWeight: 700, fontSize: 13, letterSpacing: '0.08em' }}>
              &gt; NISTA / SETTINGS
            </span>
            <span className="nista-badge solid" style={{ fontVariantNumeric: 'tabular-nums' }}>
              {counts.active}/{counts.total} ON
            </span>
          </div>
          <button type="button" className="nista-btn" onClick={onClose} aria-label="Close">
            <X size={14} />
          </button>
        </div>

        <div className="nista-settings-shell">
          <nav className="nista-settings-nav">
            {folders.map((f) => {
              const fc = counts.byFolder[f.id];
              return (
                <button
                  key={f.id}
                  type="button"
                  className={`nista-nav-item ${folder === f.id ? 'active' : ''}`}
                  onClick={() => {
                    setFolder(f.id);
                    setStatusLine(null);
                    setConfirmReset(null);
                  }}
                  style={{ marginBottom: 3, fontSize: 11.5, letterSpacing: '0.04em' }}
                >
                  {f.icon}
                  <span style={{ flex: 1 }}>[{f.label}]</span>
                  <span className="nista-badge" style={{ fontSize: 9.5, fontVariantNumeric: 'tabular-nums' }}>
                    {fc.active}/{fc.total}
                  </span>
                </button>
              );
            })}

            <div style={{ borderTop: '1px solid var(--n-border)', margin: '10px 4px', paddingTop: 10 }}>
              <button
                type="button"
                className="nista-nav-item"
                style={{ fontSize: 11.5, letterSpacing: '0.04em' }}
                onClick={() => {
                  onClose();
                  onOpenDiagnostics();
                }}
              >
                <Activity size={13} />
                <span>[DIAGNOSTICS]</span>
              </button>
            </div>
          </nav>

          <div className="nista-settings-content">
            {folder === 'ghost' && (
              <>
                <div className="nista-card" style={{ marginBottom: 10 }}>
                  <ToggleRow
                    title="MASTER_GHOST"
                    info="Single key to enable or pause all anonymous viewing and privacy protections globally. Persists automatically across account switches."
                    value={settings.ghost.enabled}
                    onChange={(v) => onUpdate({ ghost: { enabled: v } })}
                  />
                </div>
                <ToggleRow
                  title="Anonymous Stories"
                  info="Blocks story and highlight seen markers (DNR + runtime hook) until you click the manual Eye icon on a Story."
                  value={settings.ghost.hideStorySeen}
                  onChange={(v) => onUpdate({ ghost: { hideStorySeen: v } })}
                />
                <ToggleRow
                  title="Auto-View on Story Like"
                  info="When you like a story, temporarily allows the view receipt for 10s so liking never looks anomalous."
                  value={settings.ghost.autoViewOnStoryLike}
                  onChange={(v) => onUpdate({ ghost: { autoViewOnStoryLike: v } })}
                />
                <ToggleRow
                  title="Anonymous DMs"
                  info="Blocks outgoing DM read receipts across HTTP and WebSocket while allowing thread loading."
                  value={settings.ghost.hideDmSeen}
                  onChange={(v) => onUpdate({ ghost: { hideDmSeen: v } })}
                />
                <ToggleRow
                  title="Auto-Mark Read on Reply"
                  info="Keeps DMs unread while reading; permits one read receipt for that specific thread after you actually send a reply."
                  value={settings.ghost.autoMarkReadOnReply}
                  onChange={(v) => onUpdate({ ghost: { autoMarkReadOnReply: v } })}
                />
                <ToggleRow
                  title="Disable Typing Status"
                  info="Drops outgoing typing indicator packets over REST, GraphQL, and WebSocket while drafting."
                  value={settings.ghost.hideTypingStatus}
                  onChange={(v) => onUpdate({ ghost: { hideTypingStatus: v } })}
                />
                <ToggleRow
                  title="Pause Reels Watch History"
                  info="Blocks explicit Reels seen-state, ads tracking, and client logging beacons without affecting playback."
                  value={settings.ghost.pauseReelsWatchHistory}
                  onChange={(v) => onUpdate({ ghost: { pauseReelsWatchHistory: v } })}
                />
                <ToggleRow
                  title="Anonymous Live"
                  info="Blocks explicit Live heartbeat and viewer-join requests. Note: server-side viewer counts on stream join vary."
                  value={settings.ghost.anonymousLive}
                  onChange={(v) => onUpdate({ ghost: { anonymousLive: v } })}
                />
                <ToggleRow
                  title="Screenshot Shield"
                  info="Suppresses page visibilitychange and PrintScreen telemetry listeners on desktop web."
                  value={settings.ghost.disableScreenshotDetection}
                  onChange={(v) => onUpdate({ ghost: { disableScreenshotDetection: v } })}
                />
                <ToggleRow
                  title="Strict Lock Mode"
                  info="Aggressively blocks unrecognized GraphQL mutations containing seen/read/typing/heartbeat keywords while preserving Queries and sends."
                  value={settings.ghost.strictLockMode}
                  onChange={(v) => onUpdate({ ghost: { strictLockMode: v } })}
                />
              </>
            )}

            {folder === 'focus' && (
              <>
                <ToggleRow
                  title="Reel Loop Guard"
                  info="Triggers a 'You fell into the loop' reminder after scrolling past your Reel limit."
                  value={settings.loopGuard.enabled}
                  onChange={(v) => onUpdate({ loopGuard: { enabled: v } })}
                />
                <div className="nista-row" style={{ padding: '9px 0' }}>
                  <div style={{ display: 'inline-flex', alignItems: 'center' }}>
                    <span style={{ fontWeight: 600, fontSize: 12.5 }}>Reel Limit</span>
                    <span className="nista-help-wrap" tabIndex={0}>
                      <button type="button" className="nista-help-btn" aria-label="About Reel Limit">?</button>
                      <span className="nista-help-tip">Number of distinct Reels scrolled before Loop Guard interrupts you.</span>
                    </span>
                  </div>
                  <input
                    type="number"
                    min={2}
                    max={50}
                    className="nista-input"
                    style={{ width: 68, textAlign: 'center' }}
                    value={settings.loopGuard.reelThreshold}
                    onChange={(e) =>
                      onUpdate({ loopGuard: { reelThreshold: Math.max(2, Number(e.target.value) || 5) } })
                    }
                  />
                </div>
                <div className="nista-row" style={{ padding: '9px 0' }}>
                  <div style={{ display: 'inline-flex', alignItems: 'center' }}>
                    <span style={{ fontWeight: 600, fontSize: 12.5 }}>Snooze (minutes)</span>
                    <span className="nista-help-wrap" tabIndex={0}>
                      <button type="button" className="nista-help-btn" aria-label="About Snooze (minutes)">?</button>
                      <span className="nista-help-tip">How long Loop Guard stays quiet after you click Snooze on the reminder.</span>
                    </span>
                  </div>
                  <input
                    type="number"
                    min={1}
                    max={60}
                    className="nista-input"
                    style={{ width: 68, textAlign: 'center' }}
                    value={settings.loopGuard.snoozeMinutes}
                    onChange={(e) =>
                      onUpdate({
                        loopGuard: {
                          snoozeMinutes: Math.min(60, Math.max(1, Number(e.target.value) || 5)),
                        },
                      })
                    }
                  />
                </div>
                <ToggleRow
                  title="Browser Notification"
                  info="Sends a subtle system notification when Loop Guard trips (useful if Instagram is in another window)."
                  value={settings.loopGuard.showBrowserNotification}
                  onChange={(v) => onUpdate({ loopGuard: { showBrowserNotification: v } })}
                />
                <ToggleRow
                  title="Hide Reels Tab"
                  info="Removes the Reels navigation shortcut from Instagram links."
                  value={settings.focus.hideReels}
                  onChange={(v) => onUpdate({ focus: { hideReels: v } })}
                />
                <ToggleRow
                  title="Hide Explore Tab"
                  info="Hides the Explore discovery shortcut."
                  value={settings.focus.hideExplore}
                  onChange={(v) => onUpdate({ focus: { hideExplore: v } })}
                />
                <ToggleRow
                  title="Hide Suggested"
                  info="Hides suggested accounts and follow prompts."
                  value={settings.focus.hideSuggested}
                  onChange={(v) => onUpdate({ focus: { hideSuggested: v } })}
                />
                <ToggleRow
                  title="Hide Home Feed"
                  info="Hides Home timeline posts so you stay focused on research, DMs, or specific profiles."
                  value={settings.focus.hideHomeFeed}
                  onChange={(v) => onUpdate({ focus: { hideHomeFeed: v } })}
                />
                <ToggleRow
                  title="Blur Mode (Alt+Shift+B)"
                  info="Blurs Instagram content until hovered. Great for screen sharing and public browsing."
                  value={settings.focus.panicBlur}
                  onChange={(v) => onUpdate({ focus: { panicBlur: v } })}
                />
                <ToggleRow
                  title="Blur Chats & Search Names"
                  info="When ON (default), Blur Mode also blurs DM threads, open chats, and search results until hovered. Turn OFF to keep DMs readable while media stays blurred."
                  value={settings.focus.panicBlurChats !== false}
                  onChange={(v) => onUpdate({ focus: { panicBlurChats: v } })}
                />
                <div className="nista-row" style={{ flexDirection: 'column', alignItems: 'stretch', gap: 6 }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                    <div style={{ display: 'inline-flex', alignItems: 'center', fontWeight: 600, fontSize: 12.5 }}>
                      <span>Blur Density</span>
                      <span className="nista-help-wrap" tabIndex={0}>
                        <button type="button" className="nista-help-btn" aria-label="About Blur Density">?</button>
                        <span className="nista-help-tip">Controls how strong the privacy blur is (4px light to 30px heavy).</span>
                      </span>
                    </div>
                    <span className="nista-muted" style={{ fontSize: 11, fontVariantNumeric: 'tabular-nums' }}>
                      {settings.focus.blurDensity || 10}px
                    </span>
                  </div>
                  <input
                    type="range"
                    min={4}
                    max={30}
                    step={1}
                    value={settings.focus.blurDensity || 10}
                    onChange={(e) => onUpdate({ focus: { blurDensity: Number(e.target.value) } })}
                    style={{ width: '100%', accentColor: 'var(--n-accent)' }}
                  />
                </div>
                <ToggleRow
                  title="Auto-Blur on Screen Share"
                  info="ON by default. Automatically turns on Blur Mode when browser tab capture (chrome.tabCapture) or getDisplayMedia screen sharing starts on Instagram. Toggle off from the sidebar Blur Mode button or Alt+Shift+B. Note: Chrome does not expose desktop Zoom/Discord or other-tab Meet shares to extensions — press Alt+Shift+B before sharing there."
                  value={settings.focus.autoBlurOnScreenShare !== false}
                  onChange={(v) => onUpdate({ focus: { autoBlurOnScreenShare: v } })}
                />
                <ToggleRow
                  title="Auto-Blur on Screenshot"
                  info="Automatically enables Blur Mode if PrintScreen, Win+Shift+S, Ctrl+Shift+S, Cmd+Shift+3/4/5, or Print preview is triggered. Shows a one-click Turn off blur button."
                  value={settings.focus.autoBlurOnScreenshot !== false}
                  onChange={(v) => onUpdate({ focus: { autoBlurOnScreenshot: v } })}
                />
                <ToggleRow
                  title="Auto-Blur on Screensaver / Lock"
                  info="Automatically enables Blur Mode when your OS screensaver/lock triggers so Instagram opens blurred when you return."
                  value={settings.focus.autoBlurOnIdleLock !== false}
                  onChange={(v) => onUpdate({ focus: { autoBlurOnIdleLock: v } })}
                />
              </>
            )}

            {folder === 'downloads' && (
              <>
                <div className="nista-card" style={{ marginBottom: 10 }}>
                  <div className="nista-row" style={{ padding: '4px 0' }}>
                    <div style={{ display: 'inline-flex', alignItems: 'center', gap: 6, minWidth: 0 }}>
                      <FolderOpen size={14} />
                      <div style={{ minWidth: 0 }}>
                        <div style={{ display: 'inline-flex', alignItems: 'center' }}>
                          <span style={{ fontWeight: 600, fontSize: 12.5 }}>Download Folder</span>
                          <span className="nista-help-wrap" tabIndex={0}>
                            <button type="button" className="nista-help-btn" aria-label="About Download Folder">?</button>
                            <span className="nista-help-tip">Pick one folder once (e.g. Downloads/Nista) for 100% silent Auto-Save & bulk downloads — bypasses Brave's "Ask where to save each file" dialog. Subfolders: Stories/@user/AutoSaved/, Posts/@user/, Reels/@user/, Highlights/@user/.</span>
                          </span>
                        </div>
                        <div
                          className="nista-muted"
                          style={{
                            fontSize: 11,
                            overflow: 'hidden',
                            textOverflow: 'ellipsis',
                            whiteSpace: 'nowrap',
                            color:
                              savedFolder && folderPerm !== 'granted'
                                ? 'var(--n-danger)'
                                : undefined,
                          }}
                        >
                          {savedFolder
                            ? folderPerm === 'granted'
                              ? `${savedFolder}/ (silent auto-save active)`
                              : `${savedFolder}/ — click ALLOW to resume silent auto-save after restart`
                            : 'Downloads/Nista/ — choose folder for silent auto-save'}
                        </div>
                      </div>
                    </div>
                    {canPickFolder && (
                      <div style={{ display: 'inline-flex', gap: 6, flexShrink: 0 }}>
                        {savedFolder && folderPerm !== 'granted' && (
                          <button
                            type="button"
                            className="nista-btn primary"
                            onClick={async () => {
                              const res = await regrantRememberedFolderPermission();
                              if (res.status === 'granted') {
                                setSavedFolder(res.handle.name);
                                setFolderPerm('granted');
                                setStatusLine(`Folder "${res.handle.name}/" unlocked — checking today's stories…`);
                                const run = await checkAutoSaveStoriesForUsers(settings.downloads, { force: true });
                                loadAutoSaveStatus();
                                setStatusLine(
                                  `Folder "${res.handle.name}/" active · checked ${run.checked} · saved ${run.saved} new.`,
                                );
                              } else {
                                setFolderPerm(res.status === 'unsupported' ? 'none' : 'prompt');
                                setStatusLine('Permission was not granted — click ALLOW again or CHOOSE a folder.');
                              }
                            }}
                          >
                            ALLOW
                          </button>
                        )}
                        <button
                          type="button"
                          className="nista-btn"
                          onClick={async () => {
                            const res = await acquireBulkDownloadDirectory({ forcePick: true });
                            if (res.status === 'granted') {
                              setSavedFolder(res.handle.name);
                              setFolderPerm('granted');
                              setStatusLine(`Download folder set to "${res.handle.name}/".`);
                            }
                          }}
                        >
                          {savedFolder ? 'CHANGE' : 'CHOOSE'}
                        </button>
                        {savedFolder && (
                          <button
                            type="button"
                            className="nista-btn"
                            onClick={async () => {
                              await clearRememberedFolder();
                              setSavedFolder(null);
                              setFolderPerm('none');
                              setStatusLine('Reset to default Downloads/Nista/.');
                            }}
                          >
                            RESET
                          </button>
                        )}
                      </div>
                    )}
                  </div>
                </div>
                <ToggleRow
                  title="Clean Photo for Music Stories"
                  info="1-click Save grabs a clean still image instead of a 30s looping music video on music-over-photo stories."
                  value={settings.downloads.preferPhotoForMusicStories}
                  onChange={(v) => onUpdate({ downloads: { preferPhotoForMusicStories: v } })}
                />
                <ToggleRow
                  title="Bundle Multi-Files as ZIP"
                  info="Downloads carousels and bulk profile media as one .zip file so Brave/Chrome never asks for a save location per item."
                  value={settings.downloads.bundleCarouselAsZip}
                  onChange={(v) => onUpdate({ downloads: { bundleCarouselAsZip: v } })}
                />
                <ToggleRow
                  title="Ask Folder Before Saving"
                  info="When ON, prompts category/mode popover before saving. OFF = instant 1-click download."
                  value={settings.downloads.promptCategoryOnClick}
                  onChange={(v) => onUpdate({ downloads: { promptCategoryOnClick: v } })}
                />
                <ToggleRow
                  title="Auto-Save Stories"
                  info="Silently saves unseen stories from tracked accounts in the background without sending any view receipt."
                  value={settings.downloads.autoSaveStories}
                  onChange={(v) => onUpdate({ downloads: { autoSaveStories: v } })}
                />

                <div className="nista-row" style={{ padding: '9px 0' }}>
                  <span style={{ fontWeight: 600, fontSize: 12.5 }}>Default Folder</span>
                  <select
                    className="nista-input"
                    style={{ width: 150 }}
                    value={settings.downloads.defaultCategory}
                    onChange={(e) => onUpdate({ downloads: { defaultCategory: e.target.value } })}
                  >
                    {settings.downloads.categories.map((c) => (
                      <option key={c} value={c}>{c}</option>
                    ))}
                  </select>
                </div>

                <div style={{ display: 'flex', gap: 6, marginTop: 8 }}>
                  <input
                    className="nista-input"
                    placeholder="Add folder category..."
                    value={newCategory}
                    onChange={(e) => setNewCategory(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key !== 'Enter') return;
                      const clean = newCategory.trim();
                      if (!clean || settings.downloads.categories.includes(clean)) return;
                      onUpdate({ downloads: { categories: [...settings.downloads.categories, clean] } });
                      setNewCategory('');
                    }}
                  />
                  <button
                    type="button"
                    className="nista-btn"
                    onClick={() => {
                      const clean = newCategory.trim();
                      if (!clean || settings.downloads.categories.includes(clean)) return;
                      onUpdate({ downloads: { categories: [...settings.downloads.categories, clean] } });
                      setNewCategory('');
                    }}
                  >
                    + ADD
                  </button>
                </div>

                <div className="nista-section-label" style={{ paddingLeft: 0, marginTop: 14 }}>
                  [AUTO_SAVE_TRACKED_ACCOUNTS]
                </div>
                {(() => {
                  const activeOwnerId = getActiveIgUserIdFromCookie();
                  const trackedList = getTrackedUsersForAccount(settings.downloads, activeOwnerId);
                  const other = countOtherTrackedAccounts(settings.downloads, activeOwnerId);
                  const todayTotal = trackedList.reduce(
                    (sum, u) => sum + countSavedStoriesToday(autoSavedRows, u, Date.now(), settings.ux.timeZone),
                    0,
                  );
                  const issueCount = trackedList.filter((u) => {
                    const st = getAutoSaveStatus(autoStatuses, u, activeOwnerId);
                    return st?.lastResult === 'error' || st?.lastResult === 'needs_permission';
                  }).length;
                  const accountLabel = detectedUsername
                    ? activeOwnerId
                      ? `@${detectedUsername} (ID ${activeOwnerId})`
                      : `@${detectedUsername}`
                    : activeOwnerId
                      ? `ID ${activeOwnerId}`
                      : 'active account';
                  const addTrackedUser = () => {
                    const clean = normalizeUsername(newAutoUser);
                    if (!clean || trackedList.includes(clean)) return;
                    const patch = setTrackedUsersForAccount(
                      settings.downloads,
                      activeOwnerId,
                      [...trackedList, clean],
                    );
                    onUpdate({ downloads: patch });
                    setNewAutoUser('');
                  };
                  return (
                    <>
                      <div className="nista-muted" style={{ fontSize: 10.5, marginBottom: 6 }}>
                        Checks on Instagram open · list for {accountLabel}
                        {trackedList.length > 0 ? ` · ${todayTotal} saved today` : ''}
                        {issueCount > 0 ? ` · ${issueCount} need${issueCount === 1 ? 's' : ''} attention` : ''}
                        {other.accountCount > 0
                          ? ` · ${other.accountCount} other account${other.accountCount > 1 ? 's' : ''} isolated`
                          : ''}
                      </div>
                      <div style={{ display: 'flex', gap: 6 }}>
                        <input
                          className="nista-input"
                          placeholder="@username"
                          value={newAutoUser}
                          onChange={(e) => setNewAutoUser(e.target.value)}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter') addTrackedUser();
                          }}
                        />
                        <button type="button" className="nista-btn" onClick={addTrackedUser}>
                          TRACK
                        </button>
                        <button
                          type="button"
                          className="nista-btn primary"
                          disabled={checkingStories || trackedList.length === 0}
                          onClick={async () => {
                            setCheckingStories(true);
                            setStatusLine('Checking tracked accounts for this profile…');
                            const res = await checkAutoSaveStoriesForUsers(settings.downloads, {
                              force: true,
                            });
                            loadAutoSaveStatus();
                            loadFolderStatus();
                            setCheckingStories(false);
                            const permHint =
                              savedFolder && folderPerm !== 'granted'
                                ? ' · click ALLOW above to unlock silent auto-save'
                                : '';
                            setStatusLine(
                              `Checked ${res.checked} · saved ${res.saved} new${res.failed ? ` · ${res.failed} failed (will retry)` : ''}${permHint}.`,
                            );
                          }}
                        >
                          {checkingStories ? '...' : 'RUN'}
                        </button>
                      </div>
                      {statusLine && <div className="nista-muted" style={{ marginTop: 5 }}>{statusLine}</div>}
                      {(autoSavedRows.length > 0 || issueCount > 0) && (
                        <div className="nista-row" style={{ padding: '8px 0 2px', borderBottom: 'none' }}>
                          <span className="nista-muted" style={{ fontSize: 10.5 }}>
                            Reset auto-save check errors & saved history log (keeps tracked users & files)
                          </span>
                          {confirmReset === 'autosave' ? (
                            <div style={{ display: 'inline-flex', gap: 5, flexShrink: 0 }}>
                              <button
                                type="button"
                                className="nista-btn danger"
                                onClick={async () => {
                                  await safeSendBg({ type: 'NISTA_AUTOSAVE_CLEAR_HISTORY' });
                                  setConfirmReset(null);
                                  loadAutoSaveStatus();
                                  setStatusLine('Auto-save check state & history reset. Tracked users preserved.');
                                }}
                              >
                                CONFIRM
                              </button>
                              <button
                                type="button"
                                className="nista-btn"
                                onClick={() => setConfirmReset(null)}
                              >
                                CANCEL
                              </button>
                            </div>
                          ) : (
                            <button
                              type="button"
                              className="nista-btn"
                              onClick={() => setConfirmReset('autosave')}
                            >
                              RESET LOG
                            </button>
                          )}
                        </div>
                      )}
                      {trackedList.length === 0 && (
                        <div className="nista-muted" style={{ fontSize: 11, marginTop: 6 }}>
                          No accounts tracked under this Instagram profile yet.
                        </div>
                      )}
                      {trackedList.length > 0 && (
                        <div style={{ display: 'flex', flexDirection: 'column', gap: 5, marginTop: 8 }}>
                          {trackedList.map((u) => {
                            const key = normalizeUsername(u);
                            const st = getAutoSaveStatus(autoStatuses, key, activeOwnerId);
                            const line = formatAutoSaveStatusLine(
                              st,
                              autoSavedRows,
                              key,
                              settings.ux.timeZone,
                            );
                            return (
                              <div
                                key={u}
                                style={{
                                  display: 'flex',
                                  alignItems: 'center',
                                  justifyContent: 'space-between',
                                  gap: 8,
                                  padding: '5px 8px',
                                  borderRadius: 4,
                                  border: '1px solid var(--n-border)',
                                  background: 'var(--n-bg-elev)',
                                  fontSize: 11,
                                }}
                              >
                                <div style={{ minWidth: 0 }}>
                                  <div style={{ fontWeight: 700 }}>@{key}</div>
                                  <div
                                    style={{
                                      fontSize: 10,
                                      color:
                                        st?.lastResult === 'error' || st?.lastResult === 'needs_permission'
                                          ? 'var(--n-danger)'
                                          : 'var(--n-muted)',
                                    }}
                                  >
                                    {line}
                                    {st?.lastCheckedAt ? ` · ${timeAgoShort(st.lastCheckedAt)}` : ''}
                                  </div>
                                </div>
                                <button
                                  type="button"
                                  onClick={() => {
                                    const patch = setTrackedUsersForAccount(
                                      settings.downloads,
                                      activeOwnerId,
                                      trackedList.filter((x) => x !== u),
                                    );
                                    onUpdate({ downloads: patch });
                                  }}
                                  style={{ background: 'none', border: 'none', color: 'var(--n-muted)', cursor: 'pointer', padding: '0 4px', fontWeight: 700, fontSize: 13 }}
                                  title={`Stop tracking @${key} on this account`}
                                >
                                  ×
                                </button>
                              </div>
                            );
                          })}
                        </div>
                      )}
                    </>
                  );
                })()}
              </>
            )}

            {folder === 'vault' && (
              <>
                <ToggleRow
                  title="Anti-Delete DM Vault"
                  info="Persists incoming and outgoing DMs in local IndexedDB so unsent messages stay readable with timestamp."
                  value={settings.vault.enabled}
                  onChange={(v) => onUpdate({ vault: { enabled: v } })}
                />
                <ToggleRow
                  title="Track Story Viewers"
                  info="Records each viewer's first-detected timestamp when you open your Story's Viewers list."
                  value={settings.vault.trackOwnStoryViewers}
                  onChange={(v) => onUpdate({ vault: { trackOwnStoryViewers: v } })}
                />
                <ToggleRow
                  title="Inline Viewer Timestamps"
                  info="Displays the detected timestamp directly inside the empty right space of Instagram's native Viewers dialog."
                  value={settings.vault.showInlineViewerTimes}
                  onChange={(v) => onUpdate({ vault: { showInlineViewerTimes: v } })}
                />
                <ToggleRow
                  title="Track Like / Unlike Changes"
                  info="Flags viewers who previously liked your story and later unliked it inside the Viewers dialog and Vault."
                  value={settings.vault.trackLikeChanges}
                  onChange={(v) => onUpdate({ vault: { trackLikeChanges: v } })}
                />
                <ToggleRow
                  title="Ghost Story History"
                  info="Logs stories viewed while Ghost Mode was protecting your account locally."
                  value={settings.vault.keepStoryGhostHistory}
                  onChange={(v) => onUpdate({ vault: { keepStoryGhostHistory: v } })}
                />
                <ToggleRow
                  title="Local DM Media Cache"
                  info="Caches small images and voice notes locally before Instagram CDN links expire."
                  value={settings.vault.cacheMediaLocally}
                  onChange={(v) => onUpdate({ vault: { cacheMediaLocally: v } })}
                />
                <div className="nista-row" style={{ padding: '12px 0' }}>
                  <span style={{ fontSize: 12, color: 'var(--n-muted)' }}>Reset Story Viewer timestamps to start fresh</span>
                  {confirmReset === 'viewers' ? (
                    <div style={{ display: 'inline-flex', gap: 5, flexShrink: 0 }}>
                      <button
                        type="button"
                        className="nista-btn danger"
                        onClick={async () => {
                          await clearStoryViewers();
                          setConfirmReset(null);
                          window.dispatchEvent(new CustomEvent('nista:counts-changed'));
                          setStatusLine('Story viewer timestamps cleared — fresh capture starts next open.');
                        }}
                      >
                        CONFIRM
                      </button>
                      <button type="button" className="nista-btn" onClick={() => setConfirmReset(null)}>
                        CANCEL
                      </button>
                    </div>
                  ) : (
                    <button
                      type="button"
                      className="nista-btn danger"
                      onClick={() => setConfirmReset('viewers')}
                    >
                      <Trash2 size={12} /> RESET
                    </button>
                  )}
                </div>
                <div className="nista-row" style={{ padding: '10px 0' }}>
                  <span style={{ fontSize: 12, color: 'var(--n-muted)' }}>Clear cached DM media blobs (keeps message text)</span>
                  {confirmReset === 'media' ? (
                    <div style={{ display: 'inline-flex', gap: 5, flexShrink: 0 }}>
                      <button
                        type="button"
                        className="nista-btn danger"
                        onClick={async () => {
                          await clearMediaBlobCache();
                          setConfirmReset(null);
                          window.dispatchEvent(new CustomEvent('nista:counts-changed'));
                          setStatusLine('Cached media blobs cleared.');
                        }}
                      >
                        CONFIRM
                      </button>
                      <button type="button" className="nista-btn" onClick={() => setConfirmReset(null)}>
                        CANCEL
                      </button>
                    </div>
                  ) : (
                    <button
                      type="button"
                      className="nista-btn"
                      onClick={() => setConfirmReset('media')}
                    >
                      <Trash2 size={12} /> CLEAR CACHE
                    </button>
                  )}
                </div>
                <div className="nista-row" style={{ padding: '10px 0' }}>
                  <span style={{ fontSize: 12, color: 'var(--n-muted)' }}>Clear completed download history log (keeps files on disk)</span>
                  {confirmReset === 'downloads' ? (
                    <div style={{ display: 'inline-flex', gap: 5, flexShrink: 0 }}>
                      <button
                        type="button"
                        className="nista-btn danger"
                        onClick={async () => {
                          await safeSendBg({ type: 'NISTA_CLEAR_DOWNLOAD_LOG' });
                          setConfirmReset(null);
                          window.dispatchEvent(new CustomEvent('nista:counts-changed'));
                          setStatusLine('Download history log cleared (files on disk untouched).');
                        }}
                      >
                        CONFIRM
                      </button>
                      <button type="button" className="nista-btn" onClick={() => setConfirmReset(null)}>
                        CANCEL
                      </button>
                    </div>
                  ) : (
                    <button
                      type="button"
                      className="nista-btn"
                      onClick={() => setConfirmReset('downloads')}
                    >
                      <Trash2 size={12} /> CLEAR LOG
                    </button>
                  )}
                </div>
                {statusLine && <div className="nista-muted">{statusLine}</div>}
              </>
            )}

            {folder === 'appearance' && (
              <>
                <div className="nista-theme-grid" style={{ marginBottom: 14 }}>
                  {THEMES.map((t) => (
                    <button
                      key={t.id}
                      type="button"
                      className={`nista-theme-swatch ${settings.focus.theme === t.id ? 'active' : ''}`}
                      style={{ background: t.bg, color: t.fg }}
                      onClick={() => onUpdate({ focus: { theme: t.id } })}
                    >
                      <div style={{ display: 'flex', alignItems: 'center', gap: 5, fontWeight: 700, fontSize: 11 }}>
                        {t.accent && (
                          <span style={{ width: 8, height: 8, borderRadius: 999, background: t.accent, display: 'inline-block' }} />
                        )}
                        {t.name}
                      </div>
                      <div style={{ fontSize: 9.5, opacity: 0.7 }}>{t.desc}</div>
                    </button>
                  ))}
                </div>

                <ToggleRow
                  title="Show Instagram Sidebar"
                  info="OFF hides Instagram's duplicate native left sidebar so only Nista's single hover-expand rail appears."
                  value={settings.ux.showInstagramSidebar}
                  onChange={(v) => onUpdate({ ux: { showInstagramSidebar: v } })}
                />
                <ToggleRow
                  title="Hover-Rail Collapse"
                  info="ON keeps Nista as a sleek 64px icon rail that expands to 228px on hover. OFF pins the sidebar open with drag-resize."
                  value={settings.ux.sidebarCollapsed}
                  onChange={(v) => onUpdate({ ux: { sidebarCollapsed: v } })}
                />
                <ToggleRow
                  title="Hover Video Controls"
                  info="Reveals top draggable seek bar, Repost, Pin, Open Raw Tab, and Download only on hover."
                  value={settings.ux.videoControlsEnabled}
                  onChange={(v) => onUpdate({ ux: { videoControlsEnabled: v } })}
                />
                <ToggleRow
                  title="Auto-Loop Story Videos"
                  info="Loops Reel/video Stories continuously until you click next instead of auto-advancing."
                  value={settings.ux.loopStories}
                  onChange={(v) => onUpdate({ ux: { loopStories: v } })}
                />
                <ToggleRow
                  title="Background Reel Playback"
                  info="Keeps Reels and videos playing when you switch browser tabs, minimize, or switch desktop apps — just like YouTube. Leaves Instagram DM sync untouched."
                  value={settings.ux.backgroundReelPlay !== false}
                  onChange={(v) => onUpdate({ ux: { backgroundReelPlay: v } })}
                />
                <ToggleRow
                  title="Compact Numeric Dates"
                  info="Shows localized numeric date + time with no month word or year. Click the date to copy."
                  value={settings.ux.exactDatesEnabled}
                  onChange={(v) => onUpdate({ ux: { exactDatesEnabled: v } })}
                />
                <ToggleRow
                  title="Inline Date Display"
                  info="OFF displays exact date as a hover tooltip only."
                  value={settings.ux.exactDateInline}
                  onChange={(v) => onUpdate({ ux: { exactDateInline: v } })}
                />
                <ToggleRow
                  title="24-Hour Time"
                  info="Displays 15:11 instead of 3:11 PM."
                  value={settings.ux.exactDate24h}
                  onChange={(v) => onUpdate({ ux: { exactDate24h: v } })}
                />
                <div className="nista-row" style={{ padding: '9px 0' }}>
                  <div style={{ display: 'inline-flex', alignItems: 'center' }}>
                    <span style={{ fontWeight: 600, fontSize: 12.5 }}>Time Zone</span>
                    <span className="nista-help-wrap" tabIndex={0}>
                      <button type="button" className="nista-help-btn" aria-label="About Time Zone">?</button>
                      <span className="nista-help-tip">Used for post dates and Story Viewer timestamps. Auto matches your device clock (e.g. IST on India systems).</span>
                    </span>
                  </div>
                  <select
                    className="nista-input"
                    style={{ width: 175, fontSize: 11.5 }}
                    value={settings.ux.timeZone || 'auto'}
                    onChange={(e) => onUpdate({ ux: { timeZone: e.target.value } })}
                  >
                    <option value="auto">Auto (Device Local)</option>
                    <option value="Asia/Kolkata">India · IST (UTC+5:30)</option>
                    <option value="UTC">UTC</option>
                    <option value="America/New_York">US Eastern (ET)</option>
                    <option value="America/Los_Angeles">US Pacific (PT)</option>
                    <option value="Europe/London">UK (GMT/BST)</option>
                    <option value="Europe/Berlin">Europe (CET/CEST)</option>
                    <option value="Asia/Dubai">Dubai (GST)</option>
                    <option value="Asia/Singapore">Singapore (SGT)</option>
                    <option value="Asia/Tokyo">Tokyo (JST)</option>
                    <option value="Australia/Sydney">Sydney (AEST)</option>
                  </select>
                </div>
                <ToggleRow
                  title="Unlock Text Selection"
                  info="Lets you select and copy captions, comments, and bios natively."
                  value={settings.ux.copyToolsEnabled}
                  onChange={(v) => onUpdate({ ux: { copyToolsEnabled: v } })}
                />
                <ToggleRow
                  title="Profile Picture Zoom"
                  info="Enables HD profile picture lightbox zoom when inspecting avatars from Nista actions."
                  value={settings.ux.profileZoomEnabled}
                  onChange={(v) => onUpdate({ ux: { profileZoomEnabled: v } })}
                />
                <ToggleRow
                  title="Remember Reels Volume"
                  info="Prevents Instagram from resetting Reels audio back to full volume."
                  value={settings.ux.rememberReelsVolume}
                  onChange={(v) => onUpdate({ ux: { rememberReelsVolume: v } })}
                />
                <div className="nista-row" style={{ padding: '9px 0' }}>
                  <span style={{ fontWeight: 600, fontSize: 12.5 }}>Reels Speed</span>
                  <select
                    className="nista-input"
                    style={{ width: 82 }}
                    value={String(settings.ux.reelsPlaybackRate)}
                    onChange={(e) => onUpdate({ ux: { reelsPlaybackRate: Number(e.target.value) || 1 } })}
                  >
                    {[0.75, 1, 1.25, 1.5, 2].map((r) => (
                      <option key={r} value={r}>{r}x</option>
                    ))}
                  </select>
                </div>
              </>
            )}
          </div>
        </div>
        <div className="nista-resize-hint">Drag bottom-right corner to resize vertically</div>
      </div>
    </div>
  );
};
