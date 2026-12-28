import { emitMainToIso, onIsoToMain } from '../shared/bridge';
import { DEFAULT_SETTINGS } from '../shared/constants';
import { makeId } from '../shared/format';
import type { GhostCategory, GhostSettings, HookHealth } from '../shared/types';
import { harvestJsonPayload, harvestWebSocketIncoming } from '../ghost/harvest';
import {
  classifyOutgoingHttp,
  classifyOutgoingWsPayload,
  isOutgoingDmSendHttp,
  isOutgoingStoryLikeHttp,
} from '../ghost/patterns';

export default defineContentScript({
  matches: ['https://www.instagram.com/*'],
  world: 'MAIN',
  runAt: 'document_start',
  main() {
    // Prevent duplicate installation across SPA reinjections
    const guardKey = '__nista_ghost_installed_v1__';
    const win = window as unknown as Record<string, unknown>;
    if (win[guardKey]) return;
    win[guardKey] = true;

    let settings: GhostSettings = structuredClone(DEFAULT_SETTINGS.ghost);
    const allowTokens = new Map<string, { expiresAt: number; reason: 'manual' | 'reply' }>();
    let allowStorySeenUntil = 0;

    const health: HookHealth = {
      fetch: false,
      xhr: false,
      sendBeacon: false,
      websocket: false,
      visibilityShield: false,
      dnrActive: false,
      unknownWsWarnings: 0,
      lastUpdated: Date.now(),
    };

    const reportHealth = () => {
      health.lastUpdated = Date.now();
      emitMainToIso({ kind: 'health', health: { ...health } });
    };

    const reportEvent = (
      category: GhostCategory,
      layer: 'fetch' | 'xhr' | 'sendBeacon' | 'websocket' | 'dom',
      action: 'blocked' | 'allowed_reply' | 'allowed_manual' | 'allowed_like' | 'warning',
      detail: string,
      threadId?: string,
    ) => {
      emitMainToIso({
        kind: 'ghost_event',
        event: {
          id: makeId('ge'),
          at: Date.now(),
          category,
          layer,
          action,
          detail,
          threadId,
        },
      });
    };

    const isThreadAllowedByUser = (threadId?: string): boolean => {
      if (!threadId) return false;
      return settings.allowedThreadIds.includes(threadId);
    };

    const consumeAllowToken = (threadId?: string): 'manual' | 'reply' | null => {
      const now = Date.now();
      for (const [k, v] of allowTokens.entries()) {
        if (v.expiresAt < now) allowTokens.delete(k);
      }
      if (threadId && allowTokens.has(threadId)) {
        const tok = allowTokens.get(threadId)!;
        allowTokens.delete(threadId);
        return tok.reason;
      }
      if (allowTokens.has('*')) {
        const tok = allowTokens.get('*')!;
        allowTokens.delete('*');
        return tok.reason;
      }
      return null;
    };

    const grantAllowToken = (threadId: string | undefined, durationMs: number, reason: 'manual' | 'reply') => {
      allowTokens.set(threadId || '*', {
        expiresAt: Date.now() + durationMs,
        reason,
      });
    };

    const bodyToText = (body: unknown): string => {
      try {
        if (!body) return '';
        if (typeof body === 'string') return body;
        if (body instanceof URLSearchParams) return body.toString();
        if (body instanceof FormData) {
          const pairs: string[] = [];
          body.forEach((v, k) => {
            if (typeof v === 'string') pairs.push(`${k}=${v}`);
          });
          return pairs.join('&');
        }
        if (body instanceof ArrayBuffer || ArrayBuffer.isView(body)) {
          const view =
            body instanceof ArrayBuffer
              ? new Uint8Array(body)
              : new Uint8Array(body.buffer, body.byteOffset, body.byteLength);
          return new TextDecoder('utf-8', { fatal: false }).decode(view.slice(0, 16384));
        }
      } catch {
        // ignore decoding errors
      }
      return '';
    };

    const shouldAllowReadReceipt = (category: GhostCategory, threadId?: string): 'manual' | 'reply' | 'like' | null => {
      if (category === 'story_seen') {
        if (Date.now() < allowStorySeenUntil) {
          allowStorySeenUntil = 0;
          return 'manual';
        }
        return null;
      }
      if (category !== 'dm_seen') return null;
      if (isThreadAllowedByUser(threadId)) return 'manual';
      return consumeAllowToken(threadId);
    };

    // Listen to settings & one-shot tokens from ISOLATED world
    onIsoToMain((msg) => {
      if (msg.kind === 'settings_sync') {
        settings = msg.settings;
        reportHealth();
      } else if (msg.kind === 'allow_mark_seen') {
        grantAllowToken(msg.threadId, msg.durationMs, msg.reason);
      } else if (msg.kind === 'allow_story_seen') {
        allowStorySeenUntil = Date.now() + msg.durationMs;
      } else if (msg.kind === 'request_health') {
        reportHealth();
      }
    });

    // ─── 1. Frozen fetch hook ───────────────────────────────────────────────────
    try {
      const nativeFetch = window.fetch.bind(window);
      const wrappedFetch: typeof window.fetch = async (input, init) => {
        try {
          const url =
            typeof input === 'string'
              ? input
              : input instanceof URL
                ? input.href
                : input.url;
          const method = (init?.method || (input instanceof Request ? input.method : 'GET')).toUpperCase();
          let bodyText = bodyToText(init?.body);
          if (!bodyText && input instanceof Request && method !== 'GET' && method !== 'HEAD') {
            try {
              bodyText = await input.clone().text();
            } catch {
              bodyText = '';
            }
          }

          // Story Like auto-view: liking a story should naturally register a view so it never looks anomalous
          if (settings.enabled && settings.hideStorySeen && settings.autoViewOnStoryLike && method === 'POST') {
            const likeCheck = isOutgoingStoryLikeHttp(url, bodyText);
            if (likeCheck.isLike) {
              allowStorySeenUntil = Date.now() + 10000;
              emitMainToIso({ kind: 'story_liked', mediaId: likeCheck.mediaId, at: Date.now() });
              reportEvent(
                'story_seen',
                'fetch',
                'allowed_like',
                'Story liked — auto-allowing view receipt (10s window)',
              );
            }
          }

          // Check if user just sent a DM reply -> grant scoped read-receipt token
          if (settings.autoMarkReadOnReply && method === 'POST') {
            const sendCheck = isOutgoingDmSendHttp(url, bodyText);
            if (sendCheck.isSend) {
              grantAllowToken(sendCheck.threadId, 15000, 'reply');
              emitMainToIso({ kind: 'reply_sent', threadId: sendCheck.threadId, at: Date.now() });
            }
          }

          const hit = classifyOutgoingHttp(url, method, bodyText, settings);
          if (hit) {
            const allowedReason = shouldAllowReadReceipt(hit.category, hit.threadId);
            if (allowedReason) {
              reportEvent(
                hit.category,
                'fetch',
                allowedReason === 'reply' ? 'allowed_reply' : 'allowed_manual',
                hit.category === 'story_seen'
                  ? 'Allowed story view (manual eye click)'
                  : `Allowed DM seen (${allowedReason})`,
                hit.threadId,
              );
            } else {
              reportEvent(hit.category, 'fetch', 'blocked', hit.detail, hit.threadId);
              return new Response(
                JSON.stringify({ status: 'ok', __nista_blocked: true }),
                {
                  status: 200,
                  headers: { 'Content-Type': 'application/json' },
                },
              );
            }
          }

          const response = await nativeFetch(input, init);

          // Passively harvest JSON metadata & DMs from Instagram read responses
          if (/\/api\/v1\/|\/graphql/i.test(url)) {
            const ct = response.headers.get('content-type') || '';
            if (ct.includes('json')) {
              const cloned = response.clone();
              cloned
                .text()
                .then((txt) => harvestJsonPayload(url, txt))
                .catch(() => {});
            }
          }
          return response;
        } catch {
          return nativeFetch(input, init);
        }
      };

      Object.defineProperty(window, 'fetch', {
        value: wrappedFetch,
        writable: true,
        configurable: true,
      });
      health.fetch = true;
    } catch {
      health.fetch = false;
    }

    // ─── 2. Frozen XMLHttpRequest hook ──────────────────────────────────────────
    try {
      const nativeOpen = XMLHttpRequest.prototype.open;
      const nativeSend = XMLHttpRequest.prototype.send;
      const metaMap = new WeakMap<XMLHttpRequest, { url: string; method: string }>();

      XMLHttpRequest.prototype.open = function (
        this: XMLHttpRequest,
        method: string,
        url: string | URL,
        ...rest: unknown[]
      ) {
        metaMap.set(this, { url: String(url), method: String(method || 'GET').toUpperCase() });
        return nativeOpen.apply(this, [method, url, ...rest] as Parameters<typeof nativeOpen>);
      };

      XMLHttpRequest.prototype.send = function (
        this: XMLHttpRequest,
        body?: Document | XMLHttpRequestBodyInit | null,
      ) {
        try {
          const meta = metaMap.get(this);
          if (meta) {
            const bodyText = bodyToText(body);

            if (settings.enabled && settings.hideStorySeen && settings.autoViewOnStoryLike && meta.method === 'POST') {
              const likeCheck = isOutgoingStoryLikeHttp(meta.url, bodyText);
              if (likeCheck.isLike) {
                allowStorySeenUntil = Date.now() + 10000;
                emitMainToIso({ kind: 'story_liked', mediaId: likeCheck.mediaId, at: Date.now() });
                reportEvent(
                  'story_seen',
                  'xhr',
                  'allowed_like',
                  'Story liked — auto-allowing view receipt (10s window)',
                );
              }
            }

            if (settings.autoMarkReadOnReply && meta.method === 'POST') {
              const sendCheck = isOutgoingDmSendHttp(meta.url, bodyText);
              if (sendCheck.isSend) {
                grantAllowToken(sendCheck.threadId, 15000, 'reply');
                emitMainToIso({ kind: 'reply_sent', threadId: sendCheck.threadId, at: Date.now() });
              }
            }

            const hit = classifyOutgoingHttp(meta.url, meta.method, bodyText, settings);
            if (hit) {
              const allowedReason = shouldAllowReadReceipt(hit.category, hit.threadId);
              if (allowedReason) {
                reportEvent(
                  hit.category,
                  'xhr',
                  allowedReason === 'reply' ? 'allowed_reply' : 'allowed_manual',
                  `Allowed DM seen (${allowedReason})`,
                  hit.threadId,
                );
              } else {
                reportEvent(hit.category, 'xhr', 'blocked', hit.detail, hit.threadId);
                const fakeBody = JSON.stringify({ status: 'ok', __nista_blocked: true });
                Object.defineProperty(this, 'readyState', { value: 4, configurable: true });
                Object.defineProperty(this, 'status', { value: 200, configurable: true });
                Object.defineProperty(this, 'responseText', { value: fakeBody, configurable: true });
                Object.defineProperty(this, 'response', { value: fakeBody, configurable: true });
                setTimeout(() => {
                  this.dispatchEvent(new Event('readystatechange'));
                  this.dispatchEvent(new ProgressEvent('load'));
                  this.dispatchEvent(new ProgressEvent('loadend'));
                }, 0);
                return;
              }
            }

            // Harvest JSON on load
            if (/\/api\/v1\/|\/graphql/i.test(meta.url)) {
              this.addEventListener('load', () => {
                try {
                  if (typeof this.responseText === 'string' && this.responseText.startsWith('{')) {
                    harvestJsonPayload(meta.url, this.responseText);
                  }
                } catch {
                  // ignore
                }
              });
            }
          }
        } catch {
          // never break host XHR
        }
        return nativeSend.call(this, body);
      };
      health.xhr = true;
    } catch {
      health.xhr = false;
    }

    // ─── 3. navigator.sendBeacon hook ───────────────────────────────────────────
    try {
      const nativeBeacon = navigator.sendBeacon.bind(navigator);
      navigator.sendBeacon = (url: string | URL, data?: BodyInit | null): boolean => {
        try {
          const urlStr = String(url);
          const bodyText = bodyToText(data);
          const hit = classifyOutgoingHttp(urlStr, 'POST', bodyText, settings);
          if (hit) {
            reportEvent(hit.category, 'sendBeacon', 'blocked', hit.detail, hit.threadId);
            return true; // Pretend queued so IG doesn't retry
          }
        } catch {
          // fall through
        }
        return nativeBeacon(url, data);
      };
      health.sendBeacon = true;
    } catch {
      health.sendBeacon = false;
    }

    // ─── 4. WebSocket hook (MQTT / Lightspeed DM seen, typing, unsend capture) ──
    try {
      const NativeWS = window.WebSocket;
      const nativeSend = NativeWS.prototype.send;

      NativeWS.prototype.send = function (
        this: WebSocket,
        data: string | ArrayBufferLike | Blob | ArrayBufferView,
      ) {
        try {
          let decoded = '';
          if (typeof data === 'string') {
            decoded = data;
          } else if (data instanceof ArrayBuffer || ArrayBuffer.isView(data)) {
            const view =
              data instanceof ArrayBuffer
                ? new Uint8Array(data)
                : new Uint8Array(data.buffer, data.byteOffset, data.byteLength);
            decoded = new TextDecoder('utf-8', { fatal: false }).decode(view);
          } else if (data instanceof Blob) {
            // Best-effort inspect async for diagnostics only (cannot synchronously block Blob without race)
            data
              .text()
              .then((t) => {
                const res = classifyOutgoingWsPayload(t, settings);
                if (res.block) {
                  health.unknownWsWarnings += 1;
                  reportEvent(
                    res.block.category,
                    'websocket',
                    'warning',
                    'Blob WS frame detected after send — check Diagnostics',
                    res.threadId,
                  );
                }
              })
              .catch(() => {});
          }

          if (decoded) {
            const check = classifyOutgoingWsPayload(decoded, settings);
            if (check.isSend && settings.autoMarkReadOnReply) {
              grantAllowToken(check.threadId, 15000, 'reply');
              emitMainToIso({ kind: 'reply_sent', threadId: check.threadId, at: Date.now() });
            }

            if (check.block) {
              const allowedReason = shouldAllowReadReceipt(check.block.category, check.threadId);
              if (allowedReason) {
                reportEvent(
                  check.block.category,
                  'websocket',
                  allowedReason === 'reply' ? 'allowed_reply' : 'allowed_manual',
                  `Allowed WS DM seen (${allowedReason})`,
                  check.threadId,
                );
              } else {
                reportEvent(
                  check.block.category,
                  'websocket',
                  'blocked',
                  check.block.detail,
                  check.threadId,
                );
                return; // Drop outgoing frame completely
              }
            } else if (check.possibleUnknownMutation) {
              health.unknownWsWarnings += 1;
              reportEvent(
                'strict_guard',
                'websocket',
                'warning',
                'Unrecognized WS mutation containing read/seen/typing keyword',
                check.threadId,
              );
            }
          }
        } catch {
          // Never break WebSocket
        }
        return nativeSend.call(this, data);
      };

      const WrappedWS = new Proxy(NativeWS, {
        construct(target, args: ConstructorParameters<typeof WebSocket>) {
          const ws = new target(...args);
          ws.addEventListener('message', (ev: MessageEvent) => {
            try {
              if (typeof ev.data === 'string') {
                harvestWebSocketIncoming(ev.data);
              } else if (ev.data instanceof ArrayBuffer) {
                const txt = new TextDecoder('utf-8', { fatal: false }).decode(new Uint8Array(ev.data));
                harvestWebSocketIncoming(txt);
              } else if (ev.data instanceof Blob) {
                ev.data
                  .arrayBuffer()
                  .then((buf) => {
                    const txt = new TextDecoder('utf-8', { fatal: false }).decode(new Uint8Array(buf));
                    harvestWebSocketIncoming(txt);
                  })
                  .catch(() => {});
              }
            } catch {
              // ignore
            }
          });
          return ws;
        },
      });

      Object.defineProperty(window, 'WebSocket', {
        value: WrappedWS,
        writable: true,
        configurable: true,
      });
      health.websocket = true;
    } catch {
      health.websocket = false;
    }

    // ─── 5. Screenshot / Focus-Loss Heuristic Shield ────────────────────────────
    try {
      const nativeDocAdd = Document.prototype.addEventListener;
      Document.prototype.addEventListener = function (
        this: Document,
        type: string,
        listener: EventListenerOrEventListenerObject | null,
        options?: boolean | AddEventListenerOptions,
      ) {
        if (
          settings.enabled &&
          settings.disableScreenshotDetection &&
          type === 'visibilitychange'
        ) {
          reportEvent('screenshot', 'dom', 'blocked', 'Suppressed visibilitychange listener');
          return;
        }
        return nativeDocAdd.call(
          this,
          type,
          listener as EventListenerOrEventListenerObject,
          options,
        );
      };

      window.addEventListener(
        'keydown',
        (e: KeyboardEvent) => {
          if (!settings.enabled || !settings.disableScreenshotDetection) return;
          if (e.key === 'PrintScreen') {
            e.stopImmediatePropagation();
            reportEvent('screenshot', 'dom', 'blocked', 'Shielded PrintScreen key telemetry');
          }
        },
        true,
      );

      health.visibilityShield = true;
    } catch {
      health.visibilityShield = false;
    }

    reportHealth();
    setTimeout(reportHealth, 1200);
  },
});
