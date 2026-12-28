import React, { useRef, useState } from 'react';
import {
  Archive,
  Bell,
  ChevronDown,
  ChevronLeft,
  Compass,
  Eye,
  EyeOff,
  Film,
  Ghost,
  Heart,
  History,
  Home,
  MessageCircle,
  MessageSquarePlus,
  Moon,
  Plus,
  PlusSquare,
  Search,
  Settings,
  Sun,
  Trash2,
  User,
} from 'lucide-react';
import { countActiveFeatures, PROFILE_COLORS } from '../shared/constants';
import type { NistaSettings, NistaTheme, ProfileSummary } from '../shared/types';
import type { SettingsPatch } from '../storage/settings';
import type { VaultTab } from './VaultDrawer';

interface Props {
  settings: NistaSettings;
  profiles: ProfileSummary[];
  activeHint: { username?: string; avatarUrl?: string; fullName?: string };
  deletedCount: number;
  reelCount: number;
  onUpdate: (patch: SettingsPatch) => void;
  onOpenVault: (tab: VaultTab) => void;
  onOpenStoryStudio: () => void;
  onOpenSettings: () => void;
  onSaveCurrentProfile: (label: string, color: string) => void;
  onSwitchProfile: (id: string) => void;
  onDeleteProfile: (id: string) => void;
  onNavigate: (path: string) => void;
}

const THEME_CYCLE: NistaTheme[] = ['royal-dark', 'royal-black', 'cream-white'];
const THEME_LABEL: Record<NistaTheme, string> = {
  'royal-dark': 'Royal Dark',
  'royal-black': 'Royal Black',
  'cream-white': 'Cream White',
};

