import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AtSign,
  CalendarClock,
  Check,
  Download,
  Link2,
  MapPin,
  Music,
  Pause,
  Play,
  Send,
  Settings2,
  Trash2,
  Type,
  Upload,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import { formatCompactDate, makeId } from '../shared/format';
import { safeSendBg } from '../shared/runtime';
import type { BgMessage, ScheduledStoryRecord } from '../shared/types';

interface Props {
  onClose: () => void;
  onToast: (msg: string, isError?: boolean) => void;
}

type StudioTab = 'main' | 'text' | 'mentions' | 'link' | 'location' | 'music';
type BgPreset = 'auto' | 'black' | 'white' | 'charcoal' | 'cream';
type TextStyle = 'pill' | 'box' | 'shadow' | 'plain';

interface StoryDraft {
  id: string;
  file: File;
  previewUrl: string;
  isVideo: boolean;
  fitMode: 'contain' | 'cover';
  bgPreset: BgPreset;
  autoColors: [string, string];
  muteVideo: boolean;
  closeFriendsOnly: boolean;
  caption: string;
  overlayText: string;
  textColor: string;
  textStyle: TextStyle;
  textSize: number;
  textY: number; // 0.12 to 0.88
  mentionsText: string;
  linkUrl: string;
  linkLabel: string;
  locationText: string;
  audioFileName?: string;
}

const TEXT_COLORS = ['#ffffff', '#111111', '#ff4f64', '#facc15', '#34d399', '#60a5fa'];

function pad2(n: number): string {
  return String(n).padStart(2, '0');
}

