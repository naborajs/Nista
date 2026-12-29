import React, { useEffect, useRef, useState } from 'react';
import { Download, ExternalLink, Film, FolderOpen, Image as ImageIcon, Layers, Music, X } from 'lucide-react';
import { isNonBlobHttpUrl, type ActiveMediaContext } from '../features/media-actions';
import type { DownloadSettings } from '../shared/types';

interface Props {
  ctx: ActiveMediaContext;
  anchorRect: DOMRect;
  downloadSettings: DownloadSettings;
  onAction: (mode: 'photo' | 'video' | 'audio' | 'all', category: string, reason?: string) => void;
  onOpenExternal: (url: string) => void;
  onClose: () => void;
}

export const DownloadMenu: React.FC<Props> = ({
  ctx,
  anchorRect,
  downloadSettings,
  onAction,
  onOpenExternal,
  onClose,
}) => {
  const categories = downloadSettings.categories.length > 0 ? downloadSettings.categories : ['Research'];
  const defaultCat = categories.includes(downloadSettings.defaultCategory)
    ? downloadSettings.defaultCategory
    : categories[0]!;
  const [category, setCategory] = useState(defaultCat);
  const [reason, setReason] = useState('');
  const popRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        onClose();
      }
    };
    const onPointerDown = (e: PointerEvent) => {
      if (popRef.current && !e.composedPath().includes(popRef.current)) {
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown, true);
    window.addEventListener('pointerdown', onPointerDown, true);
    return () => {
      window.removeEventListener('keydown', onKeyDown, true);
      window.removeEventListener('pointerdown', onPointerDown, true);
    };
  }, [onClose]);

  const top = Math.min(window.innerHeight - 360, Math.max(12, anchorRect.bottom + 8));
  const left = Math.min(window.innerWidth - 270, Math.max(12, anchorRect.right - 252));

  const preferPhoto =
    !ctx.currentVideoUrl ||
    Boolean(
      ctx.isStory &&
        ctx.hasMusicOrAudio &&
        downloadSettings.preferPhotoForMusicStories &&
        !ctx.currentVideoUrl,
    );

  const externalTarget =
    ctx.currentVideoUrl && !preferPhoto
      ? isNonBlobHttpUrl(ctx.currentVideoUrl)
        ? ctx.currentVideoUrl
        : isNonBlobHttpUrl(ctx.currentImageUrl)
          ? ctx.currentImageUrl
          : undefined
      : isNonBlobHttpUrl(ctx.currentImageUrl)
        ? ctx.currentImageUrl
        : isNonBlobHttpUrl(ctx.currentVideoUrl)
          ? ctx.currentVideoUrl
          : undefined;

  return (
    <div
      ref={popRef}
      className="nista-popover"
      style={{ top, left, width: 256, maxHeight: 'calc(100vh - 24px)', overflowY: 'auto' }}
    >
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 8 }}>
        <div>
          <div style={{ fontWeight: 700, fontSize: 12 }}>Download @{ctx.username}</div>
          <div className="nista-muted">
            {ctx.isStory ? (ctx.hasMusicOrAudio ? 'Music story' : 'Story') : ctx.allSlides.length > 1 ? `Carousel · ${ctx.allSlides.length} slides` : 'Media'}
          </div>
        </div>
        <button
          type="button"
          className="nista-icon-pill"
          style={{ width: 24, height: 24 }}
          onClick={onClose}
          aria-label="Close download menu"
        >
          <X size={13} />
        </button>
      </div>

      <div style={{ marginBottom: 8 }}>
        <div className="nista-muted" style={{ marginBottom: 4, display: 'flex', alignItems: 'center', gap: 4 }}>
          <FolderOpen size={11} /> Save folder / category
        </div>
        <select
          className="nista-input"
          value={category}
          onChange={(e) => setCategory(e.target.value)}
        >
          {categories.map((cat) => (
            <option key={cat} value={cat} style={{ background: '#111', color: '#fff' }}>
              Nista/{cat}
            </option>
          ))}
        </select>
      </div>

      <div style={{ marginBottom: 10 }}>
        <input
          className="nista-input"
          placeholder="Optional note: why saving?"
          value={reason}
          onChange={(e) => setReason(e.target.value)}
        />
      </div>

      <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
        {(ctx.currentImageUrl || ctx.currentVideoUrl) && (
          <button
            type="button"
            className={`nista-btn ${preferPhoto ? 'primary' : ''}`}
            onClick={() => {
              onAction('photo', category, reason.trim() || undefined);
              onClose();
            }}
          >
            <ImageIcon size={14} /> Download as Photo
          </button>
        )}

        {ctx.currentVideoUrl && (
          <button
            type="button"
            className={`nista-btn ${!preferPhoto ? 'primary' : ''}`}
            onClick={() => {
              onAction('video', category, reason.trim() || undefined);
              onClose();
            }}
          >
            <Film size={14} /> Download as Video (MP4)
          </button>
        )}

        {ctx.audioUrl && (
          <button
            type="button"
            className="nista-btn"
            onClick={() => {
              onAction('audio', category, reason.trim() || undefined);
              onClose();
            }}
          >
            <Music size={14} /> Download Audio Only
          </button>
        )}

        {ctx.allSlides.length > 1 && (
          <button
            type="button"
            className="nista-btn"
            onClick={() => {
              onAction('all', category, reason.trim() || undefined);
              onClose();
            }}
          >
            <Layers size={14} /> Download All ({ctx.allSlides.length})
            {downloadSettings.bundleCarouselAsZip ? ' .ZIP' : ''}
          </button>
        )}

        {externalTarget && (
          <button
            type="button"
            className="nista-btn"
            onClick={() => {
              onOpenExternal(externalTarget);
              onClose();
            }}
          >
            <ExternalLink size={14} /> Open in New Tab
          </button>
        )}

        <div className="nista-muted" style={{ textAlign: 'center', marginTop: 2 }}>
          <Download size={10} style={{ verticalAlign: 'middle' }} /> 100% local · zero limits
        </div>
      </div>
    </div>
  );
};
