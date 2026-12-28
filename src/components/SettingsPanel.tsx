import React, { useState } from 'react';
import {
  Activity,
  Archive,
  Download,
  Focus,
  Ghost,
  Palette,
  X,
} from 'lucide-react';
import { countActiveFeatures } from '../shared/constants';
import { checkAutoSaveStoriesForUsers } from '../features/profile-downloader';
import type { NistaSettings, NistaTheme } from '../shared/types';
import type { SettingsPatch } from '../storage/settings';

type FolderKey = 'ghost' | 'focus' | 'downloads' | 'vault' | 'appearance';

interface Props {
  settings: NistaSettings;
  onUpdate: (patch: SettingsPatch) => void;
  onOpenDiagnostics: () => void;
  onClose: () => void;
}

const ToggleRow: React.FC<{
  title: string;
  desc: string;
  value: boolean;
  onChange: (v: boolean) => void;
}> = ({ title, desc, value, onChange }) => (
  <div className="nista-row">
    <div>
      <div style={{ fontWeight: 600, fontSize: 13 }}>{title}</div>
      <div className="nista-muted">{desc}</div>
    </div>
    <button
      type="button"
      className={`nista-switch ${value ? 'on' : ''}`}
      onClick={() => onChange(!value)}
    >
      <span className="nista-switch-thumb" />
    </button>
  </div>
);

const THEMES: Array<{ id: NistaTheme; name: string; desc: string; bg: string; fg: string }> = [
  { id: 'royal-dark', name: 'Royal Dark', desc: 'Deep charcoal', bg: '#0e0e11', fg: '#f5f5f7' },
  { id: 'royal-black', name: 'Royal Black', desc: 'Pure AMOLED', bg: '#000000', fg: '#ffffff' },
  { id: 'cream-white', name: 'Cream White', desc: 'Warm paper', bg: '#f7f4ee', fg: '#141414' },
];

