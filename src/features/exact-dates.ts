import { formatCompactDate, formatExactDate } from '../shared/format';
import type { UxSettings } from '../shared/types';

const PROCESSED_ATTR = 'data-nista-date-applied';

export function enhanceExactDates(ux: UxSettings): void {
  const times = document.querySelectorAll('time[datetime]');
  for (const el of times) {
    const dt = el.getAttribute('datetime');
    if (!dt) continue;
    const ms = Date.parse(dt);
    if (Number.isNaN(ms)) continue;

    const nextEl = el.nextElementSibling as HTMLElement | null;
    const existing =
      nextEl?.classList.contains('nista-exact-date')
        ? nextEl
        : (el.parentElement?.querySelector(':scope > .nista-exact-date') as HTMLElement | null);

    if (!ux.exactDatesEnabled) {
      existing?.remove();
      el.removeAttribute(PROCESSED_ATTR);
      continue;
    }

    const compact = formatCompactDate(ms, ux.exactDate24h, ux.timeZone);
    const full = formatExactDate(ms, ux.exactDate24h, ux.timeZone);
    el.setAttribute('title', ux.exactDateInline ? `${full} — click to copy` : full);

    if (!ux.exactDateInline) {
      existing?.remove();
      el.setAttribute(PROCESSED_ATTR, compact);
      continue;
    }

    if (el.getAttribute(PROCESSED_ATTR) === compact && existing) {
      continue;
    }

    if (existing) {
      existing.textContent = compact;
      existing.dataset.copyValue = compact;
      existing.title = `${full} · click to copy`;
    } else {
      const span = document.createElement('span');
      span.className = 'nista-exact-date';
      span.textContent = compact;
      span.dataset.copyValue = compact;
      span.title = `${full} · click to copy`;
      span.addEventListener('click', (e) => {
        e.preventDefault();
        e.stopPropagation();
        const val = span.dataset.copyValue || compact;
        navigator.clipboard
          .writeText(val)
          .then(() => {
            span.textContent = 'Copied';
            span.classList.add('copied');
            window.setTimeout(() => {
              span.textContent = span.dataset.copyValue || val;
              span.classList.remove('copied');
            }, 950);
          })
          .catch(() => {});
      });
      el.insertAdjacentElement('afterend', span);
    }
    el.setAttribute(PROCESSED_ATTR, compact);
  }
}
