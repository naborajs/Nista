import React, { useEffect, useRef, useState } from 'react';
import {
  Archive,
  Bookmark,
  Check,
  ChevronDown,
  ChevronLeft,
  Compass,
  Download,
  Eye,
  EyeOff,
  Film,
  Ghost,
  Heart,
  History,
  Home,
  LogOut,
  Menu,
  MessageCircle,
  MessageSquarePlus,
  Moon,
  Pencil,
  Pin,
  PlusSquare,
  Search,
  Settings,
  Sun,
  Trash2,
  User,
  UserCog,
  UserPlus,
} from 'lucide-react';
import { countActiveFeatures } from '../shared/constants';
import type { NistaSettings, NistaTheme, ProfileSummary } from '../shared/types';
import type { SettingsPatch } from '../storage/settings';
import { HamburgerMenu } from './HamburgerMenu';
import type { VaultTab } from './VaultDrawer';

interface Props {
  settings: NistaSettings;
  profiles: ProfileSummary[];
  activeHint: { username?: string; avatarUrl?: string; fullName?: string };
  pinnedCount: number;
  downloadCount: number;
  deletedCount: number;
  reelCount: number;
  onUpdate: (patch: SettingsPatch) => void;
  onOpenVault: (tab: VaultTab) => void;
  onOpenStoryStudio: () => void;
  onOpenDiagnostics: () => void;
  onOpenSettings: () => void;
  onSwitchProfile: (id: string) => void;
  onAddAccount: () => void;
  onLogout: () => void;
  onUpdateProfileLabel: (id: string, label: string) => void;
  onDeleteProfile: (id: string) => void;
  onNavigate: (path: string) => void;
}

const THEME_CYCLE: NistaTheme[] = ['royal-dark', 'royal-black', 'cream-white', 'coral-light', 'coral-dark'];
const THEME_LABEL: Record<NistaTheme, string> = {
  'royal-dark': 'Royal Dark',
  'royal-black': 'Royal Black',
  'cream-white': 'Cream White',
  'coral-light': 'Coral Light',
  'coral-dark': 'Coral Dark',
};

function triggerIgSidebarControl(label: 'Search' | 'Notifications', fallbackPath?: string): void {
  const candidates = Array.from(
    document.querySelectorAll(
      `svg[aria-label="${label}"], a[aria-label="${label}"], [role="button"][aria-label="${label}"]`,
    ),
  );
  for (const node of candidates) {
    if (node.closest('#nista-shadow-root-host')) continue;
    const target = (node.closest('a, button, div[role="button"]') || node) as HTMLElement | null;
    if (target) {
      target.click();
      return;
    }
  }
  if (label === 'Notifications') {
    const link = document.querySelector('a[href^="/notifications"]') as HTMLAnchorElement | null;
    if (link) {
      link.click();
      return;
    }
  }
  if (fallbackPath) {
    window.location.href = `https://www.instagram.com${fallbackPath}`;
  }
}

function findIgProfileNavLink(): HTMLAnchorElement | null {
  const navLinks = Array.from(
    document.querySelectorAll('nav a[href^="/"], [data-nista-ig-sidebar="1"] a[href^="/"]'),
  );
  const reserved = /^(explore|reels|reel|direct|stories|accounts|p|tv|notifications|your_activity|archive|saved|live)$/i;
  for (const node of navLinks) {
    if (!(node instanceof HTMLAnchorElement)) continue;
    if (
      node.closest(
        '#nista-shadow-root-host, main, div[role="main"], article, section, [role="dialog"], [role="menu"]',
      )
    ) {
      continue;
    }
    const href = node.getAttribute('href') || '';
    const m = href.match(/^\/([A-Za-z0-9._]+)\/?$/);
    if (!m?.[1] || reserved.test(m[1])) continue;
    const hasAvatar = Boolean(node.querySelector('img[alt*="profile picture" i]'));
    const text = node.textContent?.trim().toLowerCase() || '';
    if (hasAvatar || text === 'profile') {
      return node;
    }
  }
  return null;
}

