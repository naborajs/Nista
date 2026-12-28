import React, { useEffect, useRef, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { AlertTriangle, X } from 'lucide-react';
import shadowCss from '../components/nista.css?inline';
import { DownloadMenu } from '../components/DownloadMenu';
import { DiagnosticsPanel } from '../components/DiagnosticsPanel';
import { Lightbox, type LightboxPayload } from '../components/Lightbox';
import { SettingsPanel } from '../components/SettingsPanel';
import { Sidebar } from '../components/Sidebar';
import { StoryStudioModal } from '../components/StoryStudioModal';
import { VaultDrawer, type VaultTab } from '../components/VaultDrawer';
import { enhanceCopyTools } from '../features/copy-tools';
import {
  bindProfileZoom,
  injectDmHeaderControls,
  renderDeletedMessagesBanner,
  scanAndInjectMediaToolbars,
  type OverlayCallbacks,
} from '../features/dom-overlays';
import { enhanceExactDates } from '../features/exact-dates';
import { applyPageStyles } from '../features/focus-mode';
import {
  downloadContextMedia,
  type ActiveMediaContext,
} from '../features/media-actions';
import { ReelLoopGuard } from '../features/reel-loop-guard';
import { attachReelsControls } from '../features/reels-controls';
import { emitIsoToMain, onMainToIso } from '../shared/bridge';
import { createEmptyGhostStats, DEFAULT_SETTINGS } from '../shared/constants';
import type {
  BgMessage,
  GhostStats,
  NistaSettings,
  ProfileSummary,
} from '../shared/types';
import {
  addStoryHistory,
  getVaultCounts,
  markMessagesDeleted,
  saveMediaBlobWithCap,
  upsertMediaMetaBatch,
  upsertStoryViewers,
  upsertVaultMessages,
} from '../storage/db';
import type { SettingsPatch } from '../storage/settings';

function sendBg<T = { ok: boolean; error?: string; settings?: NistaSettings; profiles?: ProfileSummary[]; dnrActive?: boolean }>(
  msg: BgMessage,
): Promise<T> {
  return chrome.runtime.sendMessage(msg) as Promise<T>;
}

function detectProfileFromDom(): { username?: string; avatarUrl?: string } {
  const links = Array.from(document.querySelectorAll('a[href^="/"]'));
  for (const link of links) {
    const img = link.querySelector('img[alt*="profile picture"]') as HTMLImageElement | null;
    if (!img) continue;
    const href = link.getAttribute('href') || '';
    const m = href.match(/^\/([A-Za-z0-9._]+)\/?$/);
    if (m?.[1] && !/^(explore|reels|direct|stories|accounts)$/i.test(m[1])) {
      return {
        username: m[1],
        avatarUrl: img.currentSrc || img.src || undefined,
      };
    }
  }
  return {};
}

const NistaApp: React.FC = () => {
  const [settings, setSettings] = useState<NistaSettings>(DEFAULT_SETTINGS);
  const [stats, setStats] = useState<GhostStats>(createEmptyGhostStats);
  const [profiles, setProfiles] = useState<ProfileSummary[]>([]);
  const [activeHint, setActiveHint] = useState<{ username?: string; avatarUrl?: string; fullName?: string }>({});
  const [deletedCount, setDeletedCount] = useState(0);
  const [reelCount, setReelCount] = useState(0);
  const [loopModalCount, setLoopModalCount] = useState<number | null>(null);

  const [vaultOpen, setVaultOpen] = useState<VaultTab | null>(null);
  const [storyStudioOpen, setStoryStudioOpen] = useState(false);
  const [diagOpen, setDiagOpen] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [lightbox, setLightbox] = useState<LightboxPayload | null>(null);
  const [dlMenu, setDlMenu] = useState<{ ctx: ActiveMediaContext; anchorRect: DOMRect } | null>(null);
  const [toast, setToast] = useState<{ msg: string; isError?: boolean } | null>(null);

  const settingsRef = useRef(settings);
  settingsRef.current = settings;
  const loopGuardRef = useRef<ReelLoopGuard | null>(null);
  const toastTimerRef = useRef<number | null>(null);

  const theme = settings.focus.theme || (settings.focus.oledDark ? 'royal-black' : 'royal-dark');

  const showToast = (msg: string, isError = false) => {
    setToast({ msg, isError });
    if (toastTimerRef.current !== null) window.clearTimeout(toastTimerRef.current);
    toastTimerRef.current = window.setTimeout(() => setToast(null), 3200);
  };

  const updateSettings = async (patch: SettingsPatch) => {
    const res = await sendBg({ type: 'NISTA_UPDATE_SETTINGS', patch });
    if (res?.ok && res.settings) {
      setSettings(res.settings);
      settingsRef.current = res.settings;
      emitIsoToMain({ kind: 'settings_sync', settings: res.settings.ghost });
      applyPageStyles(res.settings.focus, res.settings.ux);
      loopGuardRef.current?.updateSettings(res.settings.loopGuard);
      if (typeof res.dnrActive === 'boolean') {
        setStats((prev) => ({
          ...prev,
          health: { ...prev.health, dnrActive: res.dnrActive! },
        }));
      }
    }
  };

  const refreshProfiles = async () => {
    const res = await sendBg<{ ok: boolean; profiles?: ProfileSummary[] }>({
      type: 'NISTA_PROFILES_LIST',
    });
    if (res?.ok && res.profiles) setProfiles(res.profiles);
  };

  const refreshVaultCount = async () => {
    const counts = await getVaultCounts();
    setDeletedCount(counts.deleted);
  };

  const performDownload = async (
    ctx: ActiveMediaContext,
    mode: 'single' | 'photo' | 'video' | 'audio' | 'all',
    category?: string,
    reason?: string,
  ) => {
    try {
      const cat = category || settingsRef.current.downloads.defaultCategory;
      const effectiveMode =
        mode === 'single' &&
        ctx.isStory &&
        ctx.hasMusicOrAudio &&
        settingsRef.current.downloads.preferPhotoForMusicStories
          ? 'photo'
          : mode;
      const res = await downloadContextMedia(
        ctx,
        effectiveMode,
        cat,
        settingsRef.current.downloads.bundleCarouselAsZip,
        reason,
      );
      if (res.ok) {
        showToast(
          effectiveMode === 'all'
            ? `Saved ${res.count ?? ctx.allSlides.length} items to Nista/${cat}`
            : `Saved ${effectiveMode} to Nista/${cat}`,
        );
      } else {
        showToast(res.error || 'Download failed', true);
      }
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Download error', true);
    }
  };

  useEffect(() => {
    let disposed = false;

    const init = async () => {
      const res = await sendBg<{ ok: boolean; settings?: NistaSettings }>({
        type: 'NISTA_GET_SETTINGS',
      });
      if (disposed) return;
      if (res?.ok && res.settings) {
        setSettings(res.settings);
        settingsRef.current = res.settings;
        emitIsoToMain({ kind: 'settings_sync', settings: res.settings.ghost });
        applyPageStyles(res.settings.focus, res.settings.ux);
      }
      emitIsoToMain({ kind: 'request_health' });
      await Promise.all([refreshProfiles(), refreshVaultCount()]);
    };
    void init();

    const onStorage = (changes: Record<string, chrome.storage.StorageChange>, area: string) => {
      if (area !== 'local' || !changes.nista_settings_v1) return;
      const next = changes.nista_settings_v1.newValue as NistaSettings | undefined;
      if (!next) return;
      setSettings(next);
      settingsRef.current = next;
      emitIsoToMain({ kind: 'settings_sync', settings: next.ghost });
      applyPageStyles(next.focus, next.ux);
      loopGuardRef.current?.updateSettings(next.loopGuard);
    };
    chrome.storage.onChanged.addListener(onStorage);

    const stopBridge = onMainToIso((payload) => {
      if (disposed) return;
      switch (payload.kind) {
        case 'ghost_event': {
          setStats((prev) => {
            const isBlock = payload.event.action === 'blocked';
            const nextTotal = prev.blockedTotal + (isBlock ? 1 : 0);
            const nextByCat = { ...prev.byCategory };
            if (isBlock) {
              nextByCat[payload.event.category] = (nextByCat[payload.event.category] ?? 0) + 1;
            }
            void chrome.runtime.sendMessage({
              type: 'NISTA_UPDATE_BADGE',
              blockedCount: nextTotal,
              ghostEnabled: settingsRef.current.ghost.enabled,
            });
            return {
              ...prev,
              blockedTotal: nextTotal,
              byCategory: nextByCat,
              recentEvents: [payload.event, ...prev.recentEvents].slice(0, 60),
            };
          });
          break;
        }
        case 'health': {
          setStats((prev) => ({
            ...prev,
            health: { ...payload.health, dnrActive: prev.health.dnrActive || settingsRef.current.ghost.enabled },
          }));
          break;
        }
        case 'dm_messages': {
          if (!settingsRef.current.vault.enabled) break;
          void (async () => {
            await upsertVaultMessages(payload.messages);
            if (settingsRef.current.vault.cacheMediaLocally) {
              for (const m of payload.messages) {
                if (m.mediaUrl && (m.type === 'image' || m.type === 'voice')) {
                  try {
                    const r = await fetch(m.mediaUrl);
                    if (r.ok) {
                      const blob = await r.blob();
                      await saveMediaBlobWithCap(m.messageId, blob, settingsRef.current.vault.maxMediaCacheMb);
                    }
                  } catch {
                    // optional
                  }
                }
              }
            }
          })();
          break;
        }
        case 'dm_deleted': {
          if (!settingsRef.current.vault.enabled) break;
          void (async () => {
            const updated = await markMessagesDeleted(payload.threadId, payload.messageIds, payload.at);
            if (updated.length > 0) {
              await refreshVaultCount();
              showToast(`Saved ${updated.length} unsent message${updated.length > 1 ? 's' : ''}.`);
              void renderDeletedMessagesBanner(settingsRef.current);
            }
          })();
          break;
        }
        case 'media_meta': {
          void upsertMediaMetaBatch(payload.items);
          break;
        }
        case 'story_seen_attempt': {
          if (settingsRef.current.vault.keepStoryGhostHistory) {
            void addStoryHistory(payload.story);
          }
          break;
        }
        case 'story_viewers': {
          if (settingsRef.current.vault.trackOwnStoryViewers) {
            void (async () => {
              const added = await upsertStoryViewers(payload.storyId, payload.viewers);
              if (added > 0) {
                showToast(`Tracked ${added} new story viewer${added > 1 ? 's' : ''} with timestamp.`);
              }
            })();
          }
          break;
        }
        case 'story_liked': {
          if (settingsRef.current.ghost.autoViewOnStoryLike) {
            void sendBg({ type: 'NISTA_TEMP_ALLOW_STORY_SEEN', durationMs: 10000 });
            showToast('Story liked — registered view automatically.');
          }
          break;
        }
        case 'reply_sent': {
          if (settingsRef.current.ghost.autoMarkReadOnReply) {
            showToast('Reply sent — read receipt allowed for this chat.');
          }
          break;
        }
        case 'active_profile_hint': {
          setActiveHint((prev) => ({
            username: payload.username || prev.username,
            avatarUrl: payload.avatarUrl || prev.avatarUrl,
            fullName: payload.fullName || prev.fullName,
          }));
          break;
        }
      }
    });

    const guard = new ReelLoopGuard(
      settingsRef.current.loopGuard,
      (count) => setLoopModalCount(count),
      (count) => setReelCount(count),
    );
    loopGuardRef.current = guard;
    guard.start();

    const stopReelsCtrl = attachReelsControls(
      () => settingsRef.current.ux,
      (vol) => {
        void updateSettings({ ux: { lastReelsVolume: vol } });
      },
    );

    const callbacks: OverlayCallbacks = {
      onQuickDownload: (ctx, mode) => {
        if (settingsRef.current.downloads.promptCategoryOnClick) {
          setDlMenu({ ctx, anchorRect: new DOMRect(window.innerWidth / 2 - 120, 120, 20, 20) });
        } else {
          void performDownload(ctx, mode);
        }
      },
      onOpenDownloadMenu: (ctx, anchorRect) => setDlMenu({ ctx, anchorRect }),
      onOpenLightbox: (payload) => setLightbox(payload),
      onManualMarkSeen: (threadId) => {
        emitIsoToMain({ kind: 'allow_mark_seen', threadId, durationMs: 12000, reason: 'manual' });
        showToast('Mark Seen allowed for this chat (12s).');
      },
      onManualMarkStorySeen: () => {
        emitIsoToMain({ kind: 'allow_story_seen', durationMs: 10000, reason: 'manual' });
        void sendBg({ type: 'NISTA_TEMP_ALLOW_STORY_SEEN', durationMs: 10000 });
        showToast('Story view allowed (10s window).');
      },
      onToggleThreadAllow: (threadId) => {
        const current = settingsRef.current.ghost.allowedThreadIds;
        const next = current.includes(threadId)
          ? current.filter((id) => id !== threadId)
          : [...current, threadId];
        void updateSettings({ ghost: { allowedThreadIds: next } });
        showToast(next.includes(threadId) ? 'Ghost paused for this chat.' : 'Ghost re-enabled for this chat.');
      },
    };

    const runDomPass = () => {
      const cur = settingsRef.current;
      applyPageStyles(cur.focus, cur.ux);
      enhanceExactDates(cur.ux);
      enhanceCopyTools(cur.ux);
      scanAndInjectMediaToolbars(cur, callbacks);
      bindProfileZoom(cur, callbacks);
      injectDmHeaderControls(cur, callbacks);
      void renderDeletedMessagesBanner(cur);

      // Reliable DOM fallback so active account username/avatar always show up
      const domProfile = detectProfileFromDom();
      if (domProfile.username) {
        setActiveHint((prev) =>
          prev.username === domProfile.username && prev.avatarUrl === domProfile.avatarUrl
            ? prev
            : { ...prev, ...domProfile },
        );
      }
    };

    const domInterval = window.setInterval(runDomPass, 1400);
    runDomPass();

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.altKey && e.shiftKey && e.key.toLowerCase() === 'b') {
        e.preventDefault();
        const nextBlur = !settingsRef.current.focus.panicBlur;
        void updateSettings({ focus: { panicBlur: nextBlur } });
        showToast(nextBlur ? 'Panic Blur ON' : 'Panic Blur OFF');
      }
    };
    window.addEventListener('keydown', onKeyDown);

    return () => {
      disposed = true;
      chrome.storage.onChanged.removeListener(onStorage);
      stopBridge();
      guard.stop();
      stopReelsCtrl();
      window.clearInterval(domInterval);
      window.removeEventListener('keydown', onKeyDown);
    };
  }, []);

  const navigateIg = (targetPath: string) => {
    const existingLink = document.querySelector(`a[href="${targetPath}"]`) as HTMLAnchorElement | null;
    if (existingLink) {
      existingLink.click();
      return;
    }
    window.location.href = `https://www.instagram.com${targetPath}`;
  };

  return (
    <div className="nista-root" data-theme={theme}>
      <Sidebar
        settings={settings}
        profiles={profiles}
        activeHint={activeHint}
        deletedCount={deletedCount}
        reelCount={reelCount}
        onUpdate={(patch) => void updateSettings(patch)}
        onOpenVault={(tab) => setVaultOpen(tab)}
        onOpenStoryStudio={() => setStoryStudioOpen(true)}
        onOpenSettings={() => setSettingsOpen(true)}
        onSaveCurrentProfile={async (label, color) => {
          const domHint = detectProfileFromDom();
          const res = await sendBg({
            type: 'NISTA_PROFILES_SAVE_CURRENT',
            label,
            color,
            username: activeHint.username || domHint.username,
            fullName: activeHint.fullName,
            avatarUrl: activeHint.avatarUrl || domHint.avatarUrl,
          });
          if (res?.ok && res.profiles) {
            setProfiles(res.profiles);
            showToast(`Saved "${label}".`);
          } else {
            showToast(res?.error || 'Could not save current account.', true);
          }
        }}
        onSwitchProfile={async (profileId) => {
          const res = await sendBg({ type: 'NISTA_PROFILES_SWITCH', profileId });
          if (!res?.ok) showToast(res?.error || 'Switch failed.', true);
        }}
        onDeleteProfile={async (profileId) => {
          const res = await sendBg({ type: 'NISTA_PROFILES_DELETE', profileId });
          if (res?.ok && res.profiles) {
            setProfiles(res.profiles);
            showToast('Account removed.');
          }
        }}
        onNavigate={navigateIg}
      />

      {storyStudioOpen && (
        <StoryStudioModal onClose={() => setStoryStudioOpen(false)} onToast={showToast} />
      )}

      {vaultOpen && (
        <VaultDrawer
          initialTab={vaultOpen}
          use24h={settings.ux.exactDate24h}
          onClose={() => setVaultOpen(null)}
          onToast={showToast}
        />
      )}

      {diagOpen && (
        <DiagnosticsPanel
          stats={stats}
          ghostSettings={settings.ghost}
          use24h={settings.ux.exactDate24h}
          onRefreshHealth={() => emitIsoToMain({ kind: 'request_health' })}
          onResetStats={() => setStats((prev) => ({ ...createEmptyGhostStats(), health: prev.health }))}
          onToggleStrict={() => void updateSettings({ ghost: { strictLockMode: !settings.ghost.strictLockMode } })}
          onClose={() => setDiagOpen(false)}
          onToast={(m) => showToast(m)}
        />
      )}

      {settingsOpen && (
        <SettingsPanel
          settings={settings}
          onUpdate={(patch) => void updateSettings(patch)}
          onOpenDiagnostics={() => {
            emitIsoToMain({ kind: 'request_health' });
            setDiagOpen(true);
          }}
          onClose={() => setSettingsOpen(false)}
        />
      )}

      {dlMenu && (
        <DownloadMenu
          ctx={dlMenu.ctx}
          anchorRect={dlMenu.anchorRect}
          downloadSettings={settings.downloads}
          onAction={(mode, category, reason) => void performDownload(dlMenu.ctx, mode, category, reason)}
          onOpenExternal={(url) => void sendBg({ type: 'NISTA_OPEN_TAB', url })}
          onClose={() => setDlMenu(null)}
        />
      )}

      {lightbox && (
        <Lightbox
          payload={lightbox}
          onClose={() => setLightbox(null)}
          onDownload={(mode) => {
            if (lightbox.ctx) void performDownload(lightbox.ctx, mode);
          }}
          onOpenTab={(url) => void sendBg({ type: 'NISTA_OPEN_TAB', url })}
        />
      )}

      {loopModalCount !== null && (
        <div className="nista-loop-overlay">
          <div style={{ display: 'flex', alignItems: 'flex-start', justifyContent: 'space-between', gap: 10 }}>
            <div style={{ display: 'flex', gap: 10 }}>
              <AlertTriangle size={20} style={{ flexShrink: 0, marginTop: 2 }} />
              <div>
                <div style={{ fontWeight: 700, fontSize: 15 }}>
                  You fell into the loop ({loopModalCount} reels)
                </div>
                <div className="nista-muted" style={{ marginTop: 3 }}>
                  You hit your {settings.loopGuard.reelThreshold}-reel limit.
                </div>
              </div>
            </div>
            <button type="button" className="nista-icon-pill" style={{ width: 26, height: 26 }} onClick={() => setLoopModalCount(null)}>
              <X size={13} />
            </button>
          </div>
          <div style={{ display: 'flex', gap: 8, marginTop: 14, justifyContent: 'flex-end' }}>
            <button type="button" className="nista-btn" onClick={() => { loopGuardRef.current?.snooze(); setLoopModalCount(null); }}>
              Snooze {settings.loopGuard.snoozeMinutes}m
            </button>
            <button type="button" className="nista-btn" onClick={() => { loopGuardRef.current?.reset(); setLoopModalCount(null); }}>
              Reset
            </button>
            <button type="button" className="nista-btn primary" onClick={() => { loopGuardRef.current?.reset(); setLoopModalCount(null); navigateIg('/direct/inbox/'); }}>
              Back to Work
            </button>
          </div>
        </div>
      )}

      {toast && <div className={`nista-toast ${toast.isError ? 'error' : ''}`}>{toast.msg}</div>}
    </div>
  );
};

export default defineContentScript({
  matches: ['https://www.instagram.com/*'],
  world: 'ISOLATED',
  runAt: 'document_idle',
  main() {
    const hostId = 'nista-shadow-root-host';
    if (document.getElementById(hostId)) return;

    const host = document.createElement('div');
    host.id = hostId;
    document.documentElement.appendChild(host);

    const shadow = host.attachShadow({ mode: 'open' });
    const styleEl = document.createElement('style');
    styleEl.textContent = shadowCss;
    shadow.appendChild(styleEl);

    const mount = document.createElement('div');
    shadow.appendChild(mount);

    createRoot(mount).render(<NistaApp />);
  },
});