export const Sidebar: React.FC<Props> = ({
  settings,
  profiles,
  activeHint,
  deletedCount,
  reelCount,
  onUpdate,
  onOpenVault,
  onOpenStoryStudio,
  onOpenSettings,
  onSaveCurrentProfile,
  onSwitchProfile,
  onDeleteProfile,
  onNavigate,
}) => {
  const [switcherOpen, setSwitcherOpen] = useState(false);
  const [newLabel, setNewLabel] = useState('');
  const [newColor, setNewColor] = useState<string>(PROFILE_COLORS[0] ?? '#f4f4f5');
  const [resizing, setResizing] = useState(false);
  const widthRef = useRef(settings.ux.sidebarWidth || 228);

  const collapsed = settings.ux.sidebarCollapsed;
  const sidebarWidth = collapsed ? 60 : Math.min(340, Math.max(188, settings.ux.sidebarWidth || 228));
  const theme: NistaTheme = settings.focus.theme || (settings.focus.oledDark ? 'royal-black' : 'royal-dark');
  const activeProfile = profiles.find((p) => p.isActive);
  const displayUser = activeProfile?.meta.username || activeHint.username || 'Account';
  const displayAvatar = activeProfile?.meta.avatarUrl || activeHint.avatarUrl;
  const path = location.pathname;
  const featureCounts = countActiveFeatures(settings);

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
      const next = Math.min(340, Math.max(188, startWidth + (ev.clientX - startX)));
      widthRef.current = next;
      const el = document.querySelector('#nista-shadow-root-host')?.shadowRoot?.querySelector('.nista-sidebar') as HTMLElement | null;
      if (el) el.style.width = `${next}px`;
      document.body.style.paddingLeft = `${next}px`;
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
        className={`nista-sidebar ${resizing ? 'resizing' : ''}`}
        style={{ width: sidebarWidth }}
      >
        {!collapsed && <div className="nista-resize-edge" onMouseDown={startResize} title="Drag to resize sidebar" />}

        {/* Top Bar: Logo only when collapsed; Account + Ghost + Theme + Collapse when expanded */}
        <div className="nista-topbar">
          {collapsed ? (
            <button
              type="button"
              className="nista-logo-btn"
              onClick={() => onUpdate({ ux: { sidebarCollapsed: false } })}
              title="Expand Nista"
            >
              <Ghost size={17} />
            </button>
          ) : (
            <>
              <button
                type="button"
                className="nista-account-btn"
                onClick={() => setSwitcherOpen((o) => !o)}
                title="Switch Instagram account"
              >
                {displayAvatar ? (
                  <img src={displayAvatar} alt={displayUser} className="nista-avatar" />
                ) : (
                  <span className="nista-avatar">
                    {displayUser.slice(0, 1).toUpperCase()}
                  </span>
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
                className={`nista-icon-pill ${theme === 'cream-white' ? 'active' : ''}`}
                onClick={cycleTheme}
                title={`Theme: ${THEME_LABEL[theme]} (click to cycle)`}
              >
                {theme === 'cream-white' ? <Sun size={14} /> : <Moon size={14} />}
              </button>

              <button
                type="button"
                className="nista-icon-pill"
                onClick={() => onUpdate({ ux: { sidebarCollapsed: true } })}
                title="Collapse sidebar"
              >
                <ChevronLeft size={14} />
              </button>
            </>
          )}
        </div>

        <div className="nista-scroll">
          {!collapsed && <div className="nista-section-label">Instagram</div>}
          <button type="button" className={`nista-nav-item ${path === '/' ? 'active' : ''}`} onClick={() => onNavigate('/')} title="Home">
            <Home size={16} /> {!collapsed && <span>Home</span>}
          </button>
          <button type="button" className={`nista-nav-item ${path.startsWith('/reels') ? 'active' : ''}`} onClick={() => onNavigate('/reels/')} title="Reels">
            <Film size={16} />
            {!collapsed && (
              <>
                <span>Reels</span>
                {settings.loopGuard.enabled && (
                  <span className={`nista-badge ${reelCount >= settings.loopGuard.reelThreshold ? 'danger' : ''}`}>
                    {reelCount}/{settings.loopGuard.reelThreshold}
                  </span>
                )}
              </>
            )}
          </button>
          <button type="button" className={`nista-nav-item ${path.startsWith('/direct') ? 'active' : ''}`} onClick={() => onNavigate('/direct/inbox/')} title="Messages">
            <MessageCircle size={16} /> {!collapsed && <span>Messages</span>}
          </button>
          <button type="button" className={`nista-nav-item ${path.startsWith('/explore') ? 'active' : ''}`} onClick={() => onNavigate('/explore/')} title="Explore">
            <Compass size={16} /> {!collapsed && <span>Explore</span>}
          </button>
          <button
            type="button"
            className="nista-nav-item"
            onClick={() => {
              const btn = document.querySelector('svg[aria-label="Search"]')?.closest('a, div[role="button"]') as HTMLElement | null;
              if (btn) btn.click();
              else onNavigate('/explore/');
            }}
            title="Search"
          >
            <Search size={16} /> {!collapsed && <span>Search</span>}
          </button>
          <button
            type="button"
            className="nista-nav-item"
            onClick={() => {
              const btn = document.querySelector('svg[aria-label="Notifications"]')?.closest('a, div[role="button"]') as HTMLElement | null;
              if (btn) btn.click();
            }}
            title="Notifications"
          >
            <Heart size={16} /> {!collapsed && <span>Notifications</span>}
          </button>
          {activeHint.username && (
            <button type="button" className={`nista-nav-item ${path === `/${activeHint.username}/` ? 'active' : ''}`} onClick={() => onNavigate(`/${activeHint.username}/`)} title="Profile">
              <User size={16} /> {!collapsed && <span>Profile</span>}
            </button>
          )}

          {!collapsed && <div className="nista-section-label">Tools</div>}
          <button type="button" className="nista-nav-item" onClick={onOpenStoryStudio} title="Publish Story from Browser">
            <PlusSquare size={16} /> {!collapsed && <span>Publish Story</span>}
          </button>
          <button type="button" className="nista-nav-item" onClick={() => onOpenVault('viewers')} title="Story Viewers Timeline">
            <Eye size={16} /> {!collapsed && <span>Story Viewers</span>}
          </button>
          <button type="button" className="nista-nav-item" onClick={() => onOpenVault('deleted')} title="Deleted DMs Vault">
            <Archive size={16} />
            {!collapsed && (
              <>
                <span>DM Vault</span>
                {deletedCount > 0 && <span className="nista-badge danger">{deletedCount}</span>}
              </>
            )}
          </button>
          <button type="button" className="nista-nav-item" onClick={() => onOpenVault('stories')} title="Ghost History">
            <History size={16} /> {!collapsed && <span>Ghost History</span>}
          </button>
          <button type="button" className="nista-nav-item" onClick={() => onOpenVault('replies')} title="Replies & Notes">
            <MessageSquarePlus size={16} /> {!collapsed && <span>Replies & Notes</span>}
          </button>
          <button
            type="button"
            className={`nista-nav-item ${settings.focus.panicBlur ? 'active' : ''}`}
            onClick={() => onUpdate({ focus: { panicBlur: !settings.focus.panicBlur } })}
            title="Panic Blur (Alt+Shift+B)"
          >
            <EyeOff size={16} />
            {!collapsed && (
              <>
                <span>Panic Blur</span>
                {settings.focus.panicBlur && <span className="nista-badge solid">ON</span>}
              </>
            )}
          </button>
          <button
            type="button"
            className="nista-nav-item"
            onClick={() => onUpdate({ loopGuard: { enabled: !settings.loopGuard.enabled } })}
            title="Loop Guard"
          >
            <Bell size={16} />
            {!collapsed && (
              <>
                <span>Loop Guard</span>
                <span className="nista-badge">{settings.loopGuard.enabled ? settings.loopGuard.reelThreshold : 'OFF'}</span>
              </>
            )}
          </button>
          <button type="button" className="nista-nav-item" onClick={onOpenSettings} title="Settings">
            <Settings size={16} />
            {!collapsed && (
              <>
                <span>Settings</span>
                <span className="nista-badge">{featureCounts.active}</span>
              </>
            )}
          </button>
        </div>

        {!collapsed && (
          <div className="nista-footer-note" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
            <span>Nista · {THEME_LABEL[theme]}</span>
            <button
              type="button"
              style={{ background: 'none', border: 'none', color: 'var(--n-muted)', fontSize: 10, cursor: 'pointer' }}
              onClick={() => onUpdate({ ux: { sidebarEnabled: false } })}
            >
              Hide
            </button>
          </div>
        )}
      </aside>

      {/* Clean Minimal Account Switcher */}
      {switcherOpen && !collapsed && (
        <div className="nista-popover" style={{ top: 52, left: 10, width: 266 }}>
          <div style={{ fontWeight: 700, fontSize: 12, marginBottom: 2 }}>Accounts</div>
          <div className="nista-muted" style={{ marginBottom: 10 }}>
            Saved locally · switching reloads Instagram
          </div>

          {profiles.length === 0 ? (
            <div className="nista-card nista-muted" style={{ textAlign: 'center', padding: 12 }}>
              No saved accounts yet.
            </div>
          ) : (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 6, marginBottom: 10 }}>
              {profiles.map((p) => (
                <div
                  key={p.meta.id}
                  className="nista-card"
                  style={{
                    marginBottom: 0,
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    gap: 8,
                    borderColor: p.isActive ? 'var(--n-text)' : undefined,
                  }}
                >
                  <button
                    type="button"
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      gap: 8,
                      background: 'none',
                      border: 'none',
                      padding: 0,
                      cursor: p.isActive ? 'default' : 'pointer',
                      flex: 1,
                      minWidth: 0,
                      textAlign: 'left',
                    }}
                    onClick={() => {
                      if (!p.isActive) {
                        onSwitchProfile(p.meta.id);
                        setSwitcherOpen(false);
                      }
                    }}
                  >
                    {p.meta.avatarUrl ? (
                      <img src={p.meta.avatarUrl} alt={p.meta.username} className="nista-avatar" />
                    ) : (
                      <span className="nista-avatar">{p.meta.username.slice(0, 1).toUpperCase()}</span>
                    )}
                    <div style={{ minWidth: 0 }}>
                      <div style={{ fontWeight: 600, fontSize: 12, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                        @{p.meta.username}
                      </div>
                      <div className="nista-muted">
                        {p.meta.label} {p.isActive ? '· Active' : ''}
                      </div>
                    </div>
                  </button>
                  <button
                    type="button"
                    className="nista-icon-pill"
                    style={{ width: 26, height: 26 }}
                    onClick={() => onDeleteProfile(p.meta.id)}
                    title="Remove account"
                  >
                    <Trash2 size={12} />
                  </button>
                </div>
              ))}
            </div>
          )}

          <div style={{ borderTop: '1px solid var(--n-border)', paddingTop: 10 }}>
            <input
              className="nista-input"
              placeholder="Label (Main, Gaming, Work...)"
              value={newLabel}
              onChange={(e) => setNewLabel(e.target.value)}
              style={{ marginBottom: 8 }}
            />
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
              <div style={{ display: 'flex', gap: 5 }}>
                {PROFILE_COLORS.map((c) => (
                  <button
                    key={c}
                    type="button"
                    onClick={() => setNewColor(c)}
                    style={{
                      width: 14,
                      height: 14,
                      borderRadius: 999,
                      background: c,
                      border: newColor === c ? '2px solid var(--n-text)' : '1px solid var(--n-border-strong)',
                      cursor: 'pointer',
                      padding: 0,
                    }}
                  />
                ))}
              </div>
              <button
                type="button"
                className="nista-btn primary"
                style={{ padding: '5px 10px' }}
                onClick={() => {
                  onSaveCurrentProfile(newLabel.trim() || 'Main', newColor);
                  setNewLabel('');
                }}
              >
                <Plus size={13} /> Save Account
              </button>
            </div>
          </div>
        </div>
      )}
    </>
  );
};