export const Sidebar: React.FC<Props> = ({
  settings,
  profiles,
  activeHint,
  pinnedCount,
  downloadCount,
  deletedCount,
  reelCount,
  onUpdate,
  onOpenVault,
  onOpenStoryStudio,
  onOpenDiagnostics,
  onOpenSettings,
  onSwitchProfile,
  onAddAccount,
  onLogout,
  onUpdateProfileLabel,
  onDeleteProfile,
  onNavigate,
}) => {
  const [switcherOpen, setSwitcherOpen] = useState(false);
  const [manageAccounts, setManageAccounts] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editingLabel, setEditingLabel] = useState('');
  const [menuOpen, setMenuOpen] = useState(false);
  const [resizing, setResizing] = useState(false);

  const widthRef = useRef(settings.ux.sidebarWidth || 228);
  const accountBtnRef = useRef<HTMLButtonElement | null>(null);
  const switcherRef = useRef<HTMLDivElement | null>(null);
  const hamburgerBtnRef = useRef<HTMLButtonElement | null>(null);

  const collapsed = settings.ux.sidebarCollapsed;
  const sidebarWidth = collapsed ? 64 : Math.min(340, Math.max(196, settings.ux.sidebarWidth || 228));
  const theme: NistaTheme = settings.focus.theme || (settings.focus.oledDark ? 'royal-black' : 'royal-dark');
  const activeProfile = profiles.find((p) => p.isActive);
  const displayUser = activeProfile?.meta.username || activeHint.username || 'Account';
  const displayAvatar = activeProfile?.meta.avatarUrl || activeHint.avatarUrl;
  const profileUsername = activeProfile?.meta.username || activeHint.username;
  const path = location.pathname;
  const featureCounts = countActiveFeatures(settings);

  useEffect(() => {
    if (!switcherOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setSwitcherOpen(false);
        setManageAccounts(false);
        setEditingId(null);
      }
    };
    const onPointerDown = (e: PointerEvent) => {
      const pathNodes = e.composedPath();
      if (switcherRef.current && pathNodes.includes(switcherRef.current)) return;
      if (accountBtnRef.current && pathNodes.includes(accountBtnRef.current)) return;
      setSwitcherOpen(false);
      setManageAccounts(false);
      setEditingId(null);
    };
    window.addEventListener('keydown', onKeyDown, true);
    window.addEventListener('pointerdown', onPointerDown, true);
    return () => {
      window.removeEventListener('keydown', onKeyDown, true);
      window.removeEventListener('pointerdown', onPointerDown, true);
    };
  }, [switcherOpen]);

  useEffect(() => {
    document.body.style.removeProperty('padding-left');
  }, [collapsed, settings.ux.sidebarEnabled, settings.ux.sidebarWidth]);

  const cycleTheme = () => {
    const idx = THEME_CYCLE.indexOf(theme);
    const next = THEME_CYCLE[(idx + 1) % THEME_CYCLE.length] ?? 'royal-dark';
    onUpdate({ focus: { theme: next } });
  };

  const startResize = (e: React.MouseEvent) => {
    e.preventDefault();
    const startX = e.clientX;
    const startWidth = sidebarWidth;
    setResizing(true);

    const onMove = (ev: MouseEvent) => {
      const next = Math.min(340, Math.max(196, startWidth + (ev.clientX - startX)));
      widthRef.current = next;
      const el = document
        .querySelector('#nista-shadow-root-host')
        ?.shadowRoot?.querySelector('.nista-sidebar') as HTMLElement | null;
      if (el) el.style.width = `${next}px`;
      document.body.style.setProperty('padding-left', `${next}px`, 'important');
    };

    const onUp = () => {
      setResizing(false);
      window.removeEventListener('mousemove', onMove);
      window.removeEventListener('mouseup', onUp);
      onUpdate({ ux: { sidebarWidth: widthRef.current } });
    };

    window.addEventListener('mousemove', onMove);
    window.addEventListener('mouseup', onUp);
  };

  if (!settings.ux.sidebarEnabled) {
    return (
      <button
        type="button"
        className="nista-reopen-fab"
        onClick={() => onUpdate({ ux: { sidebarEnabled: true } })}
      >
        <Ghost size={14} /> Nista
      </button>
    );
  }

  return (
    <>
      <aside
        className={`nista-sidebar ${collapsed ? 'hover-rail' : ''} ${collapsed && (switcherOpen || menuOpen) ? 'rail-open' : ''} ${resizing ? 'resizing' : ''}`}
        style={{ width: sidebarWidth }}
      >
        {!collapsed && (
          <div className="nista-resize-edge" onMouseDown={startResize} title="Drag to resize sidebar" />
        )}

        {/* Top Bar: [Account avatar + username v] | [Ghost] | [Theme] | [Hamburger] | [Collapse] */}
        <div className="nista-topbar">
          {collapsed ? (
            <div className="nista-rail-topbar">
              <button
                ref={accountBtnRef}
                type="button"
                className="nista-logo-btn nista-rail-top-avatar"
                onClick={() => {
                  setMenuOpen(false);
                  setSwitcherOpen((o) => !o);
                }}
                title={displayUser !== 'Account' ? `Switch account (@${displayUser})` : 'Switch Instagram account'}
                aria-label="Switch Instagram account"
              >
                {displayAvatar ? (
                  <img src={displayAvatar} alt={displayUser} className="nista-avatar" style={{ width: 26, height: 26 }} />
                ) : (
                  <Ghost size={19} />
                )}
              </button>
              <span className="nista-label-text nista-rail-brand">Nista</span>
              <div className="nista-rail-actions">
                <button
                  ref={hamburgerBtnRef}
                  type="button"
                  className={`nista-icon-pill ${menuOpen ? 'active' : ''}`}
                  style={{ width: 26, height: 26 }}
                  onClick={() => {
                    setSwitcherOpen(false);
                    setMenuOpen((o) => !o);
                  }}
                  title="Quick Menu"
                  aria-label="Open Nista quick menu"
                >
                  <Menu size={13} />
                </button>
                <button
                  type="button"
                  className="nista-icon-pill"
                  style={{ width: 26, height: 26 }}
                  onClick={() => {
                    setSwitcherOpen(false);
                    setMenuOpen(false);
                    onUpdate({ ux: { sidebarCollapsed: false } });
                  }}
                  title="Pin sidebar open"
                  aria-label="Pin sidebar open"
                >
                  <Pin size={13} />
                </button>
              </div>
            </div>
          ) : (
            <>
              <button
                ref={accountBtnRef}
                type="button"
                className="nista-account-btn"
                onClick={() => {
                  setMenuOpen(false);
                  setSwitcherOpen((o) => !o);
                }}
                title="Switch Instagram account"
              >
                {displayAvatar ? (
                  <img src={displayAvatar} alt={displayUser} className="nista-avatar" />
                ) : (
                  <span className="nista-avatar">{displayUser.slice(0, 1).toUpperCase()}</span>
                )}
                <span
                  style={{
                    fontWeight: 600,
                    fontSize: 12,
                    overflow: 'hidden',
                    textOverflow: 'ellipsis',
                    whiteSpace: 'nowrap',
                    flex: 1,
                    textAlign: 'left',
                  }}
                >
                  {displayUser}
                </span>
                <ChevronDown size={13} />
              </button>

              <button
                type="button"
                className={`nista-icon-pill ${settings.ghost.enabled ? 'active' : ''}`}
                onClick={() => onUpdate({ ghost: { enabled: !settings.ghost.enabled } })}
                title={settings.ghost.enabled ? 'Ghost ON (click to pause)' : 'Ghost OFF (click to enable)'}
              >
                <Ghost size={14} />
              </button>

              <button
                type="button"
                className={`nista-icon-pill ${theme === 'cream-white' || theme === 'coral-light' ? 'active' : ''}`}
                onClick={cycleTheme}
                title={`Theme: ${THEME_LABEL[theme]} (click to cycle)`}
              >
                {theme === 'cream-white' || theme === 'coral-light' ? <Sun size={14} /> : <Moon size={14} />}
              </button>

              <button
                ref={hamburgerBtnRef}
                type="button"
                className={`nista-icon-pill ${menuOpen ? 'active' : ''}`}
                onClick={() => {
                  setSwitcherOpen(false);
                  setMenuOpen((o) => !o);
                }}
                title="Quick Menu"
                aria-label="Open Nista quick menu"
              >
                <Menu size={14} />
              </button>

              <button
                type="button"
                className="nista-icon-pill"
                style={{ width: 22 }}
                onClick={() => {
                  setSwitcherOpen(false);
                  setMenuOpen(false);
                  document.body.style.removeProperty('padding-left');
                  onUpdate({ ux: { sidebarCollapsed: true } });
                }}
                title="Collapse sidebar"
                aria-label="Collapse sidebar"
              >
                <ChevronLeft size={13} />
              </button>
            </>
          )}
        </div>

        <div className="nista-scroll">
          <button
            type="button"
            className="nista-nav-item nista-add-story-rail-btn"
            onClick={onOpenStoryStudio}
            title="Add Story (Story Studio)"
          >
            <span className="nista-rail-icon">
              <PlusSquare size={collapsed ? 21 : 17} />
            </span>
            <span className={collapsed ? 'nista-label-text' : undefined}>Add Story</span>
          </button>

          <button
            type="button"
            className={`nista-nav-item ${profileUsername && path === `/${profileUsername}/` ? 'active' : ''}`}
            onClick={() => {
              if (profileUsername) {
                onNavigate(`/${profileUsername}/`);
                return;
              }
              const nativeProfileLink = findIgProfileNavLink();
              if (nativeProfileLink) {
                nativeProfileLink.click();
                return;
              }
              onNavigate(activeProfile?.meta.username ? `/${activeProfile.meta.username}/` : '/');
            }}
            title={profileUsername ? `@${profileUsername}` : 'Profile'}
          >
            <span className="nista-rail-icon">
              {displayAvatar ? (
                <img
                  src={displayAvatar}
                  alt={displayUser}
                  className="nista-avatar"
                  style={{ width: collapsed ? 23 : 18, height: collapsed ? 23 : 18, fontSize: 10 }}
                />
              ) : (
                <User size={collapsed ? 21 : 16} />
              )}
            </span>
            <span className={collapsed ? 'nista-label-text' : undefined}>Profile</span>
          </button>

          <button
            type="button"
            className={`nista-nav-item ${path === '/' ? 'active' : ''}`}
            onClick={() => onNavigate('/')}
            title="Home"
          >
            <span className="nista-rail-icon">
              <Home size={collapsed ? 21 : 16} />
            </span>
            <span className={collapsed ? 'nista-label-text' : undefined}>Home</span>
          </button>

          <button
            type="button"
            className={`nista-nav-item ${path.startsWith('/reels') ? 'active' : ''}`}
            onClick={() => onNavigate('/reels/')}
            title="Reels"
          >
            <span className="nista-rail-icon">
              <Film size={collapsed ? 21 : 16} />
            </span>
            <span className={collapsed ? 'nista-label-text' : undefined}>Reels</span>
            {settings.loopGuard.enabled && (
              <span
                className={`nista-badge ${reelCount >= settings.loopGuard.reelThreshold ? 'danger' : ''} ${collapsed ? 'nista-label-text' : ''}`}
              >
                {reelCount}/{settings.loopGuard.reelThreshold}
              </span>
            )}
          </button>

          <button
            type="button"
            className={`nista-nav-item ${path.startsWith('/direct') ? 'active' : ''}`}
            onClick={() => onNavigate('/direct/inbox/')}
            title="Messages"
          >
            <span className="nista-rail-icon">
              <MessageCircle size={collapsed ? 21 : 16} />
            </span>
            <span className={collapsed ? 'nista-label-text' : undefined}>Messages</span>
          </button>

          <button
            type="button"
            className={`nista-nav-item ${path.startsWith('/explore') ? 'active' : ''}`}
            onClick={() => onNavigate('/explore/')}
            title="Explore"
          >
            <span className="nista-rail-icon">
              <Compass size={collapsed ? 21 : 16} />
            </span>
            <span className={collapsed ? 'nista-label-text' : undefined}>Explore</span>
          </button>

          <button
            type="button"
            className="nista-nav-item"
            onClick={() => triggerIgSidebarControl('Search', '/explore/')}
            title="Search"
          >
            <span className="nista-rail-icon">
              <Search size={collapsed ? 21 : 16} />
            </span>
            <span className={collapsed ? 'nista-label-text' : undefined}>Search</span>
          </button>

          <button
            type="button"
            className="nista-nav-item"
            onClick={() => triggerIgSidebarControl('Notifications')}
            title="Notifications"
          >
            <span className="nista-rail-icon">
              <Heart size={collapsed ? 21 : 16} />
            </span>
            <span className={collapsed ? 'nista-label-text' : undefined}>Notifications</span>
          </button>

          <div className={`nista-section-label ${collapsed ? 'nista-rail-section-label' : ''}`}>Tools</div>

          <button
            type="button"
            className="nista-nav-item"
            onClick={() => onOpenVault('pinned')}
            title="Pinned posts"
          >
            <span className="nista-rail-icon">
              <Bookmark size={collapsed ? 20 : 16} />
            </span>
            <span className={collapsed ? 'nista-label-text' : undefined}>Pinned posts</span>
            {pinnedCount > 0 && (
              <span className={`nista-badge ${collapsed ? 'nista-label-text' : ''}`}>{pinnedCount}</span>
            )}
          </button>

          <button
            type="button"
            className="nista-nav-item"
            onClick={() => onOpenVault('downloads')}
            title="Downloads"
          >
            <span className="nista-rail-icon">
              <Download size={collapsed ? 20 : 16} />
            </span>
            <span className={collapsed ? 'nista-label-text' : undefined}>Downloads</span>
            {downloadCount > 0 && (
              <span className={`nista-badge ${collapsed ? 'nista-label-text' : ''}`}>{downloadCount}</span>
            )}
          </button>

          <button
            type="button"
            className="nista-nav-item"
            onClick={() => onOpenVault('viewers')}
            title="Story Viewers Timeline"
          >
            <span className="nista-rail-icon">
              <Eye size={collapsed ? 20 : 16} />
            </span>
            <span className={collapsed ? 'nista-label-text' : undefined}>Story Viewers</span>
          </button>

          <button
            type="button"
            className="nista-nav-item"
            onClick={() => onOpenVault('deleted')}
            title="Deleted DMs Vault"
          >
            <span className="nista-rail-icon">
              <Archive size={collapsed ? 20 : 16} />
            </span>
            <span className={collapsed ? 'nista-label-text' : undefined}>DM Vault</span>
            {deletedCount > 0 && (
              <span className={`nista-badge danger ${collapsed ? 'nista-label-text' : ''}`}>{deletedCount}</span>
            )}
          </button>

          <button
            type="button"
            className="nista-nav-item"
            onClick={() => onOpenVault('stories')}
            title="Ghost History"
          >
            <span className="nista-rail-icon">
              <History size={collapsed ? 20 : 16} />
            </span>
            <span className={collapsed ? 'nista-label-text' : undefined}>Ghost History</span>
          </button>

          <button
            type="button"
            className="nista-nav-item"
            onClick={() => onOpenVault('replies')}
            title="Replies & Notes"
          >
            <span className="nista-rail-icon">
              <MessageSquarePlus size={collapsed ? 20 : 16} />
            </span>
            <span className={collapsed ? 'nista-label-text' : undefined}>Replies & Notes</span>
          </button>
        </div>

        {/* Bottom-pinned quick controls: always accessible without scrolling */}
        <div className="nista-rail-footer">
          <button
            type="button"
            className={`nista-nav-item ${settings.focus.panicBlur ? 'active' : ''}`}
            onClick={() => onUpdate({ focus: { panicBlur: !settings.focus.panicBlur } })}
            title={
              settings.focus.panicBlur
                ? 'Blur Mode ON (Alt+Shift+B) — click to turn off'
                : 'Blur Mode OFF (Alt+Shift+B) — click to blur everything'
            }
          >
            <span className="nista-rail-icon">
              {settings.focus.panicBlur ? <EyeOff size={collapsed ? 20 : 16} /> : <Eye size={collapsed ? 20 : 16} />}
            </span>
            <span className={collapsed ? 'nista-label-text' : undefined}>
              {settings.focus.panicBlur ? 'Blur ON' : 'Blur Mode'}
            </span>
          </button>
          {collapsed && (
            <>
              <button
                type="button"
                className={`nista-nav-item ${settings.ghost.enabled ? 'active' : ''}`}
                onClick={() => onUpdate({ ghost: { enabled: !settings.ghost.enabled } })}
                title={settings.ghost.enabled ? 'Ghost ON (click to pause)' : 'Ghost OFF (click to enable)'}
              >
                <span className="nista-rail-icon">
                  <Ghost size={20} />
                </span>
                <span className="nista-label-text">
                  {settings.ghost.enabled ? 'Ghost ON' : 'Ghost OFF'}
                </span>
              </button>
              <button
                type="button"
                className="nista-nav-item"
                onClick={cycleTheme}
                title={`Theme: ${THEME_LABEL[theme]} (click to cycle)`}
              >
                <span className="nista-rail-icon">
                  {theme === 'cream-white' || theme === 'coral-light' ? <Sun size={20} /> : <Moon size={20} />}
                </span>
                <span className="nista-label-text">{THEME_LABEL[theme]}</span>
              </button>
            </>
          )}
          <button
            type="button"
            className="nista-nav-item"
            onClick={onOpenSettings}
            title="Settings"
          >
            <span className="nista-rail-icon">
              <Settings size={collapsed ? 20 : 16} />
            </span>
            <span className={collapsed ? 'nista-label-text' : undefined}>Settings</span>
            <span className={`nista-badge ${collapsed ? 'nista-label-text' : ''}`}>{featureCounts.active}</span>
          </button>
        </div>

        {!collapsed && (
          <div
            className="nista-footer-note"
            style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}
          >
            <span>Nista · {THEME_LABEL[theme]}</span>
            <button
              type="button"
              style={{
                background: 'none',
                border: 'none',
                color: 'var(--n-muted)',
                fontSize: 10,
                cursor: 'pointer',
              }}
              onClick={() => {
                document.body.style.removeProperty('padding-left');
                onUpdate({ ux: { sidebarEnabled: false } });
              }}
            >
              Hide
            </button>
          </div>
        )}
      </aside>

      {/* Account Switcher Dropdown */}
      {switcherOpen && (
        <div
          ref={switcherRef}
          className="nista-popover nista-hamburger-menu"
          style={{ top: 56, left: 10, width: 268 }}
        >
          <div
            style={{
              fontSize: 11,
              fontWeight: 600,
              color: 'var(--n-muted)',
              padding: '4px 9px 6px',
            }}
          >
            Switch account
          </div>

          <div className="nista-menu-group">
            {profiles.length === 0 ? (
              <div className="nista-muted" style={{ padding: '8px 9px' }}>
                {activeHint.username
                  ? `Capturing @${activeHint.username}...`
                  : 'Log into Instagram to capture your account automatically.'}
              </div>
            ) : (
              profiles.map((p) => {
                const isEditing = editingId === p.meta.id;
                return (
                  <div
                    key={p.meta.id}
                    className={`nista-account-row ${p.isActive ? 'active' : ''}`}
                    style={{ justifyContent: 'space-between' }}
                  >
                    <button
                      type="button"
                      style={{
                        display: 'flex',
                        alignItems: 'center',
                        gap: 9,
                        background: 'none',
                        border: 'none',
                        padding: 0,
                        flex: 1,
                        minWidth: 0,
                        textAlign: 'left',
                        cursor: p.isActive || manageAccounts ? 'default' : 'pointer',
                      }}
                      onClick={() => {
                        if (manageAccounts || p.isActive) return;
                        setSwitcherOpen(false);
                        onSwitchProfile(p.meta.id);
                      }}
                    >
                      {p.meta.avatarUrl ? (
                        <img
                          src={p.meta.avatarUrl}
                          alt={p.meta.username}
                          className="nista-avatar"
                        />
                      ) : (
                        <span className="nista-avatar">
                          {p.meta.username.slice(0, 1).toUpperCase()}
                        </span>
                      )}
                      <div style={{ minWidth: 0, flex: 1 }}>
                        {isEditing ? (
                          <input
                            className="nista-input"
                            style={{ padding: '3px 6px', fontSize: 11.5 }}
                            value={editingLabel}
                            autoFocus
                            onChange={(e) => setEditingLabel(e.target.value)}
                            onKeyDown={(e) => {
                              if (e.key === 'Enter') {
                                onUpdateProfileLabel(p.meta.id, editingLabel.trim() || p.meta.username);
                                setEditingId(null);
                              } else if (e.key === 'Escape') {
                                setEditingId(null);
                              }
                            }}
                          />
                        ) : (
                          <>
                            <div
                              style={{
                                fontWeight: p.isActive ? 600 : 500,
                                fontSize: 12.5,
                                overflow: 'hidden',
                                textOverflow: 'ellipsis',
                                whiteSpace: 'nowrap',
                              }}
                            >
                              {p.meta.username}
                            </div>
                            {p.meta.label &&
                              p.meta.label !== p.meta.username &&
                              p.meta.label !== `@${p.meta.username}` && (
                                <div className="nista-muted">{p.meta.label}</div>
                              )}
                          </>
                        )}
                      </div>
                    </button>

                    {manageAccounts ? (
                      <div style={{ display: 'flex', alignItems: 'center', gap: 4 }}>
                        <button
                          type="button"
                          className="nista-icon-pill"
                          style={{ width: 24, height: 24 }}
                          title={isEditing ? 'Save label' : 'Rename label'}
                          onClick={() => {
                            if (isEditing) {
                              onUpdateProfileLabel(
                                p.meta.id,
                                editingLabel.trim() || p.meta.username,
                              );
                              setEditingId(null);
                            } else {
                              setEditingId(p.meta.id);
                              setEditingLabel(p.meta.label || p.meta.username);
                            }
                          }}
                        >
                          {isEditing ? <Check size={12} /> : <Pencil size={11} />}
                        </button>
                        <button
                          type="button"
                          className="nista-icon-pill"
                          style={{ width: 24, height: 24, color: 'var(--n-danger)' }}
                          title="Remove saved account"
                          onClick={() => onDeleteProfile(p.meta.id)}
                        >
                          <Trash2 size={12} />
                        </button>
                      </div>
                    ) : (
                      p.isActive && <Check size={15} style={{ flexShrink: 0 }} />
                    )}
                  </div>
                );
              })
            )}
          </div>

          <div className="nista-menu-divider" />

          <div className="nista-menu-group">
            <button
              type="button"
              className="nista-menu-link"
              onClick={() => {
                setSwitcherOpen(false);
                setManageAccounts(false);
                onAddAccount();
              }}
            >
              <span className="nista-menu-item-left">
                <UserPlus size={15} />
                <span>Add account</span>
              </span>
            </button>

            <button
              type="button"
              className="nista-menu-link"
              onClick={() => {
                setEditingId(null);
                setManageAccounts((m) => !m);
              }}
            >
              <span className="nista-menu-item-left">
                <UserCog size={15} />
                <span>{manageAccounts ? 'Done managing' : 'Manage accounts'}</span>
              </span>
            </button>

            <button
              type="button"
              className="nista-menu-link"
              onClick={() => {
                setSwitcherOpen(false);
                setManageAccounts(false);
                onLogout();
              }}
            >
              <span className="nista-menu-item-left">
                <LogOut size={15} />
                <span>Log out</span>
              </span>
            </button>
          </div>
        </div>
      )}

      {/* Top-Bar Hamburger Quick-Toggle Popover */}
      {menuOpen && (
        <HamburgerMenu
          anchorRef={hamburgerBtnRef}
          settings={settings}
          pinnedCount={pinnedCount}
          downloadCount={downloadCount}
          deletedCount={deletedCount}
          onUpdate={onUpdate}
          onOpenVault={onOpenVault}
          onOpenDiagnostics={onOpenDiagnostics}
          onOpenSettings={onOpenSettings}
          onClose={() => setMenuOpen(false)}
        />
      )}
    </>
  );
};
