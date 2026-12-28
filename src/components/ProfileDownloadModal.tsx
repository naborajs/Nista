import React, { useEffect, useRef, useState } from 'react';
import {
  Archive,
  Download,
  Film,
  Image as ImageIcon,
  Layers,
  Sparkles,
  User,
  X,
} from 'lucide-react';
import {
  resolveProfileInfo,
  runProfileDownload,
  type ProfileInfo,
  type ProgressUpdate,
} from '../features/profile-downloader';
import type { DownloadSettings } from '../shared/types';

interface Props {
  username: string;
  downloadSettings: DownloadSettings;
  onToggleAutoSaveUser: (username: string, enabled: boolean) => void;
  onClose: () => void;
  onToast: (msg: string, isError?: boolean) => void;
}

function fmtCount(n?: number): string {
  if (typeof n !== 'number') return '—';
  if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(1)}M`;
  if (n >= 1_000) return `${(n / 1_000).toFixed(1)}K`;
  return String(n);
}

export const ProfileDownloadModal: React.FC<Props> = ({
  username,
  downloadSettings,
  onToggleAutoSaveUser,
  onClose,
  onToast,
}) => {
  const [info, setInfo] = useState<ProfileInfo | null>(null);
  const [loadingInfo, setLoadingInfo] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [busyAction, setBusyAction] = useState<string | null>(null);
  const [progress, setProgress] = useState<ProgressUpdate | null>(null);
  const abortRef = useRef<AbortController | null>(null);

  const normalized = username.toLowerCase();
  const isAutoSaved = downloadSettings.autoSaveStoryUsers.includes(normalized);

  useEffect(() => {
    const controller = new AbortController();
    setLoadingInfo(true);
    setLoadError(null);
    void resolveProfileInfo(username, controller.signal)
      .then((res) => {
        setInfo(res);
        setLoadingInfo(false);
      })
      .catch((err) => {
        if ((err as Error).name === 'AbortError') return;
        setLoadError(err instanceof Error ? err.message : 'Could not load profile details.');
        setLoadingInfo(false);
      });
    return () => controller.abort();
  }, [username]);

  const startAction = async (
    action: 'avatar' | 'stories' | 'highlights' | 'photos' | 'reels' | 'everything_zip',
  ) => {
    if (!info || busyAction) return;
    const controller = new AbortController();
    abortRef.current = controller;
    setBusyAction(action);
    setProgress({ stage: 'Starting…', collected: 0 });
    try {
      const res = await runProfileDownload(
        info,
        action,
        downloadSettings,
        (p) => setProgress(p),
        controller.signal,
      );
      onToast(res.message, !res.ok);
    } catch (err) {
      if ((err as Error).name === 'AbortError') {
        onToast('Cancelled.');
      } else {
        onToast(err instanceof Error ? err.message : 'Profile download failed.', true);
      }
    } finally {
      abortRef.current = null;
      setBusyAction(null);
      setProgress(null);
    }
  };

  return (
    <div className="nista-drawer-backdrop" onClick={() => !busyAction && onClose()}>
      <div
        className="nista-modal nista-terminal-modal"
        style={{ width: 'min(520px, 94vw)', height: 'auto', maxHeight: '88vh', minHeight: 0 }}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="nista-modal-header">
          <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
            {info?.hdProfilePicUrl ? (
              <img
                src={info.hdProfilePicUrl}
                alt={username}
                style={{ width: 36, height: 36, borderRadius: 4, objectFit: 'cover', border: '1px solid var(--n-border)' }}
              />
            ) : (
              <span
                style={{
                  width: 36,
                  height: 36,
                  borderRadius: 4,
                  background: 'var(--n-bg-active)',
                  display: 'inline-flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  fontWeight: 700,
                }}
              >
                {username.slice(0, 1).toUpperCase()}
              </span>
            )}
            <div>
              <div style={{ fontWeight: 700, fontSize: 13 }}>
                @{info?.username || username}
                {info?.isVerified ? ' ✓' : ''}
              </div>
              <div className="nista-muted">
                {loadingInfo ? 'Loading profile…' : info?.category || (info?.isPrivate ? 'PRIVATE' : 'PUBLIC')}
              </div>
            </div>
          </div>
          <button type="button" className="nista-btn" onClick={onClose} disabled={Boolean(busyAction)} aria-label="Close">
            <X size={14} />
          </button>
        </div>

        <div className="nista-modal-body" style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
          {loadError && (
            <div className="nista-card" style={{ borderColor: 'var(--n-danger)', color: 'var(--n-danger)', marginBottom: 0 }}>
              {loadError}
            </div>
          )}

          {/* Account Details Grid */}
          <div className="nista-terminal-grid">
            <div className="nista-stat-box">
              <div className="nista-stat-k">Posts</div>
              <div className="nista-stat-v">{fmtCount(info?.mediaCount)}</div>
            </div>
            <div className="nista-stat-box">
              <div className="nista-stat-k">Followers</div>
              <div className="nista-stat-v">{fmtCount(info?.followerCount)}</div>
            </div>
            <div className="nista-stat-box">
              <div className="nista-stat-k">Following</div>
              <div className="nista-stat-v">{fmtCount(info?.followingCount)}</div>
            </div>
          </div>

          <div className="nista-card" style={{ marginBottom: 0, display: 'flex', flexDirection: 'column', gap: 4, fontSize: 11 }}>
            <div style={{ display: 'flex', justifyContent: 'space-between' }}>
              <span className="nista-muted">USER_ID</span>
              <span>{info?.userId || '—'}</span>
            </div>
            <div style={{ display: 'flex', justifyContent: 'space-between' }}>
              <span className="nista-muted">DATE_JOINED</span>
              <span>{info?.joinedDate || 'Not exposed by IG'}</span>
            </div>
            <div style={{ display: 'flex', justifyContent: 'space-between' }}>
              <span className="nista-muted">LAST_ACTIVE</span>
              <span>Hidden by IG (DM-only)</span>
            </div>
          </div>

          {/* Primary Per-Account Auto-Save Stories Toggle */}
          <div
            className="nista-card"
            style={{
              marginBottom: 0,
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              gap: 12,
              borderColor: isAutoSaved ? 'var(--n-text)' : 'var(--n-border)',
            }}
          >
            <div>
              <div style={{ fontWeight: 700, fontSize: 12 }}>SAVE_ALL_STORIES: {isAutoSaved ? 'ON' : 'OFF'}</div>
              <div className="nista-muted">Silent background save · zero view sent</div>
            </div>
            <button
              type="button"
              className={`nista-switch ${isAutoSaved ? 'on' : ''}`}
              onClick={() => onToggleAutoSaveUser(normalized, !isAutoSaved)}
              aria-label={`Toggle save all stories for ${username}`}
            >
              <span className="nista-switch-thumb" />
            </button>
          </div>

          {/* Download Actions */}
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 6 }}>
            <button type="button" className="nista-btn" disabled={!info || Boolean(busyAction)} onClick={() => void startAction('stories')} style={{ justifyContent: 'flex-start', padding: '10px' }}>
              <Sparkles size={14} /> STORIES
            </button>
            <button type="button" className="nista-btn" disabled={!info || Boolean(busyAction)} onClick={() => void startAction('highlights')} style={{ justifyContent: 'flex-start', padding: '10px' }}>
              <Layers size={14} /> HIGHLIGHTS
            </button>
            <button type="button" className="nista-btn" disabled={!info || Boolean(busyAction)} onClick={() => void startAction('photos')} style={{ justifyContent: 'flex-start', padding: '10px' }}>
              <ImageIcon size={14} /> PHOTOS
            </button>
            <button type="button" className="nista-btn" disabled={!info || Boolean(busyAction)} onClick={() => void startAction('reels')} style={{ justifyContent: 'flex-start', padding: '10px' }}>
              <Film size={14} /> REELS
            </button>
            <button type="button" className="nista-btn" disabled={!info || Boolean(busyAction)} onClick={() => void startAction('avatar')} style={{ justifyContent: 'flex-start', padding: '10px', gridColumn: '1 / -1' }}>
              <User size={14} /> PROFILE_PIC (HD)
            </button>
            <button type="button" className="nista-btn primary" disabled={!info || Boolean(busyAction)} onClick={() => void startAction('everything_zip')} style={{ justifyContent: 'center', padding: '10px', gridColumn: '1 / -1' }}>
              <Archive size={14} /> DOWNLOAD_ALL.ZIP
            </button>
          </div>

          {busyAction && progress && (
            <div className="nista-card" style={{ marginBottom: 0, display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 10 }}>
              <div>
                <div style={{ fontWeight: 600, fontSize: 11.5, display: 'flex', alignItems: 'center', gap: 6 }}>
                  <Download size={12} /> {progress.stage}
                </div>
                <div className="nista-muted">{progress.collected} items</div>
              </div>
              <button type="button" className="nista-btn danger" onClick={() => abortRef.current?.abort()}>
                STOP
              </button>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