function defaultScheduleInputValue(): string {
  const d = new Date(Date.now() + 30 * 60 * 1000);
  return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}T${pad2(d.getHours())}:${pad2(d.getMinutes())}`;
}

function extractGradientFromImage(img: HTMLImageElement): [string, string] {
  try {
    const c = document.createElement('canvas');
    c.width = 16;
    c.height = 16;
    const ctx = c.getContext('2d');
    if (!ctx) return ['#18181b', '#09090b'];
    ctx.drawImage(img, 0, 0, 16, 16);
    const topData = ctx.getImageData(0, 0, 16, 3).data;
    const botData = ctx.getImageData(0, 13, 16, 3).data;
    const avg = (arr: Uint8ClampedArray): string => {
      let r = 0;
      let g = 0;
      let b = 0;
      const n = Math.max(1, arr.length / 4);
      for (let i = 0; i < arr.length; i += 4) {
        r += arr[i] ?? 0;
        g += arr[i + 1] ?? 0;
        b += arr[i + 2] ?? 0;
      }
      // Slightly darken for crisp foreground contrast
      return `rgb(${Math.round((r / n) * 0.72)}, ${Math.round((g / n) * 0.72)}, ${Math.round((b / n) * 0.72)})`;
    };
    return [avg(topData), avg(botData)];
  } catch {
    return ['#1c1c20', '#0b0b0e'];
  }
}

function formatClock(seconds: number): string {
  if (!Number.isFinite(seconds) || seconds < 0) return '0:00';
  const m = Math.floor(seconds / 60);
  const s = Math.floor(seconds % 60);
  return `${m}:${pad2(s)}`;
}

function drawRoundedRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number,
): void {
  ctx.beginPath();
  ctx.roundRect(x, y, w, h, Math.min(r, w / 2, h / 2));
}

function getBgCss(draft: StoryDraft | null): string {
  if (!draft) return '#09090b';
  switch (draft.bgPreset) {
    case 'black':
      return '#000000';
    case 'white':
      return '#ffffff';
    case 'charcoal':
      return 'linear-gradient(180deg, #1e1f24 0%, #0a0a0d 100%)';
    case 'cream':
      return '#f7f4ee';
    default:
      return `linear-gradient(180deg, ${draft.autoColors[0]} 0%, ${draft.autoColors[1]} 100%)`;
  }
}

function parseMentions(raw: string): string[] {
  return raw
    .split(/[\s,]+/)
    .map((s) => s.trim().replace(/^@+/, ''))
    .filter(Boolean)
    .slice(0, 6);
}

function displayLinkLabel(url: string, label: string): string {
  if (label.trim()) return label.trim().toUpperCase();
  try {
    return new URL(url.trim()).hostname.replace(/^www\./i, '').toUpperCase();
  } catch {
    return url.trim().replace(/^https?:\/\//i, '').slice(0, 28).toUpperCase();
  }
}

async function renderDraftTo9x16DataUrl(draft: StoryDraft): Promise<string> {
  const W = 1080;
  const H = 1920;
  const canvas = document.createElement('canvas');
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Canvas unavailable.');

  // Load image cleanly
  const img = new Image();
  img.crossOrigin = 'anonymous';
  await new Promise<void>((resolve, reject) => {
    img.onload = () => resolve();
    img.onerror = () => reject(new Error('Failed to load image for Story render.'));
    img.src = draft.previewUrl;
  });

  // 1. Background
  if (draft.bgPreset === 'black') {
    ctx.fillStyle = '#000000';
    ctx.fillRect(0, 0, W, H);
  } else if (draft.bgPreset === 'white') {
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, W, H);
  } else if (draft.bgPreset === 'cream') {
    ctx.fillStyle = '#f7f4ee';
    ctx.fillRect(0, 0, W, H);
  } else {
    const [cTop, cBot] =
      draft.bgPreset === 'charcoal' ? ['#1e1f24', '#0a0a0d'] : draft.autoColors;
    const grad = ctx.createLinearGradient(0, 0, 0, H);
    grad.addColorStop(0, cTop);
    grad.addColorStop(1, cBot);
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, W, H);
  }

  // 2. Photo fitted to 9:16
  const iw = img.naturalWidth || W;
  const ih = img.naturalHeight || H;
  const scale = draft.fitMode === 'cover' ? Math.max(W / iw, H / ih) : Math.min(W / iw, H / ih);
  const dw = iw * scale;
  const dh = ih * scale;
  ctx.drawImage(img, (W - dw) / 2, (H - dh) / 2, dw, dh);

  // 3. Location pill (top center)
  if (draft.locationText.trim()) {
    const txt = `⌖ ${draft.locationText.trim().toUpperCase()}`;
    ctx.font = '700 34px -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    const tw = Math.min(W - 120, ctx.measureText(txt).width + 58);
    const py = 150;
    ctx.fillStyle = 'rgba(255, 255, 255, 0.94)';
    drawRoundedRect(ctx, (W - tw) / 2, py - 34, tw, 68, 22);
    ctx.fill();
    ctx.fillStyle = '#141414';
    ctx.fillText(txt, W / 2, py + 1);
  }

  // 4. Text / Caption overlay
  if (draft.overlayText.trim()) {
    const fontSize = Math.round(draft.textSize * 2.95);
    ctx.font = `700 ${fontSize}px -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    const maxW = W - 120;
    const rawLines = draft.overlayText.trim().split('\n');
    const lines: string[] = [];
    for (const rawLine of rawLines) {
      const words = rawLine.split(/\s+/);
      let line = '';
      for (const word of words) {
        const test = line ? `${line} ${word}` : word;
        if (ctx.measureText(test).width > maxW && line) {
          lines.push(line);
          line = word;
        } else {
          line = test;
        }
      }
      if (line) lines.push(line);
    }
    const capped = lines.slice(0, 8);
    const lineH = fontSize * 1.32;
    const centerY = H * draft.textY;
    const startY = centerY - ((capped.length - 1) * lineH) / 2;

    if (draft.textStyle === 'box') {
      const widest = Math.max(...capped.map((l) => ctx.measureText(l).width));
      const bx = (W - Math.min(W - 80, widest + 64)) / 2;
      const bw = Math.min(W - 80, widest + 64);
      const bh = capped.length * lineH + 40;
      ctx.fillStyle = draft.textColor === '#111111' ? 'rgba(255,255,255,0.88)' : 'rgba(0,0,0,0.68)';
      drawRoundedRect(ctx, bx, centerY - bh / 2, bw, bh, 22);
      ctx.fill();
    }

    capped.forEach((line, idx) => {
      const y = startY + idx * lineH;
      if (draft.textStyle === 'pill') {
        const tw = Math.min(W - 80, ctx.measureText(line).width + 52);
        ctx.fillStyle = draft.textColor === '#111111' ? 'rgba(255,255,255,0.92)' : 'rgba(0,0,0,0.68)';
        drawRoundedRect(ctx, (W - tw) / 2, y - lineH * 0.44, tw, lineH * 0.88, 18);
        ctx.fill();
      }
      if (draft.textStyle === 'shadow') {
        ctx.shadowColor = 'rgba(0,0,0,0.75)';
        ctx.shadowBlur = 16;
        ctx.shadowOffsetY = 4;
      } else {
        ctx.shadowColor = 'transparent';
        ctx.shadowBlur = 0;
        ctx.shadowOffsetY = 0;
      }
      ctx.fillStyle = draft.textColor;
      ctx.fillText(line, W / 2, y);
    });
    ctx.shadowColor = 'transparent';
    ctx.shadowBlur = 0;
  }

  // 5. @Mentions pills (lower-left/center)
  const mentions = parseMentions(draft.mentionsText);
  if (mentions.length > 0) {
    ctx.font = '700 32px -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    const pillH = 62;
    const gap = 14;
    const widths = mentions.map((m) => ctx.measureText(`@${m}`).width + 46);
    const totalW = widths.reduce((a, b) => a + b, 0) + gap * (mentions.length - 1);
    if (totalW <= W - 80) {
      let x = (W - totalW) / 2;
      const py = H - 300;
      mentions.forEach((m, i) => {
        const pw = widths[i] ?? 120;
        ctx.fillStyle = 'rgba(255,255,255,0.94)';
        drawRoundedRect(ctx, x, py - pillH / 2, pw, pillH, 18);
        ctx.fill();
        ctx.fillStyle = '#ff4f64';
        ctx.fillText(`@${m}`, x + pw / 2, py + 1);
        x += pw + gap;
      });
    } else {
      const m = mentions[0]!;
      const pw = Math.min(W - 120, ctx.measureText(`@${m}`).width + 48);
      const py = H - 300;
      ctx.fillStyle = 'rgba(255,255,255,0.94)';
      drawRoundedRect(ctx, (W - pw) / 2, py - pillH / 2, pw, pillH, 18);
      ctx.fill();
      ctx.fillStyle = '#ff4f64';
      ctx.fillText(`@${m}`, W / 2, py + 1);
    }
  }

  // 6. Link sticker pill (bottom-right, matching screenshot style)
  if (draft.linkUrl.trim()) {
    const label = `🔗 ${displayLinkLabel(draft.linkUrl, draft.linkLabel)}`;
    ctx.font = '700 32px -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    const pw = Math.min(W - 140, ctx.measureText(label).width + 58);
    const ph = 66;
    const px = W - 56 - pw;
    const py = H - 180;
    ctx.fillStyle = 'rgba(244, 244, 245, 0.96)';
    drawRoundedRect(ctx, px, py - ph / 2, pw, ph, 20);
    ctx.fill();
    ctx.fillStyle = '#18181b';
    ctx.fillText(label, px + pw / 2, py + 1);
  }

  return canvas.toDataURL('image/jpeg', 0.92);
}

