import React, { useEffect, useRef, useState } from 'react';
import {
  Archive,
  Clock,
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
        onToast('Download cancelled.');
      } else {
        onToast(err instanceof Error ? err.message : 'Profile download failed.', true);
      }
    } finally {
      abortRef.current = null;
      setBusyAction(null);
      setProgress(null);
    }
  };

  const cancel = () => {
    abortRef.current?.abort();
  };

  return (
    <div className="nista-drawer-backdrop" onClick={() => !busyAction && onClose()}>
      <div
        className="nista-modal"
        style={{ width: 'min(520px, 94vw)', height: 'auto', maxHeight: '86vh', minHeight: 0 }}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="nista-modal-header">
          <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
            {info?.hdProfilePicUrl ? (
              <img
                src={info.hdProfilePicUrl}
                alt={username}
                className="nista-avatar"
                style={{ width: 34, height: 34 }}
              />
            ) : (
              <span className="nista-avatar" style={{ width: 34, height: 34 }}>
                {username.slice(0, 1).toUpperCase()}
              </span>
            )}
            <div>
              <div style={{ fontWeight: 700, fontSize: 14 }}>@{info?.username || username}</div>
              <div className="nista-muted">
                {loadingInfo
                  ? 'Loading profile…'
                  : info?.isPrivate && !info.followedByViewer
                    ? 'Private account (not followed)'
                    : typeof info?.mediaCount === 'number'
                      ? `${info.mediaCount} posts · Downloads/Nista/${info.username}`
                      : `Profile downloads`}
              </div>
            </div>
          </div>
          <button
            type="button"
            className="nista-btn"
            onClick={onClose}
            disabled={Boolean(busyAction)}
            aria-label="Close"
          >
            <X size={15} />
          </button>
        </div>

        <div className="nista-modal-body" style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
          {loadError && (
            <div
              className="nista-card"
              style={{ borderColor: 'var(--n-danger)', color: 'var(--n-danger)', marginBottom: 0 }}
            >
              {loadError}
            </div>
          )}

          {/* Auto-save stories switch */}
          <div
            className="nista-card"
            style={{
              marginBottom: 0,
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              gap: 12,
            }}
          >
            <div>
              <div style={{ fontWeight: 600, fontSize: 13, display: 'flex', alignItems: 'center', gap: 6 }}>
                <Clock size={14} /> Save stories automatically
              </div>
              <div className="nista-muted">
                Saves new @{username} stories automatically to Nista/AutoStories/{normalized} (no duplicates).
              </div>
            </div>
            <button
              type="button"
              className={`nista-switch ${isAutoSaved ? 'on' : ''}`}
              onClick={() => onToggleAutoSaveUser(normalized, !isAutoSaved)}
              aria-label={`Auto-save stories for ${username}`}
            >
              <span className="nista-switch-thumb" />
            </button>
          </div>

          {/* Action Grid */}
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8 }}>
            <button
              type="button"
              className="nista-btn"
              disabled={!info || Boolean(busyAction)}
              onClick={() => void startAction('stories')}
              style={{ justifyContent: 'flex-start', padding: '11px 12px' }}
            >
              <Sparkles size={15} /> All Stories
            </button>
            <button
              type="button"
              className="nista-btn"
              disabled={!info || Boolean(busyAction)}
              onClick={() => void startAction('highlights')}
              style={{ justifyContent: 'flex-start', padding: '11px 12px' }}
            >
              <Layers size={15} /> All Highlights
            </button>
            <button
              type="button"
              className="nista-btn"
              disabled={!info || Boolean(busyAction)}
              onClick={() => void startAction('photos')}
              style={{ justifyContent: 'flex-start', padding: '11px 12px' }}
            >
              <ImageIcon size={15} /> All Photos
            </button>
            <button
              type="button"
              className="nista-btn"
              disabled={!info || Boolean(busyAction)}
              onClick={() => void startAction('reels')}
              style={{ justifyContent: 'flex-start', padding: '11px 12px' }}
            >
              <Film size={15} /> All Reels
            </button>
            <button
              type="button"
              className="nista-btn"
              disabled={!info || Boolean(busyAction)}
              onClick={() => void startAction('avatar')}
              style={{ justifyContent: 'flex-start', padding: '11px 12px', gridColumn: '1 / -1' }}
            >
              <User size={15} /> Profile Picture (HD)
            </button>
            <button
              type="button"
              className="nista-btn primary"
              disabled={!info || Boolean(busyAction)}
              onClick={() => void startAction('everything_zip')}
              style={{ justifyContent: 'center', padding: '11px 12px', gridColumn: '1 / -1' }}
            >
              <Archive size={15} /> Download Everything as ZIP
            </button>
          </div>

          {busyAction && progress && (
            <div className="nista-card" style={{ marginBottom: 0, display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12 }}>
              <div>
                <div style={{ fontWeight: 600, fontSize: 12, display: 'flex', alignItems: 'center', gap: 6 }}>
                  <Download size={13} /> {progress.stage}
                </div>
                <div className="nista-muted">{progress.collected} items collected</div>
              </div>
              <button type="button" className="nista-btn danger" onClick={cancel}>
                Cancel
              </button>
            </div>
          )}

          <div className="nista-muted" style={{ textAlign: 'center' }}>
            Paced gently to avoid rate limits · Feed batches cap at 180 items per click.
          </div>
        </div>
      </div>
    </div>
  );
};
