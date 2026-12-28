import type { UxSettings } from '../shared/types';

// Keep UX ultra-clean: no noisy copy buttons next to timestamps.
// Text selection is unlocked globally via focus-mode CSS when copyToolsEnabled is ON,
// and clicking the compact date itself copies the timestamp.
export function enhanceCopyTools(_ux: UxSettings): void {
  // Clean up any legacy side copy buttons if an older build was loaded previously.
  document.querySelectorAll('.nista-copy-btn').forEach((n) => n.remove());
  document.querySelectorAll('[data-nista-copy-applied]').forEach((n) => n.removeAttribute('data-nista-copy-applied'));
}
