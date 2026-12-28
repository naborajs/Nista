import React, { useEffect, useState } from 'react';
import { ExternalLink, EyeOff, Ghost, Moon, ShieldCheck, Sun } from 'lucide-react';
import { countActiveFeatures, DEFAULT_SETTINGS } from '../../shared/constants';
import type { NistaSettings, NistaTheme } from '../../shared/types';
import type { SettingsPatch } from '../../storage/settings';

const THEME_ORDER: NistaTheme[] = ['royal-dark', 'royal-black', 'cream-white'];
const THEME_NAMES: Record<NistaTheme, string> = {
  'royal-dark': 'Royal Dark',
  'royal-black': 'Royal Black',
  'cream-white': 'Cream White',
};

export const Popup: React.FC = () => {
  const [settings, setSettings] = useState<NistaSettings>(DEFAULT_SETTINGS);

  useEffect(() => {
    chrome.runtime.sendMessage({ type: 'NISTA_GET_SETTINGS' }, (res) => {
      if (res?.ok && res.settings) setSettings(res.settings);
    });
  }, []);

  const update = (patch: SettingsPatch) => {
    chrome.runtime.sendMessage({ type: 'NISTA_UPDATE_SETTINGS', patch }, (res) => {
      if (res?.ok && res.settings) setSettings(res.settings);
    });
  };

  const theme: NistaTheme = settings.focus.theme || (settings.focus.oledDark ? 'royal-black' : 'royal-dark');
  const isLight = theme === 'cream-white';
  const bg = theme === 'royal-black' ? '#000000' : isLight ? '#f7f4ee' : '#0e0e11';
  const fg = isLight ? '#141414' : '#f5f5f7';
  const muted = isLight ? '#6b665f' : '#8e8e96';
  const border = isLight ? '#dfd9ce' : 'rgba(255,255,255,0.09)';
  const accentBg = isLight ? '#141414' : '#ffffff';
  const accentFg = isLight ? '#f7f4ee' : '#000000';
  const counts = countActiveFeatures(settings);

  const cycleTheme = () => {
    const next = THEME_ORDER[(THEME_ORDER.indexOf(theme) + 1) % THEME_ORDER.length] ?? 'royal-dark';
    update({ focus: { theme: next } });
  };

  const Row: React.FC<{ label: string; desc: string; checked: boolean; onToggle: () => void }> = ({
    label,
    desc,
    checked,
    onToggle,
  }) => (
    <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: '8px 0', borderBottom: `1px solid ${border}` }}>
      <div>
        <div style={{ fontSize: 12, fontWeight: 600 }}>{label}</div>
        <div style={{ fontSize: 10, color: muted }}>{desc}</div>
      </div>
      <button
        type="button"
        onClick={onToggle}
        style={{
          width: 36,
          height: 20,
          borderRadius: 999,
          border: `1px solid ${checked ? accentBg : border}`,
          background: checked ? accentBg : 'transparent',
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
            background: checked ? accentFg : muted,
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
        fontFamily: '-apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif',
        background: bg,
        color: fg,
        transition: 'background 0.2s ease, color 0.2s ease',
      }}
    >
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 12 }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
          <div
            style={{
              width: 30,
              height: 30,
              borderRadius: 8,
              background: settings.ghost.enabled ? accentBg : 'transparent',
              border: `1px solid ${border}`,
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              color: settings.ghost.enabled ? accentFg : muted,
            }}
          >
            <Ghost size={16} />
          </div>
          <div>
            <div style={{ fontWeight: 700, fontSize: 14 }}>Nista</div>
            <div style={{ fontSize: 10, color: muted }}>
              {counts.active}/{counts.total} features active
            </div>
          </div>
        </div>
        <button
          type="button"
          onClick={() => update({ ghost: { enabled: !settings.ghost.enabled } })}
          style={{
            padding: '5px 11px',
            borderRadius: 8,
            border: `1px solid ${settings.ghost.enabled ? accentBg : border}`,
            background: settings.ghost.enabled ? accentBg : 'transparent',
            color: settings.ghost.enabled ? accentFg : fg,
            fontWeight: 700,
            fontSize: 11,
            cursor: 'pointer',
          }}
        >
          {settings.ghost.enabled ? 'Ghost ON' : 'Ghost OFF'}
        </button>
      </div>

      <Row label="Anonymous Stories" desc="Eye button sends manual view" checked={settings.ghost.hideStorySeen} onToggle={() => update({ ghost: { hideStorySeen: !settings.ghost.hideStorySeen } })} />
      <Row label="Auto-View on Like" desc="Liking a story registers your view" checked={settings.ghost.autoViewOnStoryLike} onToggle={() => update({ ghost: { autoViewOnStoryLike: !settings.ghost.autoViewOnStoryLike } })} />
      <Row label="Anonymous DMs" desc="Auto-mark read after reply" checked={settings.ghost.hideDmSeen} onToggle={() => update({ ghost: { hideDmSeen: !settings.ghost.hideDmSeen } })} />
      <Row label="Disable Typing" desc="Hide typing indicator" checked={settings.ghost.hideTypingStatus} onToggle={() => update({ ghost: { hideTypingStatus: !settings.ghost.hideTypingStatus } })} />
      <Row label="Reel Loop Guard" desc={`Alert after ${settings.loopGuard.reelThreshold} reels`} checked={settings.loopGuard.enabled} onToggle={() => update({ loopGuard: { enabled: !settings.loopGuard.enabled } })} />
      <Row label="Hover Video Controls" desc="Seek slider, Repost, Pin & Download" checked={settings.ux.videoControlsEnabled} onToggle={() => update({ ux: { videoControlsEnabled: !settings.ux.videoControlsEnabled } })} />
      <Row label="Show IG Sidebar" desc="Keep Instagram's native left nav visible" checked={settings.ux.showInstagramSidebar} onToggle={() => update({ ux: { showInstagramSidebar: !settings.ux.showInstagramSidebar } })} />

      <div style={{ display: 'flex', gap: 6, marginTop: 12 }}>
        <button
          type="button"
          onClick={() => update({ focus: { panicBlur: !settings.focus.panicBlur } })}
          style={{
            flex: 1,
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            gap: 4,
            padding: '7px 6px',
            borderRadius: 8,
            border: `1px solid ${border}`,
            background: settings.focus.panicBlur ? accentBg : 'transparent',
            color: settings.focus.panicBlur ? accentFg : fg,
            fontSize: 11,
            fontWeight: 600,
            cursor: 'pointer',
          }}
        >
          <EyeOff size={13} /> Blur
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
            borderRadius: 8,
            border: `1px solid ${border}`,
            background: 'transparent',
            color: fg,
            fontSize: 11,
            fontWeight: 600,
            cursor: 'pointer',
          }}
        >
          {isLight ? <Sun size={13} /> : <Moon size={13} />} {THEME_NAMES[theme]}
        </button>
        <button
          type="button"
          onClick={() => chrome.tabs.create({ url: 'https://www.instagram.com/' })}
          style={{
            flex: 1.1,
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            gap: 4,
            padding: '7px 6px',
            borderRadius: 8,
            border: `1px solid ${accentBg}`,
            background: accentBg,
            color: accentFg,
            fontSize: 11,
            fontWeight: 700,
            cursor: 'pointer',
          }}
        >
          <ExternalLink size={13} /> IG
        </button>
      </div>

      <div style={{ marginTop: 10, display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 5, fontSize: 10, color: muted }}>
        <ShieldCheck size={11} /> Local-first · Chrome & Brave
      </div>
    </div>
  );
};
