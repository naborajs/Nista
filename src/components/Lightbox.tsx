import React, { useState } from 'react';
import {
  Download,
  ExternalLink,
  Film,
  Image as ImageIcon,
  Music,
  X,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import { isNonBlobHttpUrl, type ActiveMediaContext } from '../features/media-actions';

export interface LightboxPayload {
  title: string;
  subtitle?: string;
  imageUrl?: string;
  videoUrl?: string;
  audioUrl?: string;
  isMusicPhoto?: boolean;
  ctx?: ActiveMediaContext;
}

interface Props {
  payload: LightboxPayload;
  onClose: () => void;
  onDownload: (mode: 'photo' | 'video' | 'audio' | 'all') => void;
  onOpenTab: (url: string) => void;
}

export const Lightbox: React.FC<Props> = ({ payload, onClose, onDownload, onOpenTab }) => {
  const [zoom, setZoom] = useState(1);
  const [viewMode, setViewMode] = useState<'image' | 'video'>(
    payload.videoUrl && !payload.isMusicPhoto ? 'video' : payload.imageUrl ? 'image' : 'video',
  );

  const rawExternal = viewMode === 'video' ? payload.videoUrl || payload.imageUrl : payload.imageUrl || payload.videoUrl;
  const externalUrl = isNonBlobHttpUrl(rawExternal)
    ? rawExternal
    : isNonBlobHttpUrl(payload.imageUrl)
      ? payload.imageUrl
      : isNonBlobHttpUrl(payload.videoUrl)
        ? payload.videoUrl
        : undefined;

  return (
    <div className="nista-lightbox" onClick={onClose}>
      <div className="nista-modal-header" onClick={(e) => e.stopPropagation()}>
        <div>
          <div style={{ fontWeight: 700, fontSize: 14 }}>{payload.title}</div>
          {payload.subtitle && <div className="nista-muted">{payload.subtitle}</div>}
        </div>
        <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
          {payload.imageUrl && payload.videoUrl && (
            <div style={{ display: 'flex', gap: 4 }}>
              <button
                type="button"
                className={`nista-tab ${viewMode === 'image' ? 'active' : ''}`}
                onClick={() => setViewMode('image')}
              >
                Photo
              </button>
              <button
                type="button"
                className={`nista-tab ${viewMode === 'video' ? 'active' : ''}`}
                onClick={() => setViewMode('video')}
              >
                Video
              </button>
            </div>
          )}

          {viewMode === 'image' && (
            <>
              <button
                type="button"
                className="nista-btn"
                onClick={() => setZoom((z) => Math.max(0.5, Number((z - 0.25).toFixed(2))))}
                title="Zoom out"
              >
                <ZoomOut size={14} />
              </button>
              <span className="nista-muted">{Math.round(zoom * 100)}%</span>
              <button
                type="button"
                className="nista-btn"
                onClick={() => setZoom((z) => Math.min(4, Number((z + 0.25).toFixed(2))))}
                title="Zoom in"
              >
                <ZoomIn size={14} />
              </button>
            </>
          )}

          {(payload.imageUrl || payload.videoUrl) && (
            <button type="button" className="nista-btn primary" onClick={() => onDownload('photo')}>
              <ImageIcon size={14} /> Save Photo
            </button>
          )}
          {payload.videoUrl && (
            <button type="button" className="nista-btn" onClick={() => onDownload('video')}>
              <Film size={14} /> Save Video
            </button>
          )}
          {payload.audioUrl && (
            <button type="button" className="nista-btn" onClick={() => onDownload('audio')}>
              <Music size={14} /> Audio
            </button>
          )}
          {payload.ctx && payload.ctx.allSlides.length > 1 && (
            <button type="button" className="nista-btn" onClick={() => onDownload('all')}>
              <Download size={14} /> All ({payload.ctx.allSlides.length})
            </button>
          )}
          {externalUrl && (
            <button type="button" className="nista-btn" onClick={() => onOpenTab(externalUrl)}>
              <ExternalLink size={14} /> New Tab
            </button>
          )}
          <button type="button" className="nista-btn" onClick={onClose} title="Close">
            <X size={15} />
          </button>
        </div>
      </div>

      <div className="nista-lightbox-stage" onClick={(e) => e.stopPropagation()}>
        {viewMode === 'video' && payload.videoUrl ? (
          <video src={payload.videoUrl} controls autoPlay playsInline />
        ) : payload.imageUrl ? (
          <img
            src={payload.imageUrl}
            alt={payload.title}
            style={{ transform: `scale(${zoom})`, transformOrigin: 'center center' }}
          />
        ) : (
          <div className="nista-muted">No preview URL available.</div>
        )}
      </div>

      {payload.isMusicPhoto && (
        <div style={{ padding: '10px 18px', borderTop: '1px solid rgba(255,255,255,0.08)', fontSize: 12, color: '#d4d4d8', textAlign: 'center' }}>
          Music-over-photo story detected — click <b>Save Photo</b> for a clean still image without the 30s music loop, or <b>Save Video</b> for the full clip.
        </div>
      )}
    </div>
  );
};
