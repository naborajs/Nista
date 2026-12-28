import React, { useEffect, useRef, useState } from 'react';
import { Download, Music, Send, Type, Upload, X } from 'lucide-react';
import type { BgMessage } from '../shared/types';

interface Props {
  onClose: () => void;
  onToast: (msg: string, isError?: boolean) => void;
}

export const StoryStudioModal: React.FC<Props> = ({ onClose, onToast }) => {
  const [file, setFile] = useState<File | null>(null);
  const [previewUrl, setPreviewUrl] = useState<string>('');
  const [isVideo, setIsVideo] = useState(false);
  const [audioFile, setAudioFile] = useState<File | null>(null);
  const [caption, setCaption] = useState('');
  const [overlayText, setOverlayText] = useState('');
  const [fitMode, setFitMode] = useState<'cover' | 'contain'>('contain');
  const [publishing, setPublishing] = useState(false);
  const [statusError, setStatusError] = useState<string | null>(null);

  const imgRef = useRef<HTMLImageElement | null>(null);

  useEffect(() => {
    return () => {
      if (previewUrl) URL.revokeObjectURL(previewUrl);
    };
  }, [previewUrl]);

  const onPickMedia = (f?: File) => {
    if (!f) return;
    if (previewUrl) URL.revokeObjectURL(previewUrl);
    setFile(f);
    setIsVideo(f.type.startsWith('video/'));
    setPreviewUrl(URL.createObjectURL(f));
    setStatusError(null);
  };

  const renderPhotoTo9x16DataUrl = async (): Promise<string> => {
    const img = imgRef.current;
    if (!img) throw new Error('Select a photo first.');
    const W = 1080;
    const H = 1920;
    const canvas = document.createElement('canvas');
    canvas.width = W;
    canvas.height = H;
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('Canvas unavailable.');

    // Clean dark backdrop
    ctx.fillStyle = '#0a0a0c';
    ctx.fillRect(0, 0, W, H);

    const iw = img.naturalWidth || W;
    const ih = img.naturalHeight || H;
    const scale = fitMode === 'cover' ? Math.max(W / iw, H / ih) : Math.min(W / iw, H / ih);
    const dw = iw * scale;
    const dh = ih * scale;
    ctx.drawImage(img, (W - dw) / 2, (H - dh) / 2, dw, dh);

    if (overlayText.trim()) {
      ctx.font = '600 52px -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      const lines = overlayText.trim().split('\n').slice(0, 4);
      const lineHeight = 68;
      const startY = H * 0.72 - ((lines.length - 1) * lineHeight) / 2;
      lines.forEach((line, idx) => {
        const y = startY + idx * lineHeight;
        const tw = Math.min(W - 100, ctx.measureText(line).width + 48);
        ctx.fillStyle = 'rgba(0, 0, 0, 0.62)';
        ctx.fillRect((W - tw) / 2, y - 30, tw, 60);
        ctx.fillStyle = '#ffffff';
        ctx.fillText(line, W / 2, y);
      });
    }

    return canvas.toDataURL('image/jpeg', 0.92);
  };

  const handlePublish = async () => {
    if (!file) {
      onToast('Choose a photo or video first.', true);
      return;
    }
    setStatusError(null);
    if (isVideo || audioFile) {
      setStatusError(
        'Direct browser Story API supports photo uploads cleanly. For videos or custom audio tracks, use Export 9:16 Ready and post from Instagram Mobile Web or app — Instagram restricts licensed music stickers and video story encoding to the mobile app.',
      );
      return;
    }

    setPublishing(true);
    try {
      const dataUrl = await renderPhotoTo9x16DataUrl();
      const res = (await chrome.runtime.sendMessage({
        type: 'NISTA_PUBLISH_STORY_PHOTO',
        dataUrl,
        caption: caption.trim() || undefined,
      } satisfies BgMessage)) as { ok: boolean; error?: string };

      if (res?.ok) {
        onToast('Story published to Instagram.');
        onClose();
      } else {
        setStatusError(res?.error || 'Instagram rejected browser story publish.');
      }
    } catch (err) {
      setStatusError(err instanceof Error ? err.message : 'Story render failed.');
    } finally {
      setPublishing(false);
    }
  };

  const handleExport = async () => {
    if (!file) return;
    if (isVideo) {
      const a = document.createElement('a');
      a.href = previewUrl;
      a.download = `nista_story_${Date.now()}_${file.name}`;
      a.click();
      onToast('Saved video file.');
      return;
    }
    try {
      const dataUrl = await renderPhotoTo9x16DataUrl();
      const a = document.createElement('a');
      a.href = dataUrl;
      a.download = `nista_story_9x16_${Date.now()}.jpg`;
      a.click();
      onToast('Exported 9:16 story image (1080×1920).');
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Export failed.', true);
    }
  };

  return (
    <div className="nista-drawer-backdrop" onClick={onClose}>
      <div className="nista-modal" style={{ width: 'min(820px, 95vw)', height: '82vh' }} onClick={(e) => e.stopPropagation()}>
        <div className="nista-modal-header">
          <div>
            <div style={{ fontWeight: 700, fontSize: 15 }}>Story Studio</div>
            <div className="nista-muted">Compose and publish a 9:16 Story directly from your browser</div>
          </div>
          <button type="button" className="nista-btn" onClick={onClose}>
            <X size={15} />
          </button>
        </div>

        <div className="nista-modal-body" style={{ display: 'grid', gridTemplateColumns: '280px 1fr', gap: 18 }}>
          {/* 9:16 Live Preview */}
          <div
            style={{
              aspectRatio: '9 / 16',
              width: '100%',
              background: '#050507',
              border: '1px solid var(--n-border-strong)',
              borderRadius: 10,
              overflow: 'hidden',
              position: 'relative',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
            }}
          >
            {previewUrl ? (
              isVideo ? (
                <video
                  src={previewUrl}
                  controls
                  playsInline
                  style={{ width: '100%', height: '100%', objectFit: fitMode }}
                />
              ) : (
                <img
                  ref={imgRef}
                  src={previewUrl}
                  alt="Story preview"
                  style={{ width: '100%', height: '100%', objectFit: fitMode }}
                />
              )
            ) : (
              <div className="nista-muted" style={{ textAlign: 'center', padding: 16 }}>
                9:16 Preview
                <div style={{ marginTop: 4 }}>Choose a photo or video</div>
              </div>
            )}
            {overlayText.trim() && (
              <div
                style={{
                  position: 'absolute',
                  bottom: '22%',
                  left: 14,
                  right: 14,
                  textAlign: 'center',
                  pointerEvents: 'none',
                }}
              >
                <span
                  style={{
                    display: 'inline-block',
                    background: 'rgba(0,0,0,0.65)',
                    color: '#fff',
                    padding: '5px 10px',
                    borderRadius: 6,
                    fontSize: 13,
                    fontWeight: 600,
                    whiteSpace: 'pre-wrap',
                  }}
                >
                  {overlayText}
                </span>
              </div>
            )}
          </div>

          {/* Composer Controls */}
          <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
            <div className="nista-card" style={{ marginBottom: 0 }}>
              <div style={{ fontWeight: 600, fontSize: 12, marginBottom: 8, display: 'flex', alignItems: 'center', gap: 6 }}>
                <Upload size={14} /> Media File
              </div>
              <input
                type="file"
                accept="image/*,video/*"
                onChange={(e) => onPickMedia(e.target.files?.[0])}
                style={{ fontSize: 12, width: '100%' }}
              />
              <div style={{ display: 'flex', gap: 6, marginTop: 10 }}>
                <button
                  type="button"
                  className={`nista-tab ${fitMode === 'contain' ? 'active' : ''}`}
                  onClick={() => setFitMode('contain')}
                >
                  Fit (no crop)
                </button>
                <button
                  type="button"
                  className={`nista-tab ${fitMode === 'cover' ? 'active' : ''}`}
                  onClick={() => setFitMode('cover')}
                >
                  Fill 9:16
                </button>
              </div>
            </div>

            <div className="nista-card" style={{ marginBottom: 0 }}>
              <div style={{ fontWeight: 600, fontSize: 12, marginBottom: 6, display: 'flex', alignItems: 'center', gap: 6 }}>
                <Type size={14} /> Story Text Overlay
              </div>
              <textarea
                className="nista-input"
                rows={2}
                placeholder="Optional text drawn onto your Story..."
                value={overlayText}
                onChange={(e) => setOverlayText(e.target.value)}
              />
              <input
                className="nista-input"
                style={{ marginTop: 6 }}
                placeholder="Optional caption metadata"
                value={caption}
                onChange={(e) => setCaption(e.target.value)}
              />
            </div>

            <div className="nista-card" style={{ marginBottom: 0 }}>
              <div style={{ fontWeight: 600, fontSize: 12, marginBottom: 6, display: 'flex', alignItems: 'center', gap: 6 }}>
                <Music size={14} /> Custom Audio (Optional)
              </div>
              <input
                type="file"
                accept="audio/*"
                onChange={(e) => setAudioFile(e.target.files?.[0] || null)}
                style={{ fontSize: 12, width: '100%' }}
              />
              <div className="nista-muted" style={{ marginTop: 4 }}>
                Instagram locks its licensed music sticker catalog to the mobile app. Browser Story publish currently supports photos directly.
              </div>
            </div>

            {statusError && (
              <div className="nista-card" style={{ marginBottom: 0, borderColor: 'var(--n-danger)', color: 'var(--n-danger)', fontSize: 12 }}>
                {statusError}
              </div>
            )}

            <div style={{ display: 'flex', gap: 8, marginTop: 'auto' }}>
              <button
                type="button"
                className="nista-btn"
                disabled={!file}
                onClick={() => void handleExport()}
                style={{ flex: 1 }}
              >
                <Download size={14} /> Export 9:16
              </button>
              <button
                type="button"
                className="nista-btn primary"
                disabled={!file || publishing}
                onClick={() => void handlePublish()}
                style={{ flex: 1.4 }}
              >
                <Send size={14} /> {publishing ? 'Publishing…' : 'Publish Story'}
              </button>
            </div>
          </div>
        </div>
        <div className="nista-resize-hint">Drag bottom-right corner to resize vertically</div>
      </div>
    </div>
  );
};
