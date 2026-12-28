import { isExtAlive } from '../shared/runtime';
import type { LoopGuardSettings } from '../shared/types';

export interface LoopGuardState {
  count: number;
  triggered: boolean;
  snoozedUntil: number;
}

export class ReelLoopGuard {
  private seenKeys = new Set<string>();
  private count = 0;
  private snoozedUntil = 0;
  private triggeredForCount = 0;
  private lastPath = '';
  private lastVideoSrc = '';
  private timer: number | null = null;
  private settings: LoopGuardSettings;
  private onTrigger: (count: number) => void;
  private onCountChange: (count: number) => void;

  constructor(
    settings: LoopGuardSettings,
    onTrigger: (count: number) => void,
    onCountChange: (count: number) => void,
  ) {
    this.settings = settings;
    this.onTrigger = onTrigger;
    this.onCountChange = onCountChange;
  }

  updateSettings(settings: LoopGuardSettings): void {
    this.settings = settings;
  }

  start(): void {
    if (this.timer !== null) return;
    this.timer = window.setInterval(() => this.sample(), 900);
  }

  stop(): void {
    if (this.timer !== null) {
      window.clearInterval(this.timer);
      this.timer = null;
    }
  }

  reset(): void {
    this.seenKeys.clear();
    this.count = 0;
    this.triggeredForCount = 0;
    this.onCountChange(0);
  }

  snooze(): void {
    this.snoozedUntil = Date.now() + Math.max(1, this.settings.snoozeMinutes) * 60 * 1000;
    this.reset();
  }

  getState(): LoopGuardState {
    return {
      count: this.count,
      triggered: this.count >= this.settings.reelThreshold && Date.now() >= this.snoozedUntil,
      snoozedUntil: this.snoozedUntil,
    };
  }

  private sample(): void {
    if (!isExtAlive()) {
      this.stop();
      return;
    }
    if (!this.settings.enabled) return;
    const path = location.pathname;
    const onReels = /^\/reels?(?:\/|$)/i.test(path);
    if (!onReels) {
      this.lastPath = path;
      return;
    }

    let reelKey = '';
    const slugMatch = path.match(/^\/reels?\/([A-Za-z0-9_-]+)/i);
    if (slugMatch?.[1]) {
      reelKey = `slug:${slugMatch[1]}`;
    } else {
      // Find the currently most visible playing video inside Reels viewport
      const videos = Array.from(document.querySelectorAll('video'));
      let best: { el: HTMLVideoElement; area: number } | null = null;
      const vh = window.innerHeight;
      for (const v of videos) {
        const rect = v.getBoundingClientRect();
        const visibleTop = Math.max(0, rect.top);
        const visibleBottom = Math.min(vh, rect.bottom);
        const visibleH = Math.max(0, visibleBottom - visibleTop);
        const area = visibleH * Math.max(0, rect.width);
        if (visibleH > vh * 0.35 && (!best || area > best.area)) {
          best = { el: v, area };
        }
      }
      if (best?.el.currentSrc && best.el.currentSrc !== this.lastVideoSrc) {
        this.lastVideoSrc = best.el.currentSrc;
        reelKey = `src:${best.el.currentSrc.slice(0, 120)}`;
      }
    }

    if (!reelKey || (path === this.lastPath && this.seenKeys.has(reelKey))) {
      return;
    }
    this.lastPath = path;

    if (!this.seenKeys.has(reelKey)) {
      this.seenKeys.add(reelKey);
      this.count += 1;
      this.onCountChange(this.count);

      const threshold = Math.max(2, this.settings.reelThreshold);
      if (
        Date.now() >= this.snoozedUntil &&
        this.count >= threshold &&
        this.count !== this.triggeredForCount &&
        (this.count === threshold || this.count % threshold === 0)
      ) {
        this.triggeredForCount = this.count;
        this.onTrigger(this.count);
      }
    }
  }
}
