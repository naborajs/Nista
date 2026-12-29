import { isExtAlive } from '../shared/runtime';
import type { UxSettings } from '../shared/types';

export function attachReelsControls(
  getUx: () => UxSettings,
  onVolumeChange: (vol: number) => void,
): () => void {
  const attached = new WeakSet<HTMLVideoElement>();
  let lastUserVolChangeAt = 0;

  const applyToVideo = (video: HTMLVideoElement) => {
    if (!/^\/reels?(?:\/|$)/i.test(location.pathname)) return;
    if (video.closest('#nista-shadow-root-host')) return;
    const ux = getUx();

    if (ux.reelsPlaybackRate && ux.reelsPlaybackRate !== 1) {
      if (Math.abs(video.playbackRate - ux.reelsPlaybackRate) > 0.05) {
        video.playbackRate = ux.reelsPlaybackRate;
      }
    }

    if (
      ux.rememberReelsVolume &&
      !video.muted &&
      Date.now() - lastUserVolChangeAt > 1500
    ) {
      const target = Math.min(1, Math.max(0, ux.lastReelsVolume));
      if (Math.abs(video.volume - target) > 0.02) {
        video.volume = target;
      }
    }

    if (attached.has(video)) return;
    attached.add(video);

    video.addEventListener('volumechange', () => {
      if (!/^\/reels?(?:\/|$)/i.test(location.pathname)) return;
      const cur = getUx();
      if (!cur.rememberReelsVolume) return;
      if (!video.muted && Number.isFinite(video.volume)) {
        const nextVol = Number(video.volume.toFixed(2));
        if (Math.abs(nextVol - cur.lastReelsVolume) > 0.01) {
          lastUserVolChangeAt = Date.now();
          onVolumeChange(nextVol);
        }
      }
    });
    video.addEventListener('play', () => {
      if (!/^\/reels?(?:\/|$)/i.test(location.pathname)) return;
      const cur = getUx();
      if (cur.rememberReelsVolume && !video.muted) {
        video.volume = Math.min(1, Math.max(0, cur.lastReelsVolume));
      }
      if (cur.reelsPlaybackRate && cur.reelsPlaybackRate !== 1) {
        video.playbackRate = cur.reelsPlaybackRate;
      }
    });
  };

  const scan = () => {
    if (!isExtAlive()) {
      window.clearInterval(timer);
      return;
    }
    document.querySelectorAll('video').forEach(applyToVideo);
  };

  const timer = window.setInterval(scan, 1000);
  scan();

  return () => window.clearInterval(timer);
}