export const StoryStudioModal: React.FC<Props> = ({ onClose, onToast }) => {
  const [drafts, setDrafts] = useState<StoryDraft[]>([]);
  const [activeId, setActiveId] = useState<string | null>(null);
  const [activeTab, setActiveTab] = useState<StudioTab>('main');
  const [draggingFiles, setDraggingFiles] = useState(false);
  const [scheduleEnabled, setScheduleEnabled] = useState(false);
  const [scheduleValue, setScheduleValue] = useState<string>(defaultScheduleInputValue);
  const [showScheduled, setShowScheduled] = useState(false);
  const [scheduledList, setScheduledList] = useState<ScheduledStoryRecord[]>([]);
  const [publishing, setPublishing] = useState(false);
  const [progressLabel, setProgressLabel] = useState('');
  const [statusError, setStatusError] = useState<string | null>(null);

  // Video preview controls
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const [vidPlaying, setVidPlaying] = useState(false);
  const [vidTime, setVidTime] = useState(0);
  const [vidDuration, setVidDuration] = useState(0);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const stageRef = useRef<HTMLDivElement | null>(null);
  const draftsRef = useRef<StoryDraft[]>([]);
  draftsRef.current = drafts;

  const activeDraft = useMemo(
    () => drafts.find((d) => d.id === activeId) ?? drafts[0] ?? null,
    [drafts, activeId],
  );

  const loadScheduled = async () => {
    const res = (await safeSendBg({
      type: 'NISTA_LIST_SCHEDULED_STORIES',
    } satisfies BgMessage)) as { ok: boolean; stories?: ScheduledStoryRecord[] };
    if (res?.ok && res.stories) {
      setScheduledList(res.stories);
    }
  };

  useEffect(() => {
    void loadScheduled();
    return () => {
      for (const d of draftsRef.current) {
        URL.revokeObjectURL(d.previewUrl);
      }
    };
  }, []);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !publishing) {
        e.stopPropagation();
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown, true);
    return () => window.removeEventListener('keydown', onKeyDown, true);
  }, [publishing, onClose]);

  const addFiles = (fileList: FileList | File[]) => {
    const incoming = Array.from(fileList).filter(
      (f) => f.type.startsWith('image/') || f.type.startsWith('video/'),
    );
    if (!incoming.length) {
      onToast('Select photo or video files.', true);
      return;
    }

    const newDrafts: StoryDraft[] = incoming.map((file) => {
      const url = URL.createObjectURL(file);
      return {
        id: makeId('sd'),
        file,
        previewUrl: url,
        isVideo: file.type.startsWith('video/'),
        fitMode: 'contain',
        bgPreset: 'auto',
        autoColors: ['#1e1e24', '#09090b'],
        muteVideo: false,
        closeFriendsOnly: false,
        caption: '',
        overlayText: '',
        textColor: '#ffffff',
        textStyle: 'pill',
        textSize: 18,
        textY: 0.72,
        mentionsText: '',
        linkUrl: '',
        linkLabel: '',
        locationText: '',
      };
    });

    setDrafts((prev) => [...prev, ...newDrafts]);
    if (!activeId && newDrafts[0]) {
      setActiveId(newDrafts[0].id);
    }
    setStatusError(null);
    setShowScheduled(false);
  };

  const updateActive = (patch: Partial<StoryDraft>) => {
    if (!activeDraft) return;
    setDrafts((prev) =>
      prev.map((d) => (d.id === activeDraft.id ? { ...d, ...patch } : d)),
    );
  };

  const removeDraft = (id: string) => {
    setDrafts((prev) => {
      const target = prev.find((d) => d.id === id);
      if (target) URL.revokeObjectURL(target.previewUrl);
      const next = prev.filter((d) => d.id !== id);
      if (activeId === id) {
        setActiveId(next[0]?.id ?? null);
      }
      return next;
    });
  };

  const startDragText = (e: React.PointerEvent) => {
    if (!activeDraft || !stageRef.current) return;
    e.preventDefault();
    e.stopPropagation();
    const rect = stageRef.current.getBoundingClientRect();
    const onMove = (ev: PointerEvent) => {
      const rel = (ev.clientY - rect.top) / Math.max(1, rect.height);
      const clamped = Math.min(0.86, Math.max(0.12, rel));
      updateActive({ textY: clamped });
    };
    const onUp = () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
    };
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
  };

  const handlePublishOrSchedule = async () => {
    if (!drafts.length) {
      onToast('Add at least one photo or video first.', true);
      return;
    }
    setStatusError(null);

    const videoCount = drafts.filter((d) => d.isVideo).length;
    const photoDrafts = drafts.filter((d) => !d.isVideo);

    if (videoCount > 0 && photoDrafts.length === 0) {
      setStatusError(
        'Direct browser Story publishing supports photo uploads. Video files can be previewed and exported right here — Instagram locks raw web video Story encoding to the mobile app.',
      );
      return;
    }

    let scheduledMs = 0;
    if (scheduleEnabled) {
      const parsed = Date.parse(scheduleValue);
      if (Number.isNaN(parsed) || parsed <= Date.now() + 15_000) {
        setStatusError('Pick a future date and time.');
        return;
      }
      scheduledMs = parsed;
    }

    setPublishing(true);
    let succeeded = 0;
    let firstError: string | null = null;

    try {
      for (let i = 0; i < photoDrafts.length; i += 1) {
        const draft = photoDrafts[i]!;
        setProgressLabel(`${scheduleEnabled ? 'Scheduling' : 'Publishing'} ${i + 1}/${photoDrafts.length}…`);
        const dataUrl = await renderDraftTo9x16DataUrl(draft);

        if (scheduleEnabled) {
          const res = (await safeSendBg({
            type: 'NISTA_SCHEDULE_STORY',
            record: {
              dataUrl,
              caption: draft.caption.trim() || draft.overlayText.trim() || undefined,
              overlayText: draft.overlayText.trim() || undefined,
              linkUrl: draft.linkUrl.trim() || undefined,
              linkLabel: draft.linkLabel.trim() || undefined,
              closeFriendsOnly: draft.closeFriendsOnly,
              scheduledAt: scheduledMs + i * 10_000,
              fileName: draft.file.name,
            },
          } satisfies BgMessage)) as { ok: boolean; error?: string; stories?: ScheduledStoryRecord[] };
          if (res?.ok) {
            succeeded += 1;
            if (res.stories) setScheduledList(res.stories);
          } else {
            firstError = firstError || res?.error || 'Schedule failed.';
          }
        } else {
          const res = (await safeSendBg({
            type: 'NISTA_PUBLISH_STORY_PHOTO',
            dataUrl,
            caption: draft.caption.trim() || draft.overlayText.trim() || undefined,
            closeFriendsOnly: draft.closeFriendsOnly,
            linkUrl: draft.linkUrl.trim() || undefined,
          } satisfies BgMessage)) as { ok: boolean; error?: string };
          if (res?.ok) {
            succeeded += 1;
          } else {
            firstError = firstError || res?.error || 'Instagram rejected Story upload.';
          }
        }
      }

      if (succeeded > 0) {
        const skipNote = videoCount > 0 ? ` (${videoCount} video skipped — export instead)` : '';
        onToast(
          scheduleEnabled
            ? `Scheduled ${succeeded} stor${succeeded === 1 ? 'y' : 'ies'}.${skipNote}`
            : `Published ${succeeded} stor${succeeded === 1 ? 'y' : 'ies'}.${skipNote}`,
        );
        if (!firstError && videoCount === 0) {
          if (scheduleEnabled) {
            setShowScheduled(true);
            setDrafts((prev) => {
              prev.forEach((d) => URL.revokeObjectURL(d.previewUrl));
              return [];
            });
            setActiveId(null);
          } else {
            onClose();
          }
          return;
        }
      }
      if (firstError) setStatusError(firstError);
    } catch (err) {
      setStatusError(err instanceof Error ? err.message : 'Story render failed.');
    } finally {
      setPublishing(false);
      setProgressLabel('');
    }
  };

  const handleExportActive = async () => {
    if (!activeDraft) return;
    if (activeDraft.isVideo) {
      const a = document.createElement('a');
      a.href = activeDraft.previewUrl;
      a.download = `nista_story_${Date.now()}_${activeDraft.file.name}`;
      a.click();
      onToast('Saved video file.');
      return;
    }
    try {
      const dataUrl = await renderDraftTo9x16DataUrl(activeDraft);
      const a = document.createElement('a');
      a.href = dataUrl;
      a.download = `nista_story_9x16_${Date.now()}.jpg`;
      a.click();
      onToast('Exported 9:16 story image (1080×1920).');
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Export failed.', true);
    }
  };

  const pendingCount = scheduledList.filter((s) => s.status === 'pending').length;

  return (
    <div
      className="nista-drawer-backdrop"
      onClick={() => !publishing && onClose()}
    >
      <div
        className="nista-modal"
        style={{
          width: 'min(1080px, 96vw)',
          height: 'min(86vh, 780px)',
          borderRadius: 10,
          display: 'grid',
          gridTemplateColumns: 'minmax(196px, 240px) minmax(240px, 1fr) minmax(210px, 268px)',
          overflow: 'hidden',
          overflowX: 'auto',
        }}
        onClick={(e) => e.stopPropagation()}
      >
        {/* ─── LEFT PANEL: Publish Stories Queue + ADD FILES + Schedule/Publish ─── */}
        <div
          style={{
            background: 'var(--n-bg-elev)',
            borderRight: '1px solid var(--n-border)',
            display: 'flex',
            flexDirection: 'column',
            padding: 14,
            gap: 12,
            minHeight: 0,
          }}
        >
          <div style={{ display: 'flex', alignItems: 'flex-start', justifyContent: 'space-between', gap: 6 }}>
            <div>
              <div style={{ fontWeight: 700, fontSize: 18, letterSpacing: '-0.02em', lineHeight: 1.15 }}>
                Publish Stories
              </div>
              <div className="nista-muted" style={{ fontSize: 11, marginTop: 4 }}>
                Upload photos, add captions &amp; schedule.
              </div>
            </div>
            <button
              type="button"
              className="nista-icon-pill"
              onClick={onClose}
              disabled={publishing}
              title="Close"
              aria-label="Close Story Studio"
            >
              <X size={14} />
            </button>
          </div>

          {/* ADD FILES dropzone */}
          <button
            type="button"
            onClick={() => fileInputRef.current?.click()}
            onDragOver={(e) => {
              e.preventDefault();
              if (!draggingFiles) setDraggingFiles(true);
            }}
            onDragLeave={() => setDraggingFiles(false)}
            onDrop={(e) => {
              e.preventDefault();
              setDraggingFiles(false);
              if (e.dataTransfer.files?.length) addFiles(e.dataTransfer.files);
            }}
            style={{
              display: 'flex',
              alignItems: 'center',
              gap: 10,
              padding: '12px 10px',
              borderRadius: 8,
              border: `1.5px dashed ${draggingFiles ? 'var(--n-text)' : 'var(--n-border-strong)'}`,
              background: draggingFiles ? 'var(--n-bg-active)' : 'transparent',
              cursor: 'pointer',
              textAlign: 'left',
              transition: 'border-color 0.14s ease, background 0.14s ease',
            }}
          >
            <Upload size={20} style={{ flexShrink: 0, color: 'var(--n-muted)' }} />
            <div>
              <div style={{ fontSize: 12, fontWeight: 700, letterSpacing: '0.02em' }}>ADD FILES</div>
              <div className="nista-muted" style={{ fontSize: 10.5 }}>
                Click or drag photos &amp; videos
              </div>
            </div>
          </button>
          <input
            ref={fileInputRef}
            type="file"
            accept="image/*,video/*"
            multiple
            hidden
            onChange={(e) => {
              if (e.target.files?.length) addFiles(e.target.files);
              e.target.value = '';
            }}
          />

          {/* Queue / Scheduled Switcher */}
          <div style={{ display: 'flex', gap: 5 }}>
            <button
              type="button"
              className={`nista-tab ${!showScheduled ? 'active' : ''}`}
              style={{ flex: 1, fontSize: 11, padding: '5px 6px' }}
              onClick={() => setShowScheduled(false)}
            >
              Queue ({drafts.length})
            </button>
            <button
              type="button"
              className={`nista-tab ${showScheduled ? 'active' : ''}`}
              style={{ flex: 1, fontSize: 11, padding: '5px 6px' }}
              onClick={() => {
                setShowScheduled(true);
                void loadScheduled();
              }}
            >
              Scheduled ({pendingCount})
            </button>
          </div>

          {/* Thumbnail Grid or Scheduled List */}
          <div style={{ flex: 1, overflowY: 'auto', minHeight: 0 }}>
            {!showScheduled ? (
              drafts.length === 0 ? (
                <div className="nista-muted" style={{ fontSize: 11, textAlign: 'center', padding: '20px 6px' }}>
                  No files queued yet
                </div>
              ) : (
                <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8 }}>
                  {drafts.map((d) => {
                    const isSel = activeDraft?.id === d.id;
                    return (
                      <div
                        key={d.id}
                        onClick={() => {
                          setActiveId(d.id);
                          setVidPlaying(false);
                          setVidTime(0);
                        }}
                        style={{
                          aspectRatio: '9 / 14',
                          borderRadius: 6,
                          overflow: 'hidden',
                          position: 'relative',
                          cursor: 'pointer',
                          border: isSel ? '2px solid #38bdf8' : '1px solid var(--n-border)',
                          background: '#050507',
                        }}
                      >
                        {d.isVideo ? (
                          <video
                            src={d.previewUrl}
                            muted
                            style={{ width: '100%', height: '100%', objectFit: 'cover' }}
                          />
                        ) : (
                          <img
                            src={d.previewUrl}
                            alt={d.file.name}
                            style={{ width: '100%', height: '100%', objectFit: 'cover' }}
                          />
                        )}
                        {d.isVideo && (
                          <span
                            style={{
                              position: 'absolute',
                              top: 4,
                              right: 4,
                              width: 18,
                              height: 18,
                              borderRadius: 999,
                              background: 'rgba(0,0,0,0.65)',
                              color: '#fff',
                              display: 'inline-flex',
                              alignItems: 'center',
                              justifyContent: 'center',
                            }}
                          >
                            <Play size={10} fill="#fff" />
                          </span>
                        )}
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            removeDraft(d.id);
                          }}
                          title="Remove"
                          style={{
                            position: 'absolute',
                            top: 4,
                            left: 4,
                            width: 18,
                            height: 18,
                            borderRadius: 999,
                            border: 'none',
                            background: 'rgba(0,0,0,0.65)',
                            color: '#fff',
                            display: 'inline-flex',
                            alignItems: 'center',
                            justifyContent: 'center',
                            cursor: 'pointer',
                            padding: 0,
                          }}
                        >
                          <X size={10} />
                        </button>
                      </div>
                    );
                  })}
                </div>
              )
            ) : scheduledList.length === 0 ? (
              <div className="nista-muted" style={{ fontSize: 11, textAlign: 'center', padding: '20px 6px' }}>
                No scheduled stories
              </div>
            ) : (
              <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                {scheduledList.map((item) => (
                  <div
                    key={item.id}
                    className="nista-card"
                    style={{ padding: 7, marginBottom: 0, display: 'flex', gap: 8, alignItems: 'center' }}
                  >
                    <img
                      src={item.dataUrl}
                      alt={item.fileName || 'Scheduled story'}
                      style={{ width: 34, height: 54, objectFit: 'cover', borderRadius: 4, flexShrink: 0 }}
                    />
                    <div style={{ minWidth: 0, flex: 1 }}>
                      <div style={{ fontSize: 11, fontWeight: 700, textTransform: 'uppercase' }}>
                        {item.status}
                      </div>
                      <div className="nista-muted" style={{ fontSize: 10 }}>
                        {formatCompactDate(item.scheduledAt)}
                      </div>
                      {item.error && (
                        <div
                          title={item.error}
                          style={{
                            fontSize: 9.5,
                            color: 'var(--n-danger)',
                            marginTop: 2,
                            wordBreak: 'break-word',
                            display: '-webkit-box',
                            WebkitLineClamp: 3,
                            WebkitBoxOrient: 'vertical',
                            overflow: 'hidden',
                          }}
                        >
                          {item.error}
                        </div>
                      )}
                      <div style={{ display: 'flex', gap: 4, marginTop: 4 }}>
                        {item.status !== 'published' && (
                          <button
                            type="button"
                            className="nista-icon-pill"
                            style={{ width: 22, height: 22 }}
                            title="Publish now"
                            onClick={async () => {
                              const res = (await safeSendBg({
                                type: 'NISTA_PUBLISH_SCHEDULED_NOW',
                                id: item.id,
                              } satisfies BgMessage)) as { ok: boolean; error?: string; stories?: ScheduledStoryRecord[] };
                              if (res.stories) setScheduledList(res.stories);
                              onToast(res.ok ? 'Published scheduled story.' : res.error || 'Publish failed.', !res.ok);
                            }}
                          >
                            <Check size={11} />
                          </button>
                        )}
                        <button
                          type="button"
                          className="nista-icon-pill"
                          style={{ width: 22, height: 22, color: 'var(--n-danger)' }}
                          title="Delete"
                          onClick={async () => {
                            const res = (await safeSendBg({
                              type: 'NISTA_CANCEL_SCHEDULED_STORY',
                              id: item.id,
                            } satisfies BgMessage)) as { ok: boolean; stories?: ScheduledStoryRecord[] };
                            if (res.stories) setScheduledList(res.stories);
                          }}
                        >
                          <Trash2 size={11} />
                        </button>
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* Schedule Toggle + Primary Publish/Schedule CTA */}
          <div style={{ borderTop: '1px solid var(--n-border)', paddingTop: 10, display: 'flex', flexDirection: 'column', gap: 8 }}>
            <label style={{ display: 'flex', alignItems: 'center', gap: 7, fontSize: 11.5, cursor: 'pointer' }}>
              <input
                type="checkbox"
                checked={scheduleEnabled}
                onChange={(e) => setScheduleEnabled(e.target.checked)}
              />
              <CalendarClock size={13} />
              <span>Schedule for later</span>
            </label>
            {scheduleEnabled && (
              <input
                type="datetime-local"
                className="nista-input"
                style={{ fontSize: 11, padding: '5px 7px' }}
                value={scheduleValue}
                onChange={(e) => setScheduleValue(e.target.value)}
              />
            )}

            <button
              type="button"
              className="nista-btn primary"
              style={{ width: '100%', padding: '10px 12px', fontSize: 12.5, letterSpacing: '0.03em' }}
              disabled={publishing || drafts.length === 0}
              onClick={() => void handlePublishOrSchedule()}
            >
              {scheduleEnabled ? <CalendarClock size={14} /> : <Send size={14} />}
              {publishing
                ? progressLabel || 'Working…'
                : scheduleEnabled
                  ? `SCHEDULE${drafts.length > 1 ? ` (${drafts.length})` : ''}`
                  : `PUBLISH${drafts.length > 1 ? ` (${drafts.length})` : ''}`}
            </button>
          </div>
        </div>

        {/* ─── CENTER PANEL: Live 9:16 Preview Stage ─── */}
        <div
          style={{
            background: 'var(--n-bg)',
            display: 'flex',
            flexDirection: 'column',
            alignItems: 'center',
            justifyContent: 'center',
            padding: 18,
            minHeight: 0,
            position: 'relative',
          }}
        >
          <div
            ref={stageRef}
            onDragOver={(e) => {
              e.preventDefault();
              if (!draggingFiles) setDraggingFiles(true);
            }}
            onDragLeave={() => setDraggingFiles(false)}
            onDrop={(e) => {
              e.preventDefault();
              setDraggingFiles(false);
              if (e.dataTransfer.files?.length) addFiles(e.dataTransfer.files);
            }}
            style={{
              aspectRatio: '9 / 16',
              height: '100%',
              maxHeight: '100%',
              maxWidth: '100%',
              background: getBgCss(activeDraft),
              border: draggingFiles ? '2px dashed var(--n-text)' : '1px solid var(--n-border-strong)',
              borderRadius: 10,
              overflow: 'hidden',
              position: 'relative',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              boxShadow: '0 20px 60px rgba(0, 0, 0, 0.45)',
            }}
          >
            {activeDraft ? (
              activeDraft.isVideo ? (
                <video
                  ref={videoRef}
                  src={activeDraft.previewUrl}
                  muted={activeDraft.muteVideo}
                  playsInline
                  loop
                  onLoadedMetadata={(e) => setVidDuration(e.currentTarget.duration || 0)}
                  onTimeUpdate={(e) => setVidTime(e.currentTarget.currentTime || 0)}
                  onPlay={() => setVidPlaying(true)}
                  onPause={() => setVidPlaying(false)}
                  style={{ width: '100%', height: '100%', objectFit: activeDraft.fitMode }}
                />
              ) : (
                <img
                  src={activeDraft.previewUrl}
                  alt={activeDraft.file.name}
                  onLoad={(e) => {
                    const colors = extractGradientFromImage(e.currentTarget);
                    if (
                      colors[0] !== activeDraft.autoColors[0] ||
                      colors[1] !== activeDraft.autoColors[1]
                    ) {
                      updateActive({ autoColors: colors });
                    }
                  }}
                  style={{ width: '100%', height: '100%', objectFit: activeDraft.fitMode }}
                />
              )
            ) : (
              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                style={{
                  background: 'none',
                  border: 'none',
                  color: 'var(--n-muted)',
                  cursor: 'pointer',
                  textAlign: 'center',
                  padding: 20,
                }}
              >
                <Upload size={26} style={{ margin: '0 auto 8px', opacity: 0.65 }} />
                <div style={{ fontWeight: 600, fontSize: 13 }}>Drop photos or videos here</div>
                <div style={{ fontSize: 11, marginTop: 4 }}>9:16 Live Story Preview</div>
              </button>
            )}

            {/* Location Sticker Preview */}
            {activeDraft?.locationText.trim() && (
              <div
                style={{
                  position: 'absolute',
                  top: '7.5%',
                  left: '50%',
                  transform: 'translateX(-50%)',
                  background: 'rgba(255,255,255,0.94)',
                  color: '#141414',
                  fontWeight: 700,
                  fontSize: 11.5,
                  padding: '4px 10px',
                  borderRadius: 6,
                  whiteSpace: 'nowrap',
                  pointerEvents: 'none',
                }}
              >
                ⌖ {activeDraft.locationText.trim().toUpperCase()}
              </div>
            )}

            {/* Draggable Text Overlay Preview */}
            {activeDraft?.overlayText.trim() && (
              <div
                onPointerDown={startDragText}
                title="Drag up/down to reposition text"
                style={{
                  position: 'absolute',
                  top: `${activeDraft.textY * 100}%`,
                  left: 14,
                  right: 14,
                  transform: 'translateY(-50%)',
                  textAlign: 'center',
                  cursor: 'ns-resize',
                  userSelect: 'none',
                }}
              >
                <span
                  style={{
                    display: 'inline-block',
                    color: activeDraft.textColor,
                    fontSize: activeDraft.textSize,
                    fontWeight: 700,
                    lineHeight: 1.28,
                    whiteSpace: 'pre-wrap',
                    padding: activeDraft.textStyle === 'plain' || activeDraft.textStyle === 'shadow' ? 0 : '5px 11px',
                    borderRadius: activeDraft.textStyle === 'box' ? 8 : 6,
                    background:
                      activeDraft.textStyle === 'box' || activeDraft.textStyle === 'pill'
                        ? activeDraft.textColor === '#111111'
                          ? 'rgba(255,255,255,0.9)'
                          : 'rgba(0,0,0,0.68)'
                        : 'transparent',
                    textShadow:
                      activeDraft.textStyle === 'shadow' ? '0 2px 10px rgba(0,0,0,0.8)' : 'none',
                  }}
                >
                  {activeDraft.overlayText}
                </span>
              </div>
            )}

            {/* @Mentions Sticker Preview */}
            {activeDraft && parseMentions(activeDraft.mentionsText).length > 0 && (
              <div
                style={{
                  position: 'absolute',
                  bottom: '15%',
                  left: 10,
                  right: 10,
                  display: 'flex',
                  flexWrap: 'wrap',
                  justifyContent: 'center',
                  gap: 5,
                  pointerEvents: 'none',
                }}
              >
                {parseMentions(activeDraft.mentionsText).map((m) => (
                  <span
                    key={m}
                    style={{
                      background: 'rgba(255,255,255,0.94)',
                      color: '#ff4f64',
                      fontWeight: 700,
                      fontSize: 11,
                      padding: '3px 8px',
                      borderRadius: 6,
                    }}
                  >
                    @{m}
                  </span>
                ))}
              </div>
            )}

            {/* Link Sticker Preview (bottom-right) */}
            {activeDraft?.linkUrl.trim() && (
              <div
                style={{
                  position: 'absolute',
                  bottom: '9%',
                  right: 14,
                  background: 'rgba(244,244,245,0.96)',
                  color: '#18181b',
                  fontWeight: 700,
                  fontSize: 11,
                  padding: '4px 10px',
                  borderRadius: 6,
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: 4,
                  pointerEvents: 'none',
                }}
              >
                <Link2 size={11} />
                {displayLinkLabel(activeDraft.linkUrl, activeDraft.linkLabel)}
              </div>
            )}

            {/* Video Playback Controls Bar */}
            {activeDraft?.isVideo && (
              <div
                style={{
                  position: 'absolute',
                  left: 10,
                  right: 10,
                  bottom: 10,
                  background: 'rgba(0,0,0,0.62)',
                  backdropFilter: 'blur(6px)',
                  borderRadius: 8,
                  padding: '6px 9px',
                  display: 'flex',
                  flexDirection: 'column',
                  gap: 4,
                }}
              >
                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', color: '#fff', fontSize: 11 }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                    <button
                      type="button"
                      onClick={() => {
                        const v = videoRef.current;
                        if (!v) return;
                        if (v.paused) void v.play();
                        else v.pause();
                      }}
                      style={{ background: 'none', border: 'none', color: '#fff', cursor: 'pointer', padding: 0, display: 'inline-flex' }}
                    >
                      {vidPlaying ? <Pause size={13} /> : <Play size={13} fill="#fff" />}
                    </button>
                    <span>
                      {formatClock(vidTime)} / {formatClock(vidDuration)}
                    </span>
                  </div>
                  <button
                    type="button"
                    onClick={() => updateActive({ muteVideo: !activeDraft.muteVideo })}
                    style={{ background: 'none', border: 'none', color: '#fff', cursor: 'pointer', padding: 0, display: 'inline-flex' }}
                  >
                    {activeDraft.muteVideo ? <VolumeX size={13} /> : <Volume2 size={13} />}
                  </button>
                </div>
                <input
                  type="range"
                  min={0}
                  max={Math.max(0.1, vidDuration)}
                  step={0.05}
                  value={Math.min(vidTime, vidDuration || 0.1)}
                  onChange={(e) => {
                    const t = Number(e.target.value);
                    setVidTime(t);
                    if (videoRef.current) videoRef.current.currentTime = t;
                  }}
                  style={{ width: '100%', accentColor: '#ffffff', height: 4, cursor: 'pointer' }}
                />
              </div>
            )}
          </div>
        </div>

        {/* ─── RIGHT PANEL: Main / Location / Music / Text / @Mentions / Link ─── */}
        <div
          style={{
            background: 'var(--n-bg-elev)',
            borderLeft: '1px solid var(--n-border)',
            display: 'flex',
            flexDirection: 'column',
            padding: 14,
            gap: 12,
            minHeight: 0,
            overflowY: 'auto',
          }}
        >
          {/* Chip Tab Bar */}
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 5 }}>
            {(
              [
                { id: 'main', label: 'Main', icon: Settings2 },
                { id: 'text', label: 'Text', icon: Type },
                { id: 'mentions', label: '@Mentions', icon: AtSign },
                { id: 'link', label: 'Link', icon: Link2 },
                { id: 'location', label: 'Location', icon: MapPin },
                { id: 'music', label: 'Music', icon: Music },
              ] as const
            ).map(({ id, label, icon: Icon }) => (
              <button
                key={id}
                type="button"
                className={`nista-tab ${activeTab === id ? 'active' : ''}`}
                style={{ fontSize: 11, padding: '5px 8px', display: 'inline-flex', alignItems: 'center', gap: 4 }}
                onClick={() => setActiveTab(id)}
              >
                <Icon size={12} /> {label}
              </button>
            ))}
          </div>

          {!activeDraft ? (
            <div className="nista-muted" style={{ fontSize: 12, padding: '16px 2px' }}>
              Add a photo or video on the left to customize background, caption text, mentions, link, and schedule.
            </div>
          ) : (
            <>
              {activeTab === 'main' && (
                <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
                  <div>
                    <div style={{ fontSize: 11.5, fontWeight: 600, marginBottom: 6 }}>Background</div>
                    <select
                      className="nista-input"
                      value={activeDraft.bgPreset}
                      onChange={(e) => updateActive({ bgPreset: e.target.value as BgPreset })}
                    >
                      <option value="auto">Auto · Photo Colors</option>
                      <option value="charcoal">Dark Gradient</option>
                      <option value="black">Pure Black</option>
                      <option value="cream">Cream White</option>
                      <option value="white">Pure White</option>
                    </select>
                  </div>

                  <div>
                    <div style={{ fontSize: 11.5, fontWeight: 600, marginBottom: 6 }}>Framing</div>
                    <div style={{ display: 'flex', gap: 6 }}>
                      <button
                        type="button"
                        className={`nista-tab ${activeDraft.fitMode === 'contain' ? 'active' : ''}`}
                        style={{ flex: 1, fontSize: 11 }}
                        onClick={() => updateActive({ fitMode: 'contain' })}
                      >
                        Fit (no crop)
                      </button>
                      <button
                        type="button"
                        className={`nista-tab ${activeDraft.fitMode === 'cover' ? 'active' : ''}`}
                        style={{ flex: 1, fontSize: 11 }}
                        onClick={() => updateActive({ fitMode: 'cover' })}
                      >
                        Fill 9:16
                      </button>
                    </div>
                  </div>

                  <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                    <div style={{ fontSize: 11.5, fontWeight: 600 }}>Options</div>
                    {activeDraft.isVideo && (
                      <label style={{ display: 'flex', alignItems: 'center', gap: 7, fontSize: 12, cursor: 'pointer' }}>
                        <input
                          type="checkbox"
                          checked={activeDraft.muteVideo}
                          onChange={(e) => updateActive({ muteVideo: e.target.checked })}
                        />
                        Mute video
                      </label>
                    )}
                    <label style={{ display: 'flex', alignItems: 'center', gap: 7, fontSize: 12, cursor: 'pointer' }}>
                      <input
                        type="checkbox"
                        checked={activeDraft.closeFriendsOnly}
                        onChange={(e) => updateActive({ closeFriendsOnly: e.target.checked })}
                      />
                      Close Friends Only
                    </label>
                  </div>

                  <div>
                    <div style={{ fontSize: 11.5, fontWeight: 600, marginBottom: 5 }}>Story Caption</div>
                    <textarea
                      className="nista-input"
                      rows={3}
                      placeholder="Write a caption or story note…"
                      value={activeDraft.caption}
                      onChange={(e) => updateActive({ caption: e.target.value })}
                    />
                  </div>
                </div>
              )}

              {activeTab === 'text' && (
                <div style={{ display: 'flex', flexDirection: 'column', gap: 11 }}>
                  <div>
                    <div style={{ fontSize: 11.5, fontWeight: 600, marginBottom: 5 }}>Text on Story</div>
                    <textarea
                      className="nista-input"
                      rows={3}
                      placeholder="Add text caption drawn onto the Story…"
                      value={activeDraft.overlayText}
                      onChange={(e) => updateActive({ overlayText: e.target.value })}
                    />
                    <div className="nista-muted" style={{ fontSize: 10.5, marginTop: 4 }}>
                      Drag text up or down directly on the preview.
                    </div>
                  </div>

                  <div>
                    <div style={{ fontSize: 11.5, fontWeight: 600, marginBottom: 5 }}>Style</div>
                    <div style={{ display: 'grid', gridTemplateColumns: 'repeat(4, 1fr)', gap: 4 }}>
                      {(['pill', 'box', 'shadow', 'plain'] as TextStyle[]).map((st) => (
                        <button
                          key={st}
                          type="button"
                          className={`nista-tab ${activeDraft.textStyle === st ? 'active' : ''}`}
                          style={{ fontSize: 10.5, textTransform: 'capitalize', padding: '5px 4px' }}
                          onClick={() => updateActive({ textStyle: st })}
                        >
                          {st}
                        </button>
                      ))}
                    </div>
                  </div>

                  <div>
                    <div style={{ fontSize: 11.5, fontWeight: 600, marginBottom: 5 }}>Color</div>
                    <div style={{ display: 'flex', gap: 6 }}>
                      {TEXT_COLORS.map((hex) => (
                        <button
                          key={hex}
                          type="button"
                          onClick={() => updateActive({ textColor: hex })}
                          title={hex}
                          style={{
                            width: 24,
                            height: 24,
                            borderRadius: 999,
                            border: activeDraft.textColor === hex ? '2px solid #38bdf8' : '1px solid var(--n-border-strong)',
                            background: hex,
                            cursor: 'pointer',
                          }}
                        />
                      ))}
                    </div>
                  </div>

                  <div>
                    <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 11.5, fontWeight: 600, marginBottom: 4 }}>
                      <span>Size</span>
                      <span className="nista-muted">{activeDraft.textSize}px</span>
                    </div>
                    <input
                      type="range"
                      min={12}
                      max={30}
                      value={activeDraft.textSize}
                      onChange={(e) => updateActive({ textSize: Number(e.target.value) })}
                      style={{ width: '100%' }}
                    />
                  </div>

                  <div>
                    <div style={{ fontSize: 11.5, fontWeight: 600, marginBottom: 5 }}>Position</div>
                    <div style={{ display: 'flex', gap: 5 }}>
                      {[
                        { label: 'Top', y: 0.22 },
                        { label: 'Center', y: 0.5 },
                        { label: 'Bottom', y: 0.74 },
                      ].map((pos) => (
                        <button
                          key={pos.label}
                          type="button"
                          className={`nista-tab ${Math.abs(activeDraft.textY - pos.y) < 0.08 ? 'active' : ''}`}
                          style={{ flex: 1, fontSize: 11 }}
                          onClick={() => updateActive({ textY: pos.y })}
                        >
                          {pos.label}
                        </button>
                      ))}
                    </div>
                  </div>
                </div>
              )}

              {activeTab === 'mentions' && (
                <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                  <div style={{ fontSize: 11.5, fontWeight: 600 }}>@Mentions</div>
                  <input
                    className="nista-input"
                    placeholder="@naborajs @friend"
                    value={activeDraft.mentionsText}
                    onChange={(e) => updateActive({ mentionsText: e.target.value })}
                  />
                  <div className="nista-muted" style={{ fontSize: 11 }}>
                    Separate usernames with spaces or commas. Rendered cleanly as mention pills on your Story.
                  </div>
                </div>
              )}

              {activeTab === 'link' && (
                <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                  <div style={{ fontSize: 11.5, fontWeight: 600 }}>Link Sticker</div>
                  <input
                    className="nista-input"
                    placeholder="https://naborajs.me"
                    value={activeDraft.linkUrl}
                    onChange={(e) => updateActive({ linkUrl: e.target.value })}
                  />
                  <input
                    className="nista-input"
                    placeholder="Sticker label (optional)"
                    value={activeDraft.linkLabel}
                    onChange={(e) => updateActive({ linkLabel: e.target.value })}
                  />
                  <div className="nista-muted" style={{ fontSize: 11 }}>
                    Drawn as a clean bottom-right pill on your Story and passed as link metadata on publish.
                  </div>
                </div>
              )}

              {activeTab === 'location' && (
                <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                  <div style={{ fontSize: 11.5, fontWeight: 600 }}>Location Tag</div>
                  <input
                    className="nista-input"
                    placeholder="e.g. Mumbai, India"
                    value={activeDraft.locationText}
                    onChange={(e) => updateActive({ locationText: e.target.value })}
                  />
                  <div className="nista-muted" style={{ fontSize: 11 }}>
                    Displayed as a crisp location badge at the top of the Story.
                  </div>
                </div>
              )}

              {activeTab === 'music' && (
                <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                  <div style={{ fontSize: 11.5, fontWeight: 600 }}>Music Note</div>
                  <input
                    type="file"
                    accept="audio/*"
                    onChange={(e) => updateActive({ audioFileName: e.target.files?.[0]?.name })}
                    style={{ fontSize: 11.5 }}
                  />
                  {activeDraft.audioFileName && (
                    <div className="nista-muted" style={{ fontSize: 11 }}>
                      Selected: {activeDraft.audioFileName}
                    </div>
                  )}
                  <div className="nista-muted" style={{ fontSize: 11 }}>
                    Instagram restricts its licensed music sticker catalog to the mobile app. You can still publish photos directly here with text, mentions, location, link, and scheduling.
                  </div>
                </div>
              )}
            </>
          )}

          {statusError && (
            <div
              className="nista-card"
              style={{
                marginBottom: 0,
                borderColor: 'var(--n-danger)',
                color: 'var(--n-danger)',
                fontSize: 11.5,
                padding: 9,
              }}
            >
              {statusError}
            </div>
          )}

          <div style={{ marginTop: 'auto', display: 'flex', gap: 6 }}>
            <button
              type="button"
              className="nista-btn"
              style={{ flex: 1, fontSize: 11.5 }}
              disabled={!activeDraft}
              onClick={() => void handleExportActive()}
            >
              <Download size={13} /> Export 9:16
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