export const SettingsPanel: React.FC<Props> = ({
  settings,
  onUpdate,
  onOpenDiagnostics,
  onClose,
}) => {
  const [folder, setFolder] = useState<FolderKey>('ghost');
  const [newCategory, setNewCategory] = useState('');
  const [newAutoUser, setNewAutoUser] = useState('');
  const [checkingStories, setCheckingStories] = useState(false);
  const [autoStoryStatus, setAutoStoryStatus] = useState<string | null>(null);
  const counts = countActiveFeatures(settings);

  const folders: Array<{ id: FolderKey; label: string; icon: React.ReactNode }> = [
    { id: 'ghost', label: 'Ghost Mode', icon: <Ghost size={14} /> },
    { id: 'focus', label: 'Focus & Loop', icon: <Focus size={14} /> },
    { id: 'downloads', label: 'Downloads', icon: <Download size={14} /> },
    { id: 'vault', label: 'Vault & Stories', icon: <Archive size={14} /> },
    { id: 'appearance', label: 'Appearance & UX', icon: <Palette size={14} /> },
  ];

  return (
    <div className="nista-drawer-backdrop" onClick={onClose}>
      <div className="nista-modal" style={{ height: '80vh' }} onClick={(e) => e.stopPropagation()}>
        <div className="nista-modal-header">
          <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
            <div>
              <div style={{ fontWeight: 700, fontSize: 15 }}>Settings</div>
              <div className="nista-muted">Organized by folder · changes apply instantly</div>
            </div>
            <span className="nista-badge solid">
              {counts.active} / {counts.total} active
            </span>
          </div>
          <button type="button" className="nista-btn" onClick={onClose}>
            <X size={15} />
          </button>
        </div>

        <div className="nista-settings-shell">
          {/* Folder Navigation Rail */}
          <nav className="nista-settings-nav">
            {folders.map((f) => {
              const fc = counts.byFolder[f.id];
              return (
                <button
                  key={f.id}
                  type="button"
                  className={`nista-nav-item ${folder === f.id ? 'active' : ''}`}
                  onClick={() => setFolder(f.id)}
                  style={{ marginBottom: 3 }}
                >
                  {f.icon}
                  <span style={{ flex: 1 }}>{f.label}</span>
                  <span className="nista-badge" style={{ fontSize: 9.5 }}>
                    {fc.active}/{fc.total}
                  </span>
                </button>
              );
            })}

            <div style={{ borderTop: '1px solid var(--n-border)', margin: '10px 4px', paddingTop: 10 }}>
              <button
                type="button"
                className="nista-nav-item"
                onClick={() => {
                  onClose();
                  onOpenDiagnostics();
                }}
              >
                <Activity size={14} />
                <span>Diagnostics</span>
              </button>
            </div>
          </nav>

          {/* Active Folder Content */}
          <div className="nista-settings-content">
            {folder === 'ghost' && (
              <>
                <div
                  className="nista-card"
                  style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 12 }}
                >
                  <div>
                    <div style={{ fontWeight: 700, fontSize: 13 }}>Master Ghost Key</div>
                    <div className="nista-muted">One switch to turn all Ghost Mode protections ON or OFF.</div>
                  </div>
                  <button
                    type="button"
                    className={`nista-switch ${settings.ghost.enabled ? 'on' : ''}`}
                    onClick={() => onUpdate({ ghost: { enabled: !settings.ghost.enabled } })}
                  >
                    <span className="nista-switch-thumb" />
                  </button>
                </div>

                <ToggleRow
                  title="Anonymous Stories"
                  desc="Blocks story & highlight seen markers until you click the Eye button."
                  value={settings.ghost.hideStorySeen}
                  onChange={(v) => onUpdate({ ghost: { hideStorySeen: v } })}
                />
                <ToggleRow
                  title="Auto-View on Story Like"
                  desc="When you like a story, automatically register your view so it never looks like a bug."
                  value={settings.ghost.autoViewOnStoryLike}
                  onChange={(v) => onUpdate({ ghost: { autoViewOnStoryLike: v } })}
                />
                <ToggleRow
                  title="Anonymous DMs"
                  desc="Blocks read receipts over HTTP and WebSocket."
                  value={settings.ghost.hideDmSeen}
                  onChange={(v) => onUpdate({ ghost: { hideDmSeen: v } })}
                />
                <ToggleRow
                  title="Auto-Mark Read on Reply"
                  desc="Keeps DMs unread until you actually send a reply."
                  value={settings.ghost.autoMarkReadOnReply}
                  onChange={(v) => onUpdate({ ghost: { autoMarkReadOnReply: v } })}
                />
                <ToggleRow
                  title="Disable Typing Status"
                  desc="Hides typing indicator while composing DMs."
                  value={settings.ghost.hideTypingStatus}
                  onChange={(v) => onUpdate({ ghost: { hideTypingStatus: v } })}
                />
                <ToggleRow
                  title="Pause Reels Watch History"
                  desc="Blocks playback, seen-state, and logging beacons."
                  value={settings.ghost.pauseReelsWatchHistory}
                  onChange={(v) => onUpdate({ ghost: { pauseReelsWatchHistory: v } })}
                />
                <ToggleRow
                  title="Anonymous Live Viewing"
                  desc="Blocks explicit Live heartbeat/join requests."
                  value={settings.ghost.anonymousLive}
                  onChange={(v) => onUpdate({ ghost: { anonymousLive: v } })}
                />
                <ToggleRow
                  title="Screenshot / Visibility Shield"
                  desc="Blocks visibilitychange & PrintScreen telemetry listeners."
                  value={settings.ghost.disableScreenshotDetection}
                  onChange={(v) => onUpdate({ ghost: { disableScreenshotDetection: v } })}
                />
                <ToggleRow
                  title="Strict Lock Mode"
                  desc="Fail-closed guard for unrecognized seen/read/typing mutations."
                  value={settings.ghost.strictLockMode}
                  onChange={(v) => onUpdate({ ghost: { strictLockMode: v } })}
                />
              </>
            )}

            {folder === 'focus' && (
              <>
                <ToggleRow
                  title="Reel Loop Guard"
                  desc="Alerts 'You fell into the loop' after scrolling past your limit."
                  value={settings.loopGuard.enabled}
                  onChange={(v) => onUpdate({ loopGuard: { enabled: v } })}
                />
                <div className="nista-row">
                  <div>
                    <div style={{ fontWeight: 600, fontSize: 13 }}>Alert After (Reels)</div>
                    <div className="nista-muted">Recommended: 4 or 5 reels.</div>
                  </div>
                  <input
                    type="number"
                    min={2}
                    max={50}
                    className="nista-input"
                    style={{ width: 72, textAlign: 'center' }}
                    value={settings.loopGuard.reelThreshold}
                    onChange={(e) =>
                      onUpdate({ loopGuard: { reelThreshold: Math.max(2, Number(e.target.value) || 5) } })
                    }
                  />
                </div>
                <ToggleRow
                  title="Hide Reels Tab"
                  desc="Remove Reels from navigation."
                  value={settings.focus.hideReels}
                  onChange={(v) => onUpdate({ focus: { hideReels: v } })}
                />
                <ToggleRow
                  title="Hide Explore Tab"
                  desc="Hide Explore discovery feed."
                  value={settings.focus.hideExplore}
                  onChange={(v) => onUpdate({ focus: { hideExplore: v } })}
                />
                <ToggleRow
                  title="Hide Suggested Accounts"
                  desc="Clean up suggestion prompts."
                  value={settings.focus.hideSuggested}
                  onChange={(v) => onUpdate({ focus: { hideSuggested: v } })}
                />
                <ToggleRow
                  title="Hide Home Feed Posts"
                  desc="Stay focused on DMs, search, and profiles."
                  value={settings.focus.hideHomeFeed}
                  onChange={(v) => onUpdate({ focus: { hideHomeFeed: v } })}
                />
                <ToggleRow
                  title="Panic Blur (Alt+Shift+B)"
                  desc="Blurs media and chats until hovered."
                  value={settings.focus.panicBlur}
                  onChange={(v) => onUpdate({ focus: { panicBlur: v } })}
                />
              </>
            )}

            {folder === 'downloads' && (
              <>
                <ToggleRow
                  title="Prefer Image for Music Stories"
                  desc="1-click Save grabs a clean still image instead of a 30s music loop."
                  value={settings.downloads.preferPhotoForMusicStories}
                  onChange={(v) => onUpdate({ downloads: { preferPhotoForMusicStories: v } })}
                />
                <ToggleRow
                  title="Ask Folder Before Downloading"
                  desc="Off = instant 1-click download into default folder."
                  value={settings.downloads.promptCategoryOnClick}
                  onChange={(v) => onUpdate({ downloads: { promptCategoryOnClick: v } })}
                />
                <ToggleRow
                  title="Bundle Multi-File Downloads as ZIP"
                  desc="Saves carousels & bulk profile media in one .zip so Brave/Chrome never asks for a save location on every single file."
                  value={settings.downloads.bundleCarouselAsZip}
                  onChange={(v) => onUpdate({ downloads: { bundleCarouselAsZip: v } })}
                />
                <div className="nista-row">
                  <div>
                    <div style={{ fontWeight: 600, fontSize: 13 }}>Default Folder</div>
                    <div className="nista-muted">Downloads/Nista/{settings.downloads.defaultCategory}</div>
                  </div>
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
                <div style={{ display: 'flex', gap: 6, marginTop: 10 }}>
                  <input
                    className="nista-input"
                    placeholder="Add custom folder category..."
                    value={newCategory}
                    onChange={(e) => setNewCategory(e.target.value)}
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
                    Add
                  </button>
                </div>

                <div className="nista-section-label" style={{ paddingLeft: 0, marginTop: 14 }}>
                  Auto-Save Stories
                </div>
                <ToggleRow
                  title="Save Stories Automatically"
                  desc="Automatically saves new unseen stories for tracked accounts to Nista/AutoStories/ (checks gently every 30 min)."
                  value={settings.downloads.autoSaveStories}
                  onChange={(v) => onUpdate({ downloads: { autoSaveStories: v } })}
                />
                <div style={{ display: 'flex', gap: 6, marginTop: 8 }}>
                  <input
                    className="nista-input"
                    placeholder="Add @username to auto-save stories..."
                    value={newAutoUser}
                    onChange={(e) => setNewAutoUser(e.target.value)}
                  />
                  <button
                    type="button"
                    className="nista-btn"
                    onClick={() => {
                      const clean = newAutoUser.replace(/^@/, '').trim().toLowerCase();
                      if (!clean || settings.downloads.autoSaveStoryUsers.includes(clean)) return;
                      onUpdate({
                        downloads: {
                          autoSaveStoryUsers: [...settings.downloads.autoSaveStoryUsers, clean],
                        },
                      });
                      setNewAutoUser('');
                    }}
                  >
                    Track
                  </button>
                  <button
                    type="button"
                    className="nista-btn primary"
                    disabled={checkingStories || settings.downloads.autoSaveStoryUsers.length === 0}
                    onClick={async () => {
                      setCheckingStories(true);
                      setAutoStoryStatus('Checking tracked accounts…');
                      const res = await checkAutoSaveStoriesForUsers(settings.downloads, {
                        force: true,
                        onUpdateLastChecked: (nextMap) => {
                          onUpdate({ downloads: { autoSaveLastChecked: nextMap } });
                        },
                      });
                      setCheckingStories(false);
                      setAutoStoryStatus(
                        `Checked ${res.checked} account${res.checked === 1 ? '' : 's'} · saved ${res.saved} new stor${res.saved === 1 ? 'y' : 'ies'}.`,
                      );
                    }}
                  >
                    {checkingStories ? 'Checking…' : 'Check Now'}
                  </button>
                </div>
                {autoStoryStatus && (
                  <div className="nista-muted" style={{ marginTop: 6 }}>{autoStoryStatus}</div>
                )}
                {settings.downloads.autoSaveStoryUsers.length > 0 && (
                  <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, marginTop: 10 }}>
                    {settings.downloads.autoSaveStoryUsers.map((u) => (
                      <span key={u} className="nista-badge" style={{ display: 'inline-flex', alignItems: 'center', gap: 5, padding: '4px 8px' }}>
                        @{u}
                        <button
                          type="button"
                          onClick={() =>
                            onUpdate({
                              downloads: {
                                autoSaveStoryUsers: settings.downloads.autoSaveStoryUsers.filter((x) => x !== u),
                              },
                            })
                          }
                          style={{ background: 'none', border: 'none', color: 'inherit', cursor: 'pointer', padding: 0, fontWeight: 700 }}
                          aria-label={`Remove @${u}`}
                        >
                          ×
                        </button>
                      </span>
                    ))}
                  </div>
                )}
              </>
            )}

            {folder === 'vault' && (
              <>
                <ToggleRow
                  title="Anti-Delete DM Vault"
                  desc="Preserves unsent/deleted messages locally."
                  value={settings.vault.enabled}
                  onChange={(v) => onUpdate({ vault: { enabled: v } })}
                />
                <ToggleRow
                  title="Track Story Viewers Timeline"
                  desc="Records first-detected timestamp when each viewer appears on your Story."
                  value={settings.vault.trackOwnStoryViewers}
                  onChange={(v) => onUpdate({ vault: { trackOwnStoryViewers: v } })}
                />
                <ToggleRow
                  title="Ghost Story History"
                  desc="Keeps a local list of stories opened while Ghost Mode is ON."
                  value={settings.vault.keepStoryGhostHistory}
                  onChange={(v) => onUpdate({ vault: { keepStoryGhostHistory: v } })}
                />
                <ToggleRow
                  title="Cache DM Media Locally"
                  desc="Keeps small images/voice notes inside local LRU cache."
                  value={settings.vault.cacheMediaLocally}
                  onChange={(v) => onUpdate({ vault: { cacheMediaLocally: v } })}
                />
              </>
            )}

            {folder === 'appearance' && (
              <>
                <div style={{ fontWeight: 600, fontSize: 13, marginBottom: 4 }}>Theme</div>
                <div className="nista-muted">Applies smoothly across both Nista and Instagram Web.</div>
                <div className="nista-theme-grid" style={{ marginBottom: 14 }}>
                  {THEMES.map((t) => (
                    <button
                      key={t.id}
                      type="button"
                      className={`nista-theme-swatch ${settings.focus.theme === t.id ? 'active' : ''}`}
                      style={{ background: t.bg, color: t.fg }}
                      onClick={() => onUpdate({ focus: { theme: t.id } })}
                    >
                      <div style={{ fontWeight: 700, fontSize: 12 }}>{t.name}</div>
                      <div style={{ fontSize: 10, opacity: 0.7 }}>{t.desc}</div>
                    </button>
                  ))}
                </div>

                <ToggleRow
                  title="Show Instagram Sidebar"
                  desc="Keep Instagram's native left navigation bar visible alongside Nista."
                  value={settings.ux.showInstagramSidebar}
                  onChange={(v) => onUpdate({ ux: { showInstagramSidebar: v } })}
                />
                <ToggleRow
                  title="Auto-Loop Story Videos"
                  desc="Keeps video/reel stories looping until you click next instead of auto-advancing."
                  value={settings.ux.loopStories}
                  onChange={(v) => onUpdate({ ux: { loopStories: v } })}
                />
                <ToggleRow
                  title="Hover Video Controls"
                  desc="Show draggable seek bar, Repost, Pin, Open Tab, and Download on hover."
                  value={settings.ux.videoControlsEnabled}
                  onChange={(v) => onUpdate({ ux: { videoControlsEnabled: v } })}
                />
                <ToggleRow
                  title="Compact Posting Dates (Click to Copy)"
                  desc="Shows numeric date + time without year. Click the date itself to copy."
                  value={settings.ux.exactDatesEnabled}
                  onChange={(v) => onUpdate({ ux: { exactDatesEnabled: v } })}
                />
                <ToggleRow
                  title="Show Date Inline"
                  desc="Off = hover tooltip only."
                  value={settings.ux.exactDateInline}
                  onChange={(v) => onUpdate({ ux: { exactDateInline: v } })}
                />
                <ToggleRow
                  title="24-Hour Time Format"
                  desc="15:11 instead of 3:11 PM."
                  value={settings.ux.exactDate24h}
                  onChange={(v) => onUpdate({ ux: { exactDate24h: v } })}
                />
                <ToggleRow
                  title="Unlock Text Selection"
                  desc="Select & copy captions, comments, and bios natively."
                  value={settings.ux.copyToolsEnabled}
                  onChange={(v) => onUpdate({ ux: { copyToolsEnabled: v } })}
                />
                <div className="nista-row">
                  <div>
                    <div style={{ fontWeight: 600, fontSize: 13 }}>Profile Avatar & Downloads</div>
                    <div className="nista-muted">
                      Clicking a profile picture opens their Story natively. Use the download button beside any username for HD avatar, stories, highlights, photos, reels, or ZIP.
                    </div>
                  </div>
                </div>
                <ToggleRow
                  title="Remember Reels Volume"
                  desc="Prevents Instagram from blasting audio back to 100%."
                  value={settings.ux.rememberReelsVolume}
                  onChange={(v) => onUpdate({ ux: { rememberReelsVolume: v } })}
                />
                <div className="nista-row">
                  <div>
                    <div style={{ fontWeight: 600, fontSize: 13 }}>Reels Speed</div>
                    <div className="nista-muted">Playback speed multiplier.</div>
                  </div>
                  <select
                    className="nista-input"
                    style={{ width: 88 }}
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
