import React, { useEffect, useRef } from 'react';
import {
  Activity,
  Archive,
  Bookmark,
  CalendarClock,
  Download,
  EyeOff,
  Film,
  Ghost,
  MessageSquareOff,
  PanelLeft,
  PlaySquare,
  Settings,
} from 'lucide-react';
import type { NistaSettings } from '../shared/types';
import type { SettingsPatch } from '../storage/settings';
import type { VaultTab } from './VaultDrawer';

interface Props {
  anchorRef: React.RefObject<HTMLButtonElement | null>;
  settings: NistaSettings;
  pinnedCount: number;
  downloadCount: number;
  deletedCount: number;
  onUpdate: (patch: SettingsPatch) => void;
  onOpenVault: (tab: VaultTab) => void;
  onOpenDiagnostics: () => void;
  onOpenSettings: () => void;
  onClose: () => void;
}

const QuickSwitchRow: React.FC<{
  icon: React.ReactNode;
  label: string;
  badge?: string | number;
  checked: boolean;
  onToggle: () => void;
}> = ({ icon, label, badge, checked, onToggle }) => (
  <button type="button" className="nista-menu-toggle-row" aria-pressed={checked} onClick={onToggle}>
    <span className="nista-menu-item-left">
      {icon}
      <span>{label}</span>
      {badge !== undefined && badge !== 0 && (
        <span className="nista-badge" style={{ marginLeft: 4 }}>
          {badge}
        </span>
      )}
    </span>
    <span className={`nista-switch nista-switch-sm ${checked ? 'on' : ''}`} aria-hidden="true">
      <span className="nista-switch-thumb" />
    </span>
  </button>
);

export const HamburgerMenu: React.FC<Props> = ({
  anchorRef,
  settings,
  pinnedCount,
  downloadCount,
  deletedCount,
  onUpdate,
  onOpenVault,
  onOpenDiagnostics,
  onOpenSettings,
  onClose,
}) => {
  const menuRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        onClose();
      }
    };

    const onPointerDown = (e: PointerEvent) => {
      const path = e.composedPath();
      if (menuRef.current && path.includes(menuRef.current)) return;
      if (anchorRef.current && path.includes(anchorRef.current)) return;
      onClose();
    };

    window.addEventListener('keydown', onKeyDown, true);
    window.addEventListener('pointerdown', onPointerDown, true);
    return () => {
      window.removeEventListener('keydown', onKeyDown, true);
      window.removeEventListener('pointerdown', onPointerDown, true);
    };
  }, [anchorRef, onClose]);

  const rect = anchorRef.current?.getBoundingClientRect();
  const top = rect ? Math.max(10, Math.min(window.innerHeight - 460, rect.bottom + 8)) : 52;
  const left = rect ? Math.min(window.innerWidth - 278, Math.max(10, rect.right - 252)) : 10;

  return (
    <div
      ref={menuRef}
      className="nista-popover nista-hamburger-menu"
      style={{ top, left, width: 264 }}
      role="menu"
      aria-label="Nista quick menu"
    >
      <div className="nista-menu-group">
        <button
          type="button"
          className="nista-menu-link"
          onClick={() => {
            onClose();
            onOpenVault('pinned');
          }}
        >
          <span className="nista-menu-item-left">
            <Bookmark size={15} />
            <span>Pinned posts</span>
          </span>
          {pinnedCount > 0 && <span className="nista-badge">{pinnedCount}</span>}
        </button>

        <button
          type="button"
          className="nista-menu-link"
          onClick={() => {
            onClose();
            onOpenVault('downloads');
          }}
        >
          <span className="nista-menu-item-left">
            <Download size={15} />
            <span>Downloads</span>
          </span>
          {downloadCount > 0 && <span className="nista-badge">{downloadCount}</span>}
        </button>

        <button
          type="button"
          className="nista-menu-link"
          onClick={() => {
            onClose();
            onOpenVault('deleted');
          }}
        >
          <span className="nista-menu-item-left">
            <Archive size={15} />
            <span>DM Vault</span>
          </span>
          {deletedCount > 0 && <span className="nista-badge danger">{deletedCount}</span>}
        </button>

        <button
          type="button"
          className="nista-menu-link"
          onClick={() => {
            onClose();
            onOpenDiagnostics();
          }}
        >
          <span className="nista-menu-item-left">
            <Activity size={15} />
            <span>Diagnostics</span>
          </span>
        </button>

        <button
          type="button"
          className="nista-menu-link"
          onClick={() => {
            onClose();
            onOpenSettings();
          }}
        >
          <span className="nista-menu-item-left">
            <Settings size={15} />
            <span>Settings</span>
          </span>
        </button>
      </div>

      <div className="nista-menu-divider" />

      <div className="nista-menu-group">
        <QuickSwitchRow
          icon={<PlaySquare size={15} />}
          label="Hover video controls"
          checked={settings.ux.videoControlsEnabled}
          onToggle={() => onUpdate({ ux: { videoControlsEnabled: !settings.ux.videoControlsEnabled } })}
        />
        <QuickSwitchRow
          icon={<Ghost size={15} />}
          label="Anonymous Stories"
          checked={settings.ghost.hideStorySeen}
          onToggle={() => onUpdate({ ghost: { hideStorySeen: !settings.ghost.hideStorySeen } })}
        />
        <QuickSwitchRow
          icon={<Ghost size={15} />}
          label="Anonymous DMs"
          checked={settings.ghost.hideDmSeen}
          onToggle={() => onUpdate({ ghost: { hideDmSeen: !settings.ghost.hideDmSeen } })}
        />
        <QuickSwitchRow
          icon={<MessageSquareOff size={15} />}
          label="Disable Typing"
          checked={settings.ghost.hideTypingStatus}
          onToggle={() => onUpdate({ ghost: { hideTypingStatus: !settings.ghost.hideTypingStatus } })}
        />
        <QuickSwitchRow
          icon={<Film size={15} />}
          label="Reel Loop Guard"
          badge={settings.loopGuard.enabled ? settings.loopGuard.reelThreshold : undefined}
          checked={settings.loopGuard.enabled}
          onToggle={() => onUpdate({ loopGuard: { enabled: !settings.loopGuard.enabled } })}
        />
        <QuickSwitchRow
          icon={<EyeOff size={15} />}
          label="Blur Mode"
          checked={settings.focus.panicBlur}
          onToggle={() => onUpdate({ focus: { panicBlur: !settings.focus.panicBlur } })}
        />
        <QuickSwitchRow
          icon={<CalendarClock size={15} />}
          label="Compact Dates"
          checked={settings.ux.exactDatesEnabled}
          onToggle={() => onUpdate({ ux: { exactDatesEnabled: !settings.ux.exactDatesEnabled } })}
        />
      </div>

      <div className="nista-menu-divider" />

      <div className="nista-menu-group">
        <QuickSwitchRow
          icon={<PanelLeft size={15} />}
          label="Show Instagram sidebar"
          checked={settings.ux.showInstagramSidebar}
          onToggle={() =>
            onUpdate({ ux: { showInstagramSidebar: !settings.ux.showInstagramSidebar } })
          }
        />
      </div>
    </div>
  );
};
