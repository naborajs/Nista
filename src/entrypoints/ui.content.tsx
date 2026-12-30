import React, { useEffect, useRef, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { AlertTriangle, X } from 'lucide-react';
import shadowCss from '../components/nista.css?inline';
import { DownloadMenu } from '../components/DownloadMenu';
import { DiagnosticsPanel } from '../components/DiagnosticsPanel';
import { Lightbox, type LightboxPayload } from '../components/Lightbox';
import { ProfileDownloadModal } from '../components/ProfileDownloadModal';
import { ScheduleDmModal } from '../components/ScheduleDmModal';
import { SettingsPanel } from '../components/SettingsPanel';
import { Sidebar } from '../components/Sidebar';
import { StoryStudioModal } from '../components/StoryStudioModal';
import { VaultDrawer, type VaultTab } from '../components/VaultDrawer';
import { enhanceCopyTools } from '../features/copy-tools';
import {
  bindProfileZoom,
  injectDmHeaderControls,
  injectInlineStoryViewerTimes,
  renderDeletedMessagesBanner,
  scanAndInjectMediaToolbars,
  type OverlayCallbacks,
} from '../features/dom-overlays';
import { enhanceExactDates } from '../features/exact-dates';
import { applyPageStyles } from '../features/focus-mode';
import { attachHoverControls } from '../features/hover-controls';
import {
  downloadContextMedia,
  findNativeRepostButton,
  resolveDirectMediaResult,
  togglePinForContext,
  type ActiveMediaContext,
} from '../features/media-actions';
import { ReelLoopGuard } from '../features/reel-loop-guard';
import { attachReelsControls } from '../features/reels-controls';
import {
  getRememberedFolderStatus,
  regrantRememberedFolderPermission,
  tryWriteAutoSaveToRememberedFolder,
} from '../features/folder-writer';
import {
  getAutoSaveStatus,
  getAutoSaveStatusKey,
  getTrackedUsersForAccount,
  setTrackedUsersForAccount,
} from '../shared/autosave';
import {
  checkAutoSaveStoriesForUsers,
  listActiveStoriesWithDiagnostics,
  maybeAutoSavePassiveStory,
} from '../features/profile-downloader';
import { emitIsoToMain, onMainToIso } from '../shared/bridge';
import { createEmptyGhostStats, DEFAULT_SETTINGS, PROFILES_STORAGE_KEY, SETTINGS_STORAGE_KEY } from '../shared/constants';
import { getActiveIgUserIdFromCookie } from '../shared/format';
import { isExtAlive, safeSendBg } from '../shared/runtime';
import type {
  AutoSaveAccountStatus,
  BgMessage,
  GhostStats,
  StoryGqlTemplate,
  NistaSettings,
  ProfileSummary,
} from '../shared/types';
import {
  addStoryHistory,
  getPinnedCount,
  getVaultCounts,
  hasMediaBlob,
  markMessagesDeleted,
  saveMediaBlobWithCap,
  upsertMediaMetaBatch,
  upsertStoryViewers,
  upsertVaultMessages,
} from '../storage/db';
import type { SettingsPatch } from '../storage/settings';

function sendBg<
  T = {
    ok: boolean;
    error?: string;
    settings?: NistaSettings;
    profiles?: ProfileSummary[];
    dnrActive?: boolean;
    count?: number;
  },
>(msg: BgMessage): Promise<T> {
  return safeSendBg<T>(msg);
}

function detectProfileFromDom(): { username?: string; avatarUrl?: string } {
  const navLinks = Array.from(
    document.querySelectorAll('nav a[href^="/"], [data-nista-ig-sidebar="1"] a[href^="/"]'),
  );
  const reserved = /^(explore|reels|reel|direct|stories|accounts|p|tv|notifications|your_activity|archive|saved|live)$/i;

  for (const link of navLinks) {
    if (
      link.closest(
        '#nista-shadow-root-host, main, div[role="main"], article, section, [role="dialog"], [role="menu"]',
      )
    ) {
      continue;
    }
    const href = link.getAttribute('href') || '';
    const m = href.match(/^\/([A-Za-z0-9._]+)\/?$/);
    if (!m?.[1] || reserved.test(m[1])) continue;

    const img = link.querySelector('img[alt*="profile picture" i]') as HTMLImageElement | null;
    const labelText = link.textContent?.trim().toLowerCase() || '';
    if (!img && labelText !== 'profile') continue;

    return {
      username: m[1],
      avatarUrl: img ? img.currentSrc || img.src || undefined : undefined,
    };
  }
  return {};
}

const NistaApp: React.FC = () => {
  const [settings, setSettings] = useState<NistaSettings>(DEFAULT_SETTINGS);
  const [stats, setStats] = useState<GhostStats>(createEmptyGhostStats);
  const [profiles, setProfiles] = useState<ProfileSummary[]>([]);
  const [activeHint, setActiveHint] = useState<{ username?: string; avatarUrl?: string; fullName?: string }>({});
  const [pinnedCount, setPinnedCount] = useState(0);
  const [downloadCount, setDownloadCount] = useState(0);
  const [deletedCount, setDeletedCount] = useState(0);
  const [reelCount, setReelCount] = useState(0);
  const [loopModalCount, setLoopModalCount] = useState<number | null>(null);

  const [vaultOpen, setVaultOpen] = useState<VaultTab | null>(null);
  const [storyStudioOpen, setStoryStudioOpen] = useState(false);
  const [profileDlUser, setProfileDlUser] = useState<string | null>(null);
  const [scheduleDm, setScheduleDm] = useState<{ threadId: string; recipientName?: string } | null>(null);
  const [autoBlurReason, setAutoBlurReason] = useState<'screenshare' | 'screenshot' | 'lock' | null>(null);
  const [diagOpen, setDiagOpen] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [lightbox, setLightbox] = useState<LightboxPayload | null>(null);
  const [dlMenu, setDlMenu] = useState<{ ctx: ActiveMediaContext; anchorRect: DOMRect } | null>(null);
  const [toast, setToast] = useState<{ msg: string; isError?: boolean } | null>(null);
  const [folderPermBanner, setFolderPermBanner] = useState<{ pendingCount: number; folderName: string } | null>(null);

  const settingsRef = useRef(settings);
  settingsRef.current = settings;
  const profilesRef = useRef(profiles);
  profilesRef.current = profiles;
  const toggleAutoSaveRef = useRef<(user: string, enabled: boolean) => Promise<void>>(async () => {});
  const loopGuardRef = useRef<ReelLoopGuard | null>(null);
  const toastTimerRef = useRef<number | null>(null);
  const lastApiCapturedKeyRef = useRef<string>('');
  const lastDomCapturedKeyRef = useRef<string>('');
  const lastApiCapturedUserRef = useRef<string>('');
  const lastBadgeStateRef = useRef<string>('');

  const theme = settings.focus.theme || (settings.focus.oledDark ? 'royal-black' : 'royal-dark');

  const getActiveOwnerId = (): string | undefined =>
    profilesRef.current.find((p) => p.isActive)?.meta.id || getActiveIgUserIdFromCookie();

  const resolveActiveOwnerId = async (): Promise<string | undefined> => {
    const syncId = getActiveOwnerId();
    if (syncId) return syncId;
    const res = await sendBg<{ ok?: boolean; userId?: string }>({ type: 'NISTA_GET_ACTIVE_USER_ID' });
    return res?.ok && res.userId ? res.userId : undefined;
  };

  const showToast = (msg: string, isError = false) => {
    setToast({ msg, isError });
    if (toastTimerRef.current !== null) window.clearTimeout(toastTimerRef.current);
    toastTimerRef.current = window.setTimeout(() => setToast(null), 3200);
  };

  const updateSettings = async (patch: SettingsPatch): Promise<boolean> => {
    const res = await sendBg({ type: 'NISTA_UPDATE_SETTINGS', patch });
    if (res?.ok && res.settings) {
      setSettings(res.settings);
      settingsRef.current = res.settings;
      emitIsoToMain({
        kind: 'settings_sync',
        settings: res.settings.ghost,
        loopStories: res.settings.ux.loopStories,
        backgroundReelPlay: res.settings.ux.backgroundReelPlay !== false,
      });
      applyPageStyles(res.settings.focus, res.settings.ux);
      loopGuardRef.current?.updateSettings(res.settings.loopGuard);
      if (typeof res.dnrActive === 'boolean') {
        setStats((prev) => ({
          ...prev,
          health: { ...prev.health, dnrActive: res.dnrActive! },
        }));
      }
      return true;
    }
    return false;
  };

  const handleToggleAutoSaveUser = async (user: string, enabled: boolean): Promise<void> => {
    const norm = user.trim().replace(/^@+/, '').toLowerCase();
    if (!norm) return;
    const ownerId = await resolveActiveOwnerId();
    const cur = getTrackedUsersForAccount(settingsRef.current.downloads, ownerId);
    const next = enabled ? Array.from(new Set([...cur, norm])) : cur.filter((u) => u !== norm);
    const scoped = setTrackedUsersForAccount(settingsRef.current.downloads, ownerId, next);
    const dlPatch = {
      ...scoped,
      ...(enabled ? { autoSaveStories: true } : {}),
    };

    const savedOk = await updateSettings({ downloads: dlPatch });
    if (!savedOk) {
      showToast(`Could not update auto-save setting for @${norm}.`, true);
      return;
    }
    window.dispatchEvent(new CustomEvent('nista:autosave-updated'));

    if (!enabled) {
      showToast(`Stopped auto-saving stories from @${norm}.`);
      return;
    }

    const nextSettings = {
      ...settingsRef.current.downloads,
      ...dlPatch,
      autoSaveStoryUsers: [norm],
      autoSaveStoryUsersByAccount: {
        ...(dlPatch.autoSaveStoryUsersByAccount || {}),
        ...(ownerId ? { [ownerId]: [norm] } : {}),
      },
    };
    const r = await checkAutoSaveStoriesForUsers(nextSettings, { force: true, activeUserId: ownerId });
    if (r.saved > 0) {
      void refreshCounts();
      showToast(`Auto-saved ${r.saved} live stor${r.saved === 1 ? 'y' : 'ies'} from @${norm}.`);
      return;
    }
    if (r.needsFolderPermission) {
      void getRememberedFolderStatus().then((st) => {
        if (st.name && st.permission !== 'granted') {
          setFolderPermBanner({ pendingCount: r.pendingPermissionCount || 1, folderName: st.name });
        }
      });
      showToast(`Auto-save ON for @${norm} — click Allow on the folder banner to save silently.`, true);
      return;
    }
    if (r.skipReason === 'logged_out') {
      showToast(`Auto-save ON for @${norm} — log into Instagram to start checking stories.`, true);
      return;
    }

    const statusRes = await sendBg<{
      ok?: boolean;
      activeUserId?: string;
      statuses?: Record<string, AutoSaveAccountStatus>;
    }>({ type: 'NISTA_AUTOSAVE_STATUS' });
    const resolvedOwnerId = ownerId || statusRes?.activeUserId;
    const statusKey = getAutoSaveStatusKey(norm, resolvedOwnerId);
    const st = getAutoSaveStatus(statusRes?.statuses, norm, resolvedOwnerId);
    const directError = r.errors?.[norm] || r.errors?.[statusKey];

    if ((r.failed ?? 0) > 0 || directError || st?.lastResult === 'error') {
      showToast(
        `Auto-save ON for @${norm} — check failed: ${directError || st?.lastError || 'will retry automatically'}.`,
        true,
      );
    } else if (st?.lastResult === 'private_not_followed') {
      showToast(`Auto-save ON for @${norm} — private account (follow first).`, true);
    } else if (st?.lastResult === 'downloading') {
      showToast(`Auto-save ON for @${norm} — downloading live story…`);
    } else if (st?.lastResult === 'up_to_date') {
      showToast(`Auto-save ON for @${norm} — today's live stories are already saved.`);
    } else if (st?.lastResult === 'no_stories') {
      showToast(`Auto-save ON for @${norm} — no active stories right now (will save future stories).`);
    } else if (r.skipReason === 'disabled') {
      showToast(`Auto-save is paused — enable Auto-Save Stories in Settings to check @${norm}.`, true);
    } else {
      showToast(`Auto-save ON for @${norm} — will save future stories automatically.`);
    }
  };
  toggleAutoSaveRef.current = handleToggleAutoSaveUser;

  const refreshProfiles = async () => {
    const res = await sendBg<{ ok: boolean; profiles?: ProfileSummary[] }>({
      type: 'NISTA_PROFILES_LIST',
    });
    if (res?.ok && res.profiles) setProfiles(res.profiles);
  };

  const autoCaptureProfile = async (hint: {
    username?: string;
    fullName?: string;
    avatarUrl?: string;
    source?: 'api' | 'dom';
  }) => {
    const source = hint.source || 'dom';
    const key = `${source}|${hint.username || ''}|${hint.avatarUrl || ''}`;
    if (!hint.username && !hint.avatarUrl) return;
    if (source === 'api') {
      if (lastApiCapturedKeyRef.current === key) return;
      lastApiCapturedKeyRef.current = key;
      if (hint.username && hint.avatarUrl) {
        lastApiCapturedUserRef.current = hint.username.toLowerCase();
      }
    } else {
      if (hint.username && lastApiCapturedUserRef.current === hint.username.toLowerCase()) return;
      if (lastDomCapturedKeyRef.current === key) return;
      lastDomCapturedKeyRef.current = key;
    }
    const res = await sendBg<{ ok: boolean; profiles?: ProfileSummary[] }>({
      type: 'NISTA_PROFILES_AUTO_CAPTURE',
      username: hint.username,
      fullName: hint.fullName,
      avatarUrl: hint.avatarUrl,
      source,
    } as BgMessage);
    if (res?.ok && res.profiles) {
      setProfiles(res.profiles);
    }
  };

  const refreshCounts = async () => {
    const [vaultCounts, pinTotal, dlRes] = await Promise.all([
      getVaultCounts().catch(() => ({ total: 0, deleted: 0 })),
      getPinnedCount().catch(() => 0),
      sendBg<{ ok: boolean; count?: number }>({ type: 'NISTA_GET_DOWNLOAD_COUNT' }).catch(() => ({
        ok: false,
        count: 0,
      })),
    ]);
    setDeletedCount(vaultCounts.deleted);
    setPinnedCount(pinTotal);
    if (dlRes?.ok && typeof dlRes.count === 'number') {
      setDownloadCount(dlRes.count);
    }
  };

  const performDownload = async (
    ctx: ActiveMediaContext,
    mode: 'single' | 'photo' | 'video' | 'audio' | 'all',
    category?: string,
    reason?: string,
  ) => {
    try {
      const cat = category || undefined;
      const effectiveMode =
        mode === 'single' && ctx.currentVideoUrl
          ? 'video'
          : mode === 'single' &&
              ctx.isStory &&
              ctx.hasMusicOrAudio &&
              settingsRef.current.downloads.preferPhotoForMusicStories &&
              !ctx.currentVideoUrl
            ? 'photo'
            : mode;
      const res = await downloadContextMedia(
        ctx,
        effectiveMode,
        cat,
        settingsRef.current.downloads.bundleCarouselAsZip,
        reason,
        settingsRef.current.downloads.preferPhotoForMusicStories,
      );
      if (res.ok) {
        await refreshCounts();
        const dest = res.folder ? `Nista/${res.folder}` : 'Nista';
        showToast(
          effectiveMode === 'all'
            ? `Saved ${res.count ?? ctx.allSlides.length} items to ${dest}`
            : `Saved ${effectiveMode} to ${dest}`,
        );
      } else {
        showToast(res.error || 'Download failed', true);
      }
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Download error', true);
    }
  };

  useEffect(() => {
    const sig = `${stats.blockedTotal}|${settings.ghost.enabled ? 1 : 0}`;
    if (!isExtAlive()) return;
    if (lastBadgeStateRef.current === sig) return;
    lastBadgeStateRef.current = sig;
    void safeSendBg({
      type: 'NISTA_UPDATE_BADGE',
      blockedCount: stats.blockedTotal,
      ghostEnabled: settings.ghost.enabled,
    });
  }, [stats.blockedTotal, settings.ghost.enabled]);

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
        emitIsoToMain({
          kind: 'settings_sync',
          settings: res.settings.ghost,
          loopStories: res.settings.ux.loopStories,
          backgroundReelPlay: res.settings.ux.backgroundReelPlay !== false,
        });
        applyPageStyles(res.settings.focus, res.settings.ux);
      }
      emitIsoToMain({ kind: 'request_health' });

      const domProfile = detectProfileFromDom();
      if (domProfile.username || domProfile.avatarUrl) {
        setActiveHint((prev) => ({ ...prev, ...domProfile }));
        await autoCaptureProfile({ ...domProfile, source: 'dom' });
      }
      await Promise.all([refreshProfiles(), refreshCounts()]);
    };
    void init();

    const onStorage = (changes: Record<string, chrome.storage.StorageChange>, area: string) => {
      if (area !== 'local') return;
      if (changes[SETTINGS_STORAGE_KEY]) {
        const next = changes[SETTINGS_STORAGE_KEY].newValue as NistaSettings | undefined;
        if (next) {
          setSettings(next);
          settingsRef.current = next;
          if (!next.focus.panicBlur) setAutoBlurReason(null);
          emitIsoToMain({
            kind: 'settings_sync',
            settings: next.ghost,
            loopStories: next.ux.loopStories,
            backgroundReelPlay: next.ux.backgroundReelPlay !== false,
          });
          applyPageStyles(next.focus, next.ux);
          loopGuardRef.current?.updateSettings(next.loopGuard);
        }
      }
      if (changes[PROFILES_STORAGE_KEY]) {
        void refreshProfiles();
      }
    };
    chrome.storage.onChanged.addListener(onStorage);

    const onRuntimeMessage = (
      msg: {
        type?: string;
        reason?: 'screenshare' | 'screenshot' | 'lock';
        pendingCount?: number;
        userId?: string;
        username?: string;
        preferPhotoForMusicStories?: boolean;
        gqlTemplate?: StoryGqlTemplate;
        item?: {
          url: string;
          filename: string;
          category: string;
          kind: 'image' | 'video' | 'audio';
          reason?: string;
          username?: string;
        };
      },
      _sender: chrome.runtime.MessageSender,
      sendResponse: (res?: unknown) => void,
    ) => {
      if (msg?.type === 'NISTA_OPEN_SETTINGS_MODAL') {
        setSettingsOpen(true);
      } else if (msg?.type === 'NISTA_AUTO_BLUR_ACTIVATED') {
        const reason = msg.reason || 'lock';
        setAutoBlurReason(reason);
        showToast(
          reason === 'screenshare'
            ? 'Screen share detected — Blur Mode ON.'
            : 'Blur Mode auto-enabled for privacy.',
        );
      } else if (msg?.type === 'NISTA_AUTOSAVE_UPDATED') {
        window.dispatchEvent(new CustomEvent('nista:counts-changed'));
        window.dispatchEvent(new CustomEvent('nista:autosave-updated'));
      } else if (msg?.type === 'NISTA_AUTOSAVE_NEEDS_PERMISSION') {
        void getRememberedFolderStatus().then((st) => {
          if (st.name && st.permission !== 'granted') {
            setFolderPermBanner({
              pendingCount: msg.pendingCount || 1,
              folderName: st.name,
            });
          }
        });
      } else if (msg?.type === 'NISTA_PAGE_FETCH_STORIES' && msg.userId && msg.username) {
        void listActiveStoriesWithDiagnostics(
          msg.userId,
          msg.username,
          Boolean(msg.preferPhotoForMusicStories),
          undefined,
          msg.gqlTemplate,
        )
          .then(({ stories, error }) => {
            if (stories.length > 0) {
              sendResponse({
                ok: true,
                stories: stories.map((s) => ({
                  storyId: s.storyId,
                  url: s.url,
                  filename: s.filename,
                  kind: s.kind,
                  takenAt: s.takenAt,
                })),
              });
            } else if (error) {
              sendResponse({ ok: false, error });
            } else {
              sendResponse({ ok: true, stories: [] });
            }
          })
          .catch((err) => {
            sendResponse({
              ok: false,
              error: err instanceof Error ? err.message : String(err),
            });
          });
        return true;
      } else if (msg?.type === 'NISTA_WRITE_AUTOSAVE_TO_FOLDER' && msg.item) {
        void tryWriteAutoSaveToRememberedFolder(msg.item)
          .then((res) => sendResponse(res))
          .catch((err) =>
            sendResponse({
              ok: false,
              reason: 'error',
              error: err instanceof Error ? err.message : String(err),
            }),
          );
        return true;
      }
    };
    chrome.runtime.onMessage.addListener(onRuntimeMessage);

    const onCountsChanged = () => {
      void refreshCounts();
    };
    const onOpenStoryStudio = () => {
      setStoryStudioOpen(true);
    };
    const onCustomToast = (e: Event) => {
      const detail = (e as CustomEvent<{ msg?: string; isError?: boolean }>).detail;
      if (detail?.msg) {
        showToast(detail.msg, Boolean(detail.isError));
      }
    };
    const onToggleAutoSaveEvent = (e: Event) => {
      const detail = (e as CustomEvent<{ username?: string; enabled?: boolean }>).detail;
      if (!detail?.username) return;
      void toggleAutoSaveRef.current(detail.username, Boolean(detail.enabled));
    };

    const onOpenScheduleDm = (e: Event) => {
      const detail = (e as CustomEvent<{ threadId?: string; recipientName?: string }>).detail;
      if (detail?.threadId) {
        setScheduleDm({ threadId: detail.threadId, recipientName: detail.recipientName });
      }
    };

    window.addEventListener('nista:counts-changed', onCountsChanged);
    window.addEventListener('nista:open-story-studio', onOpenStoryStudio);
    window.addEventListener('nista:toast', onCustomToast);
    window.addEventListener('nista:toggle-autosave-user', onToggleAutoSaveEvent);
    window.addEventListener('nista:open-schedule-dm', onOpenScheduleDm);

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
          const ownerId = getActiveOwnerId();
          const stamped = ownerId
            ? payload.messages.map((m) => ({ ...m, ownerUserId: m.ownerUserId || ownerId }))
            : payload.messages;
          void (async () => {
            await upsertVaultMessages(stamped);
            if (settingsRef.current.vault.cacheMediaLocally) {
              for (const m of stamped) {
                if (m.mediaUrl && (m.type === 'image' || m.type === 'voice')) {
                  try {
                    if (await hasMediaBlob(m.messageId)) continue;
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
              await refreshCounts();
              showToast(`Saved ${updated.length} unsent message${updated.length > 1 ? 's' : ''}.`);
              void renderDeletedMessagesBanner(settingsRef.current);
            }
          })();
          break;
        }
        case 'media_meta': {
          void upsertMediaMetaBatch(payload.items);
          for (const item of payload.items) {
            if (item.isStory && item.username) {
              void maybeAutoSavePassiveStory(item, settingsRef.current.downloads).then((saved) => {
                if (saved) showToast(`Auto-saved @${item.username}'s story.`);
              });
            }
          }
          break;
        }
        case 'story_seen_attempt': {
          if (settingsRef.current.vault.keepStoryGhostHistory) {
            const ownerId = getActiveOwnerId();
            void addStoryHistory(
              ownerId ? { ...payload.story, ownerUserId: payload.story.ownerUserId || ownerId } : payload.story,
            );
          }
          break;
        }
        case 'story_viewers': {
          if (settingsRef.current.vault.trackOwnStoryViewers) {
            const ownerId = getActiveOwnerId();
            const stampedViewers = ownerId
              ? payload.viewers.map((v) => ({ ...v, ownerUserId: v.ownerUserId || ownerId }))
              : payload.viewers;
            void (async () => {
              const res = await upsertStoryViewers(payload.storyId, stampedViewers);
              if (res.added > 0) {
                showToast(`Tracked ${res.added} new story viewer${res.added > 1 ? 's' : ''}.`);
              }
              if (res.unliked > 0 && settingsRef.current.vault.trackLikeChanges) {
                showToast(`${res.unliked} viewer${res.unliked > 1 ? 's' : ''} unliked your story.`);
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
        case 'screen_share_started': {
          if (settingsRef.current.focus.autoBlurOnScreenShare !== false) {
            if (!settingsRef.current.focus.panicBlur) {
              void updateSettings({ focus: { panicBlur: true } });
            }
            setAutoBlurReason('screenshare');
            showToast('Screen share detected — Blur Mode ON.');
          }
          break;
        }
        case 'story_gql_template': {
          void sendBg({ type: 'NISTA_SAVE_STORY_GQL_TEMPLATE', template: payload.template });
          break;
        }
        case 'active_profile_hint': {
          const nextHint = {
            username: payload.username,
            avatarUrl: payload.avatarUrl,
            fullName: payload.fullName,
            source: 'api' as const,
          };
          setActiveHint((prev) => ({
            username: nextHint.username || prev.username,
            avatarUrl: nextHint.avatarUrl || prev.avatarUrl,
            fullName: nextHint.fullName || prev.fullName,
          }));
          void autoCaptureProfile(nextHint);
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
      onTogglePin: async (ctx) => {
        const pinned = await togglePinForContext(ctx);
        await refreshCounts();
        return pinned;
      },
      onRepost: async (ctx, rootEl) => {
        const nativeBtn = findNativeRepostButton(rootEl);
        if (nativeBtn) {
          nativeBtn.click();
          showToast('Triggered Instagram Repost');
          return;
        }
        await performDownload(ctx, 'single');
        showToast('Native repost unavailable here — saved media instead');
      },
      onOpenRawTab: (ctx) => {
        void (async () => {
          const res = await resolveDirectMediaResult(ctx);
          if (!res.url) {
            showToast(res.reason || 'Direct CDN link unavailable for this item.', true);
            return;
          }
          await sendBg({ type: 'NISTA_OPEN_TAB', url: res.url });
        })();
      },
      onOpenStoryStudio: () => {
        setStoryStudioOpen(true);
      },
      onOpenProfileDownload: (username) => {
        setProfileDlUser(username);
      },
    };

    // Sync real x-ig-www-claim to background worker so chrome.alarms fetches authenticate identically,
    // and force-check ALL tracked auto-save accounts immediately whenever Instagram opens!
    const syncClaimToBg = () => {
      try {
        const claim = sessionStorage.getItem('www-claim-v2');
        if (claim) void sendBg({ type: 'NISTA_SYNC_WWW_CLAIM', claim });
      } catch {
        // ignore
      }
    };
    let lastAutoCheckAt = 0;
    let lastHiddenAt = 0;
    let autoStoryRetryTimer: number | null = null;
    const runAutoStoryCheck = (force = false, allowRetry = false) => {
      if (!isExtAlive()) return;
      const now = Date.now();
      if (!force && now - lastAutoCheckAt < 60_000) return;
      lastAutoCheckAt = now;
      syncClaimToBg();
      void sendBg<{
        ok: boolean;
        saved?: number;
        failed?: number;
        needsFolderPermission?: boolean;
        pendingPermissionCount?: number;
      }>({
        type: 'NISTA_AUTOSAVE_CHECK_NOW',
        force,
      }).then((res) => {
        if (res?.saved && res.saved > 0) {
          void refreshCounts();
          showToast(`Auto-saved ${res.saved} new stor${res.saved === 1 ? 'y' : 'ies'}.`);
        }
        if (res?.needsFolderPermission) {
          void getRememberedFolderStatus().then((st) => {
            if (st.name && st.permission !== 'granted') {
              setFolderPermBanner({
                pendingCount: res.pendingPermissionCount || 1,
                folderName: st.name,
              });
            }
          });
        } else if (allowRetry && res?.failed && res.failed > 0 && !disposed) {
          // Retry once after IG hydration finishes refreshing live fb_dtsg/lsd/doc_id tokens
          if (autoStoryRetryTimer !== null) window.clearTimeout(autoStoryRetryTimer);
          autoStoryRetryTimer = window.setTimeout(() => runAutoStoryCheck(true, false), 6500);
        }
        window.dispatchEvent(new CustomEvent('nista:autosave-updated'));
      });
    };
    const autoStoryTimer = window.setTimeout(() => {
      void getRememberedFolderStatus().then((st) => {
        if (
          st.name &&
          st.permission !== 'granted' &&
          settingsRef.current.downloads.autoSaveStories &&
          getTrackedUsersForAccount(settingsRef.current.downloads, getActiveOwnerId()).length > 0
        ) {
          setFolderPermBanner({ pendingCount: 0, folderName: st.name });
        }
      });
      runAutoStoryCheck(true, true);
    }, 1800);
    const autoStoryInterval = window.setInterval(() => runAutoStoryCheck(false, false), 10 * 60 * 1000);
    const onVisibilityChange = () => {
      if (document.hidden) {
        lastHiddenAt = Date.now();
        return;
      }
      // Re-check automatically when returning to Instagram after sleeping/switching away >= 5m
      if (lastHiddenAt > 0 && Date.now() - lastHiddenAt >= 5 * 60 * 1000) {
        runAutoStoryCheck(true, false);
      }
    };
    document.addEventListener('visibilitychange', onVisibilityChange);

    const stopHoverCtrl = attachHoverControls(() => settingsRef.current, callbacks);

    const runDomPass = () => {
      if (!isExtAlive()) {
        window.clearInterval(domInterval);
        return;
      }
      const cur = settingsRef.current;
      applyPageStyles(cur.focus, cur.ux);
      enhanceExactDates(cur.ux);
      enhanceCopyTools(cur.ux);
      scanAndInjectMediaToolbars(cur, callbacks);
      bindProfileZoom(cur, callbacks);
      injectDmHeaderControls(cur, callbacks);
      void injectInlineStoryViewerTimes(cur);
      void renderDeletedMessagesBanner(cur);

      const domProfile = detectProfileFromDom();
      if (domProfile.username) {
        setActiveHint((prev) =>
          prev.username === domProfile.username && prev.avatarUrl === domProfile.avatarUrl
            ? prev
            : { ...prev, ...domProfile },
        );
        void autoCaptureProfile({ ...domProfile, source: 'dom' });
      }
    };

    const domInterval = window.setInterval(runDomPass, 1400);
    runDomPass();

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.altKey && e.shiftKey && e.key.toLowerCase() === 'b') {
        e.preventDefault();
        const nextBlur = !settingsRef.current.focus.panicBlur;
        void updateSettings({ focus: { panicBlur: nextBlur } });
        if (!nextBlur) setAutoBlurReason(null);
        showToast(nextBlur ? 'Blur Mode ON' : 'Blur Mode OFF');
        return;
      }
      // Auto-Blur on Screenshot shortcuts even if Blur Mode wasn't on before
      const isPrintScreen = e.key === 'PrintScreen' || e.code === 'PrintScreen';
      const isSnipWin = e.metaKey && e.shiftKey && e.key.toLowerCase() === 's';
      const isSnipCtrl = e.ctrlKey && e.shiftKey && e.key.toLowerCase() === 's';
      const isMacShot = e.metaKey && e.shiftKey && ['3', '4', '5'].includes(e.key);
      if (
        settingsRef.current.focus.autoBlurOnScreenshot !== false &&
        (isPrintScreen || isSnipWin || isSnipCtrl || isMacShot)
      ) {
        if (!settingsRef.current.focus.panicBlur) {
          void updateSettings({ focus: { panicBlur: true } });
        }
        setAutoBlurReason('screenshot');
        showToast('Screenshot detected — Blur Mode ON.');
      }
    };
    const onBeforePrint = () => {
      if (settingsRef.current.focus.autoBlurOnScreenshot !== false) {
        if (!settingsRef.current.focus.panicBlur) {
          void updateSettings({ focus: { panicBlur: true } });
        }
        setAutoBlurReason('screenshot');
        showToast('Capture / Print detected — Blur Mode ON.');
      }
    };
    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('beforeprint', onBeforePrint);

    return () => {
      disposed = true;
      try {
        chrome.storage.onChanged.removeListener(onStorage);
        chrome.runtime.onMessage.removeListener(onRuntimeMessage);
      } catch {
        // ignore if context invalidated
      }
      window.removeEventListener('nista:counts-changed', onCountsChanged);
      window.removeEventListener('nista:open-story-studio', onOpenStoryStudio);
      window.removeEventListener('nista:toast', onCustomToast);
      window.removeEventListener('nista:toggle-autosave-user', onToggleAutoSaveEvent);
      window.removeEventListener('nista:open-schedule-dm', onOpenScheduleDm);
      stopBridge();
      guard.stop();
      stopReelsCtrl();
      stopHoverCtrl();
      window.clearTimeout(autoStoryTimer);
      if (autoStoryRetryTimer !== null) window.clearTimeout(autoStoryRetryTimer);
      window.clearInterval(autoStoryInterval);
      window.clearInterval(domInterval);
      document.removeEventListener('visibilitychange', onVisibilityChange);
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('beforeprint', onBeforePrint);
    };
  }, []);

  const navigateIg = (targetPath: string) => {
    const onReels = /^\/reels?(?:\/|$)/i.test(location.pathname);
    if (targetPath === '/' && onReels) {
      // Stop playing Reel video/audio immediately and force a clean exit to Home
      document.querySelectorAll('video').forEach((v) => {
        try {
          v.dataset.nistaAllowPause = '1';
          v.pause();
          v.muted = true;
        } catch {
          // ignore
        }
      });
      window.location.href = 'https://www.instagram.com/';
      return;
    }
    const existingLink = Array.from(document.querySelectorAll(`a[href="${targetPath}"]`)).find(
      (el) => !el.closest('#nista-shadow-root-host'),
    ) as HTMLAnchorElement | undefined;
    if (existingLink && !onReels) {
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
        pinnedCount={pinnedCount}
        downloadCount={downloadCount}
        deletedCount={deletedCount}
        reelCount={reelCount}
        onUpdate={(patch) => void updateSettings(patch)}
        onOpenVault={(tab) => setVaultOpen(tab)}
        onOpenStoryStudio={() => setStoryStudioOpen(true)}
        onOpenDiagnostics={() => {
          emitIsoToMain({ kind: 'request_health' });
          setDiagOpen(true);
        }}
        onOpenSettings={() => setSettingsOpen(true)}
        onSwitchProfile={async (profileId) => {
          const res = await sendBg({ type: 'NISTA_PROFILES_SWITCH', profileId });
          if (!res?.ok) showToast(res?.error || 'Switch failed.', true);
        }}
        onAddAccount={async () => {
          const res = await sendBg({ type: 'NISTA_PROFILES_ADD_ACCOUNT' });
          if (!res?.ok) showToast(res?.error || 'Could not start add-account flow.', true);
        }}
        onLogout={async () => {
          const res = await sendBg({ type: 'NISTA_PROFILES_LOGOUT' });
          if (!res?.ok) showToast(res?.error || 'Could not log out.', true);
        }}
        onUpdateProfileLabel={async (profileId, label) => {
          const res = await sendBg({ type: 'NISTA_PROFILES_UPDATE_META', profileId, label });
          if (res?.ok && res.profiles) {
            setProfiles(res.profiles);
            showToast('Updated account label.');
          }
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

      {profileDlUser && (
        <ProfileDownloadModal
          username={profileDlUser}
          downloadSettings={settings.downloads}
          activeAccountId={profiles.find((p) => p.isActive)?.meta.id || getActiveIgUserIdFromCookie()}
          timeZone={settings.ux.timeZone}
          onToggleAutoSaveUser={(user, enabled) => void handleToggleAutoSaveUser(user, enabled)}
          onClose={() => setProfileDlUser(null)}
          onToast={showToast}
        />
      )}

      {scheduleDm && (
        <ScheduleDmModal
          threadId={scheduleDm.threadId}
          recipientName={scheduleDm.recipientName}
          use24h={settings.ux.exactDate24h}
          timeZone={settings.ux.timeZone}
          onClose={() => setScheduleDm(null)}
          onToast={showToast}
        />
      )}

      {vaultOpen && (
        <VaultDrawer
          initialTab={vaultOpen}
          use24h={settings.ux.exactDate24h}
          timeZone={settings.ux.timeZone}
          trackLikeChanges={settings.vault.trackLikeChanges}
          activeAccountId={profiles.find((p) => p.isActive)?.meta.id || getActiveIgUserIdFromCookie()}
          activeUsername={profiles.find((p) => p.isActive)?.meta.username || activeHint.username}
          settings={settings}
          onUpdateSettings={(patch) => void updateSettings(patch)}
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
            else showToast('Media context unavailable for download.', true);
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

      {folderPermBanner && !toast && (
        <div
          className="nista-toast"
          style={{ display: 'inline-flex', alignItems: 'center', gap: 10, pointerEvents: 'auto' }}
        >
          <span>
            {folderPermBanner.pendingCount > 0
              ? `Auto-save found ${folderPermBanner.pendingCount} new stor${folderPermBanner.pendingCount === 1 ? 'y' : 'ies'} — allow "${folderPermBanner.folderName}/"`
              : `Auto-save folder "${folderPermBanner.folderName}/" needs permission after restart`}
          </span>
          <button
            type="button"
            className="nista-btn primary"
            style={{ padding: '3px 9px', fontSize: 11 }}
            onClick={async () => {
              const res = await regrantRememberedFolderPermission();
              if (res.status === 'granted') {
                setFolderPermBanner(null);
                showToast(`Folder "${res.handle.name}/" unlocked — saving today's stories…`);
                const activeId = await resolveActiveOwnerId();
                const run = await checkAutoSaveStoriesForUsers(settingsRef.current.downloads, {
                  force: true,
                  activeUserId: activeId,
                });
                if (run.saved > 0) {
                  void refreshCounts();
                  showToast(`Auto-saved ${run.saved} new stor${run.saved === 1 ? 'y' : 'ies'}.`);
                } else if (run.needsFolderPermission) {
                  showToast(`Folder permission is still required to save silently.`, true);
                } else if (run.skipReason === 'logged_out') {
                  showToast(`Folder active — log into Instagram to check tracked stories.`, true);
                } else if (run.failed && run.failed > 0) {
                  const firstErr = Object.values(run.errors || {})[0];
                  showToast(
                    `Folder active, ${run.failed} account check failed${firstErr ? `: ${firstErr}` : ' (will retry)'}.`,
                    true,
                  );
                } else {
                  showToast(`Folder "${res.handle.name}/" active — all tracked stories up to date.`);
                }
              } else if (res.status === 'cancelled') {
                showToast('Folder permission cancelled — auto-save remains paused.', true);
              } else {
                showToast('Could not access folder picker in this browser.', true);
              }
            }}
          >
            Allow
          </button>
          <button
            type="button"
            aria-label="Dismiss"
            onClick={() => setFolderPermBanner(null)}
            style={{ background: 'none', border: 'none', color: 'inherit', cursor: 'pointer', padding: 0, display: 'inline-flex' }}
          >
            <X size={13} />
          </button>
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
