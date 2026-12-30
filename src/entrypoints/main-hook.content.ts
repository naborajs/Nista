import { shouldBlockBackgroundPause, isBackgroundPlayEligibleRoute } from '../shared/background-play';
import { buildStoryGqlTemplateFromRequest } from '../shared/autosave';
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
    let loopStories = true;
    let backgroundReelPlay = true;
    const allowTokens = new Map<string, { expiresAt: number; reason: 'manual' | 'reply' }>();
    let allowStorySeenUntil = 0;
    let allowStorySeenReason: 'manual' | 'like' = 'manual';
    const lastReportAt = new Map<string, number>();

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
      // Throttle noisy continuous telemetry logs (/logging_client_events, /ads/track) and
      // unrecognized WS warnings so the extension badge and 60-item Diagnostics buffer stay signal-rich.
      // NOTE: Every matching request is still 100% blocked before this helper is called.
      const isNoisyTelemetry =
        action === 'blocked' &&
        category === 'reels_watch' &&
        /\/logging_client_events|\/api\/v1\/ads\/track/i.test(detail);
      const isWsWarning = action === 'warning' && category === 'strict_guard';
      if (isNoisyTelemetry || isWsWarning) {
        const key = `${category}:${action}:${detail}`;
        const now = Date.now();
        const prev = lastReportAt.get(key) ?? 0;
        const intervalMs = isNoisyTelemetry ? 30_000 : 10_000;
        if (now - prev < intervalMs) return;
        lastReportAt.set(key, now);
      }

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
          const params = new URLSearchParams();
          body.forEach((v, k) => {
            if (typeof v === 'string') params.append(k, v);
          });
          return params.toString();
        }
        if (body instanceof ArrayBuffer || ArrayBuffer.isView(body)) {
          const view =
            body instanceof ArrayBuffer
              ? new Uint8Array(body)
              : new Uint8Array(body.buffer, body.byteOffset, body.byteLength);
          return new TextDecoder('utf-8', { fatal: false }).decode(view.slice(0, 65536));
        }
      } catch {
        // ignore decoding errors
      }
      return '';
    };

    const extractHeaderValue = (
      headers: HeadersInit | Record<string, string> | undefined,
      name: string,
    ): string | undefined => {
      if (!headers) return undefined;
      const target = name.toLowerCase();
      try {
        if (headers instanceof Headers) {
          return headers.get(name) || undefined;
        }
        if (Array.isArray(headers)) {
          for (const entry of headers) {
            if (Array.isArray(entry) && typeof entry[0] === 'string' && entry[0].toLowerCase() === target) {
              return typeof entry[1] === 'string' && entry[1] ? entry[1] : undefined;
            }
          }
          return undefined;
        }
        for (const [k, v] of Object.entries(headers)) {
          if (k.toLowerCase() === target && typeof v === 'string' && v) {
            return v;
          }
        }
      } catch {
        // ignore header read failures
      }
      return undefined;
    };

    const enrichGqlBodyForTemplate = (
      bodyText: string,
      friendlyHeader?: string,
      lsdHeader?: string,
    ): string => {
      if (!friendlyHeader && !lsdHeader) return bodyText;
      const trimmed = bodyText.trim();
      if (!trimmed || trimmed.startsWith('{') || trimmed.startsWith('[')) {
        return bodyText;
      }
      const extras: string[] = [];
      if (friendlyHeader && !/(?:^|&)fb_api_req_friendly_name=/.test(bodyText)) {
        extras.push(`fb_api_req_friendly_name=${encodeURIComponent(friendlyHeader)}`);
      }
      if (lsdHeader && !/(?:^|&)lsd=/.test(bodyText)) {
        extras.push(`lsd=${encodeURIComponent(lsdHeader)}`);
      }
      if (!extras.length) return bodyText;
      return bodyText ? `${bodyText}&${extras.join('&')}` : extras.join('&');
    };

    const splitJsonChunks = (raw: string): string[] => {
      if (!raw) return [];
      const cleaned = raw.replace(/^\s*for\s*\(\s*;\s*;\s*\)\s*;\s*/, '').trim();
      if (!cleaned) return [];
      if (cleaned.startsWith('{') || cleaned.startsWith('[')) {
        // Fast path: single JSON payload (most REST & standard GraphQL responses)
        if (!cleaned.includes('\n{')) return [cleaned];
        // Handle Relay @defer/@stream newline-delimited JSON chunks
        const lines = cleaned
          .split(/\r?\n/)
          .map((l) => l.trim())
          .filter(Boolean);
        if (
          lines.length > 1 &&
          lines.every(
            (l) => (l.startsWith('{') && l.endsWith('}')) || (l.startsWith('[') && l.endsWith(']')),
          )
        ) {
          return lines;
        }
        return [cleaned];
      }
      return [];
    };

    const processHarvestResponse = (
      url: string,
      reqBodyText: string,
      rawResponseText: string,
      friendlyHeader?: string,
      lsdHeader?: string,
    ) => {
      const chunks = splitJsonChunks(rawResponseText);
      if (chunks.length === 0) return;
      for (const chunk of chunks) {
        harvestJsonPayload(url, chunk);
      }
      if (
        /\/graphql/i.test(url) &&
        (reqBodyText.includes('doc_id=') ||
          reqBodyText.includes('"doc_id"') ||
          url.includes('doc_id='))
      ) {
        const enrichedBody = enrichGqlBodyForTemplate(reqBodyText, friendlyHeader, lsdHeader);
        const tpl = buildStoryGqlTemplateFromRequest(url, enrichedBody, rawResponseText);
        if (tpl) {
          emitMainToIso({ kind: 'story_gql_template', template: tpl });
        }
      }
    };

    const shouldAllowReadReceipt = (category: GhostCategory, threadId?: string): 'manual' | 'reply' | 'like' | null => {
      if (category === 'story_seen') {
        if (Date.now() < allowStorySeenUntil) {
          const reason = allowStorySeenReason;
          allowStorySeenUntil = 0;
          allowStorySeenReason = 'manual';
          return reason;
        }
        return null;
      }
      if (category !== 'dm_seen') return null;
      if (isThreadAllowedByUser(threadId)) return 'manual';
      return consumeAllowToken(threadId);
    };

    const allowedAction = (
      reason: 'manual' | 'reply' | 'like',
    ): 'allowed_reply' | 'allowed_manual' | 'allowed_like' =>
      reason === 'reply' ? 'allowed_reply' : reason === 'like' ? 'allowed_like' : 'allowed_manual';

    const allowedDetail = (category: GhostCategory, reason: 'manual' | 'reply' | 'like', layer = '') => {
      const prefix = layer ? `${layer} ` : '';
      if (category === 'story_seen') {
        return reason === 'like'
          ? `Allowed ${prefix}story view (auto-view on like)`
          : `Allowed ${prefix}story view (manual eye click)`;
      }
      return `Allowed ${prefix}DM seen (${reason})`;
    };

    // Read live Instagram React Fiber props in MAIN world to extract progressive fbcdn.net .mp4
    // & max-res image_versions2 even when <video>.src is a blob: MSE stream or URL has no Story ID!
    const resolveActiveMediaFromFiber = (isStory: boolean, targetMediaId?: string) => {
      const isHttp = (u: unknown): u is string =>
        typeof u === 'string' && /^https?:\/\//i.test(u);

      const pickMaxFromArr = (arr: unknown): string | undefined => {
        if (!Array.isArray(arr)) return undefined;
        let bestUrl: string | undefined;
        let bestScore = -1;
        let bestW = -1;
        for (const it of arr) {
          if (!it || typeof it !== 'object') continue;
          const r = it as Record<string, unknown>;
          const u = isHttp(r.url) ? r.url : isHttp(r.src) ? r.src : undefined;
          if (!u) continue;
          const w = Number(r.width ?? r.config_width ?? 0) || 0;
          const h = Number(r.height ?? r.config_height ?? 0) || 0;
          const score = w * h || 1;
          if (score > bestScore || (score === bestScore && w > bestW)) {
            bestScore = score;
            bestW = w;
            bestUrl = u;
          }
        }
        return bestUrl;
      };

      // Pick the primary visible video or image element on screen
      const videos = Array.from(document.querySelectorAll('video')).filter((v) => {
        const r = v.getBoundingClientRect();
        return r.width >= 160 && r.height >= 160 && r.bottom > 0 && r.top < window.innerHeight;
      });
      const cx = window.innerWidth / 2;
      let anchor: HTMLElement | null = null;
      if (videos.length > 0) {
        videos.sort((a, b) => {
          const ra = a.getBoundingClientRect();
          const rb = b.getBoundingClientRect();
          if (isStory) {
            return Math.abs(ra.left + ra.width / 2 - cx) - Math.abs(rb.left + rb.width / 2 - cx);
          }
          return rb.width * rb.height - ra.width * ra.height;
        });
        anchor = videos[0] || null;
      } else {
        const imgs = Array.from(document.querySelectorAll('img')).filter((im) => {
          if (im.alt?.toLowerCase().includes('profile picture')) return false;
          const r = im.getBoundingClientRect();
          return r.width >= 180 && r.height >= 180 && r.bottom > 0 && r.top < window.innerHeight;
        });
        imgs.sort((a, b) => {
          const ra = a.getBoundingClientRect();
          const rb = b.getBoundingClientRect();
          return Math.abs(ra.left + ra.width / 2 - cx) - Math.abs(rb.left + rb.width / 2 - cx);
        });
        anchor = imgs[0] || null;
      }

      if (!anchor) return {};

      const domKeys = Object.keys(anchor);
      const fiberKey = domKeys.find(
        (k) => k.startsWith('__reactFiber$') || k.startsWith('__reactInternalInstance$'),
      );
      if (!fiberKey) return {};

      let fiber = (anchor as unknown as Record<string, unknown>)[fiberKey] as
        | { memoizedProps?: unknown; memoizedState?: unknown; return?: unknown }
        | null
        | undefined;

      let videoUrl: string | undefined;
      let imageUrl: string | undefined;
      let userId: string | undefined;
      let mediaId: string | undefined;
      const seen = new WeakSet<object>();

      const isClipsUrlOnStory = (u: string): boolean => {
        if (!isStory) return false;
        try {
          const efg = new URL(u).searchParams.get('efg');
          if (!efg) return false;
          const decoded = atob(efg.replace(/-/g, '+').replace(/_/g, '/'));
          return decoded.includes('INSTAGRAM.CLIPS') || decoded.includes('.CLIPS.');
        } catch {
          return false;
        }
      };

      const inspectObj = (root: unknown, maxDepth: number) => {
        if (!root || typeof root !== 'object') return;
        const queue: Array<{ obj: unknown; depth: number; itemId?: string; isStoryObj?: boolean }> = [
          { obj: root, depth: 0 },
        ];
        let steps = 0;
        while (queue.length > 0 && steps < 420) {
          const cur = queue.shift()!;
          steps += 1;
          const val = cur.obj;
          if (!val || typeof val !== 'object') continue;
          if (seen.has(val as object)) continue;
          seen.add(val as object);

          if (Array.isArray(val)) {
            if (cur.depth < maxDepth) {
              for (let i = 0; i < Math.min(val.length, 30); i += 1) {
                queue.push({ obj: val[i], depth: cur.depth + 1, itemId: cur.itemId, isStoryObj: cur.isStoryObj });
              }
            }
            continue;
          }

          const rec = val as Record<string, unknown>;
          const rawId =
            typeof rec.pk === 'string' || typeof rec.pk === 'number'
              ? String(rec.pk).split('_')[0]
              : typeof rec.id === 'string'
                ? rec.id.split('_')[0]
                : undefined;
          const effectiveId = rawId && /^\d{10,}$/.test(rawId) ? rawId : cur.itemId;
          const isStoryObj =
            cur.isStoryObj ||
            rec.product_type === 'story' ||
            Boolean(rec.expiring_at) ||
            Boolean(rec.story_music_stickers);

          // Strict match: when targetMediaId is known (e.g. /stories/user/4061559008991829678/),
          // NEVER accept a media object without the EXACT matching Story ID!
          // When no targetMediaId is in URL, require Story context (never grab cached profile CLIPS Reels).
          const idMatches = targetMediaId
            ? effectiveId === targetMediaId
            : isStory
              ? isStoryObj
              : true;

          if (idMatches && Array.isArray(rec.video_versions) && !videoUrl) {
            const v = pickMaxFromArr(rec.video_versions);
            if (v && !isClipsUrlOnStory(v)) {
              videoUrl = v;
              if (effectiveId && !mediaId) mediaId = effectiveId;
            }
          }
          if (idMatches && isHttp(rec.video_url) && !videoUrl) {
            if (!isClipsUrlOnStory(rec.video_url)) {
              videoUrl = rec.video_url;
              if (effectiveId && !mediaId) mediaId = effectiveId;
            }
          }
          if (idMatches && rec.image_versions2 && typeof rec.image_versions2 === 'object' && !imageUrl) {
            const iv2 = rec.image_versions2 as Record<string, unknown>;
            const im = pickMaxFromArr(iv2.candidates);
            if (im) {
              imageUrl = im;
              if (effectiveId && !mediaId) mediaId = effectiveId;
            }
          }
          if (idMatches && Array.isArray(rec.display_resources) && !imageUrl) {
            const im = pickMaxFromArr(rec.display_resources);
            if (im) imageUrl = im;
          }
          if (!userId && rec.user && typeof rec.user === 'object') {
            const u = rec.user as Record<string, unknown>;
            const uid = u.pk ?? u.id;
            if (uid && /^\d{5,}$/.test(String(uid))) userId = String(uid);
          }
          if (videoUrl && imageUrl && userId) return;

          if (cur.depth < maxDepth) {
            const keys = Object.keys(rec);
            for (const k of keys) {
              if (k === 'children' || k === 'stateNode' || k === '_owner' || k === 'return' || k === 'sibling' || k === 'alternate') {
                continue;
              }
              const next = rec[k];
              if (next && typeof next === 'object') {
                queue.push({ obj: next, depth: cur.depth + 1, itemId: effectiveId, isStoryObj });
              }
            }
          }
        }
      };

      for (let hops = 0; fiber && hops < 45; hops += 1) {
        inspectObj(fiber.memoizedProps, 4);
        if (videoUrl && imageUrl && userId) break;
        fiber = fiber.return as typeof fiber;
      }

      // If still no videoUrl, also scan inline <script type="application/json"> for matching mp4 URLs
      if (!videoUrl && isStory && targetMediaId) {
        const scripts = document.querySelectorAll('script[type="application/json"]');
        for (const sc of scripts) {
          const txt = sc.textContent || '';
          if (!txt.includes(targetMediaId) || !txt.includes('video_versions')) continue;
          try {
            const parsed = JSON.parse(txt);
            inspectObj(parsed, 12);
            if (videoUrl) break;
          } catch {
            // ignore non-JSON
          }
        }
      }

      return { videoUrl, imageUrl, userId, mediaId };
    };

    // Listen to settings & one-shot tokens from ISOLATED world
    onIsoToMain((msg) => {
      if (msg.kind === 'settings_sync') {
        settings = msg.settings;
        if (typeof msg.loopStories === 'boolean') loopStories = msg.loopStories;
        if (typeof msg.backgroundReelPlay === 'boolean') backgroundReelPlay = msg.backgroundReelPlay;
        reportHealth();
      } else if (msg.kind === 'allow_mark_seen') {
        grantAllowToken(msg.threadId, msg.durationMs, msg.reason);
      } else if (msg.kind === 'allow_story_seen') {
        allowStorySeenUntil = Date.now() + msg.durationMs;
        allowStorySeenReason = msg.reason || 'manual';
      } else if (msg.kind === 'request_health') {
        reportHealth();
      } else if (msg.kind === 'resolve_active_media') {
        const found = resolveActiveMediaFromFiber(msg.isStory, msg.targetMediaId);
        emitMainToIso({
          kind: 'resolved_active_media',
          reqId: msg.reqId,
          ...found,
        });
      }
    });

    // ─── 1. Frozen fetch hook ───────────────────────────────────────────────────
    try {
      const nativeFetch = window.fetch.bind(window);
      const wrappedFetch: typeof window.fetch = async (input, init) => {
        let url = '';
        let reqMethod = 'GET';
        let reqBodyText = '';
        let friendlyHeader: string | undefined;
        let lsdHeader: string | undefined;
        let blocked = false;
        try {
          url =
            typeof input === 'string'
              ? input
              : input instanceof URL
                ? input.href
                : input instanceof Request
                  ? input.url
                  : String(input);
          const method = (init?.method || (input instanceof Request ? input.method : 'GET')).toUpperCase();
          reqMethod = method;
          const reqHeaders = init?.headers ?? (input instanceof Request ? input.headers : undefined);
          friendlyHeader =
            extractHeaderValue(reqHeaders, 'x-fb-friendly-name') ||
            (input instanceof Request ? extractHeaderValue(input.headers, 'x-fb-friendly-name') : undefined);
          lsdHeader =
            extractHeaderValue(reqHeaders, 'x-fb-lsd') ||
            (input instanceof Request ? extractHeaderValue(input.headers, 'x-fb-lsd') : undefined);
          let bodyText = bodyToText(init?.body);
          if (
            !bodyText &&
            init?.body instanceof Blob &&
            method !== 'GET' &&
            method !== 'HEAD' &&
            init.body.size <= 262_144 &&
            /\/graphql|\/api\/v1\//i.test(url)
          ) {
            try {
              bodyText = await init.body.text();
            } catch {
              bodyText = '';
            }
          }
          const shouldCloneRequestBody =
            !bodyText &&
            input instanceof Request &&
            method !== 'GET' &&
            method !== 'HEAD' &&
            (settings.strictLockMode ||
              /\/graphql|\/api\/v1\/(?:direct_v2|stories|media|clips|live)/i.test(url));
          if (shouldCloneRequestBody) {
            try {
              const cl = Number(input.headers.get('content-length') || '0');
              if (!cl || cl <= 262_144) {
                bodyText = await input.clone().text();
              }
            } catch {
              bodyText = '';
            }
          }
          reqBodyText = bodyText;
          const inspectBodyText = enrichGqlBodyForTemplate(bodyText, friendlyHeader);

          // Story Like auto-view: liking a story should naturally register a view so it never looks anomalous
          if (settings.enabled && settings.hideStorySeen && settings.autoViewOnStoryLike && method === 'POST') {
            const likeCheck = isOutgoingStoryLikeHttp(url, inspectBodyText);
            if (likeCheck.isLike) {
              allowStorySeenUntil = Date.now() + 10000;
              allowStorySeenReason = 'like';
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
            const sendCheck = isOutgoingDmSendHttp(url, inspectBodyText);
            if (sendCheck.isSend) {
              if (settings.enabled && settings.hideDmSeen) {
                grantAllowToken(sendCheck.threadId, 15000, 'reply');
              }
              emitMainToIso({ kind: 'reply_sent', threadId: sendCheck.threadId, at: Date.now() });
            }
          }

          const hit = classifyOutgoingHttp(url, method, inspectBodyText, settings);
          if (hit) {
            const allowedReason = shouldAllowReadReceipt(hit.category, hit.threadId);
            if (allowedReason) {
              reportEvent(
                hit.category,
                'fetch',
                allowedAction(allowedReason),
                allowedDetail(hit.category, allowedReason),
                hit.threadId,
              );
            } else {
              reportEvent(hit.category, 'fetch', 'blocked', hit.detail, hit.threadId);
              try {
                console.debug('[Nista Ghost blocked fetch]', hit.category, hit.detail, url);
              } catch {
                // ignore
              }
              blocked = true;
            }
          }
        } catch {
          // Inspection error must never break host fetch
        }

        if (blocked) {
          return new Response(
            JSON.stringify({ status: 'ok', __nista_blocked: true }),
            {
              status: 200,
              statusText: 'OK',
              headers: { 'Content-Type': 'application/json' },
            },
          );
        }

        // Execute nativeFetch OUTSIDE the inspection try/catch so AbortError and real network
        // failures propagate cleanly instead of double-fetching or throwing "Request already used".
        const response = await nativeFetch(input, init);

        // Passively harvest JSON metadata & DMs from Instagram read responses
        try {
          if (
            response.ok &&
            response.body &&
            !response.bodyUsed &&
            /\/api\/v1\/|\/graphql/i.test(url)
          ) {
            const ct = response.headers.get('content-type') || '';
            const cl = Number(response.headers.get('content-length') || '0');
            if (/json|javascript|text\/plain/i.test(ct) && (!cl || cl <= 5_000_000)) {
              const cloned = response.clone();
              cloned
                .text()
                .then((txt) => {
                  processHarvestResponse(url, reqBodyText, txt, friendlyHeader, lsdHeader);
                })
                .catch(() => {});
            }
          }
        } catch {
          // Never break host response
        }
        return response;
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
      const nativeSetRequestHeader = XMLHttpRequest.prototype.setRequestHeader;
      const nativeSend = XMLHttpRequest.prototype.send;
      const metaMap = new WeakMap<
        XMLHttpRequest,
        { url: string; method: string; bodyText?: string; headers: Record<string, string> }
      >();
      const harvestAttached = new WeakSet<XMLHttpRequest>();

      XMLHttpRequest.prototype.open = function (
        this: XMLHttpRequest,
        method: string,
        url: string | URL,
        ...rest: unknown[]
      ) {
        metaMap.set(this, {
          url: String(url),
          method: String(method || 'GET').toUpperCase(),
          headers: {},
        });
        return nativeOpen.apply(this, [method, url, ...rest] as Parameters<typeof nativeOpen>);
      };

      XMLHttpRequest.prototype.setRequestHeader = function (
        this: XMLHttpRequest,
        name: string,
        value: string,
      ) {
        try {
          const meta = metaMap.get(this);
          if (meta && name) {
            const lower = name.toLowerCase();
            if (lower === 'x-fb-friendly-name' || lower === 'x-fb-lsd') {
              meta.headers[lower] = value;
            }
          }
        } catch {
          // ignore
        }
        return nativeSetRequestHeader.call(this, name, value);
      };

      XMLHttpRequest.prototype.send = function (
        this: XMLHttpRequest,
        body?: Document | XMLHttpRequestBodyInit | null,
      ) {
        try {
          const meta = metaMap.get(this);
          if (meta) {
            const bodyText = bodyToText(body);
            meta.bodyText = bodyText;
            const inspectBodyText = enrichGqlBodyForTemplate(bodyText, meta.headers['x-fb-friendly-name']);

            if (settings.enabled && settings.hideStorySeen && settings.autoViewOnStoryLike && meta.method === 'POST') {
              const likeCheck = isOutgoingStoryLikeHttp(meta.url, inspectBodyText);
              if (likeCheck.isLike) {
                allowStorySeenUntil = Date.now() + 10000;
                allowStorySeenReason = 'like';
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
              const sendCheck = isOutgoingDmSendHttp(meta.url, inspectBodyText);
              if (sendCheck.isSend) {
                if (settings.enabled && settings.hideDmSeen) {
                  grantAllowToken(sendCheck.threadId, 15000, 'reply');
                }
                emitMainToIso({ kind: 'reply_sent', threadId: sendCheck.threadId, at: Date.now() });
              }
            }

            const hit = classifyOutgoingHttp(meta.url, meta.method, inspectBodyText, settings);
            if (hit) {
              const allowedReason = shouldAllowReadReceipt(hit.category, hit.threadId);
              if (allowedReason) {
                reportEvent(
                  hit.category,
                  'xhr',
                  allowedAction(allowedReason),
                  allowedDetail(hit.category, allowedReason),
                  hit.threadId,
                );
              } else {
                reportEvent(hit.category, 'xhr', 'blocked', hit.detail, hit.threadId);
                const fakeObj = { status: 'ok', __nista_blocked: true };
                const fakeBody = JSON.stringify(fakeObj);
                const rType = this.responseType || '';
                const fakeResponse =
                  rType === 'json'
                    ? fakeObj
                    : rType === 'blob'
                      ? new Blob([fakeBody], { type: 'application/json' })
                      : rType === 'arraybuffer'
                        ? new TextEncoder().encode(fakeBody).buffer
                        : fakeBody;
                Object.defineProperty(this, 'readyState', { value: 4, configurable: true });
                Object.defineProperty(this, 'status', { value: 200, configurable: true });
                Object.defineProperty(this, 'statusText', { value: 'OK', configurable: true });
                Object.defineProperty(this, 'responseURL', { value: meta.url, configurable: true });
                Object.defineProperty(this, 'response', { value: fakeResponse, configurable: true });
                if (rType === '' || rType === 'text') {
                  Object.defineProperty(this, 'responseText', { value: fakeBody, configurable: true });
                }
                Object.defineProperty(this, 'getResponseHeader', {
                  value: (name: string) =>
                    name.toLowerCase() === 'content-type' ? 'application/json' : null,
                  configurable: true,
                });
                Object.defineProperty(this, 'getAllResponseHeaders', {
                  value: () => 'content-type: application/json\r\n',
                  configurable: true,
                });
                setTimeout(() => {
                  this.dispatchEvent(new Event('readystatechange'));
                  this.dispatchEvent(new ProgressEvent('load'));
                  this.dispatchEvent(new ProgressEvent('loadend'));
                }, 0);
                return;
              }
            }

            // Harvest JSON on load (attach once per XHR instance to avoid duplicates on pooled XHRs)
            if (/\/api\/v1\/|\/graphql/i.test(meta.url) && !harvestAttached.has(this)) {
              harvestAttached.add(this);
              this.addEventListener('load', () => {
                try {
                  const activeMeta = metaMap.get(this);
                  if (!activeMeta || !/\/api\/v1\/|\/graphql/i.test(activeMeta.url)) return;
                  if (this.responseType === '' || this.responseType === 'text') {
                    if (typeof this.responseText === 'string' && this.responseText.length >= 20) {
                      processHarvestResponse(
                        activeMeta.url,
                        activeMeta.bodyText || '',
                        this.responseText,
                        activeMeta.headers['x-fb-friendly-name'],
                        activeMeta.headers['x-fb-lsd'],
                      );
                    }
                  } else if (this.responseType === 'json' && this.response && typeof this.response === 'object') {
                    processHarvestResponse(
                      activeMeta.url,
                      activeMeta.bodyText || '',
                      JSON.stringify(this.response),
                      activeMeta.headers['x-fb-friendly-name'],
                      activeMeta.headers['x-fb-lsd'],
                    );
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
            const allowedReason = shouldAllowReadReceipt(hit.category, hit.threadId);
            if (allowedReason) {
              reportEvent(
                hit.category,
                'sendBeacon',
                allowedAction(allowedReason),
                allowedDetail(hit.category, allowedReason, 'beacon'),
                hit.threadId,
              );
              return nativeBeacon(url, data);
            }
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
            if (view.byteLength <= 262_144) {
              decoded = new TextDecoder('utf-8', { fatal: false }).decode(view);
            }
          } else if (data instanceof Blob && data.size <= 262_144) {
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
                  allowedAction(allowedReason),
                  allowedDetail(check.block.category, allowedReason, 'WS'),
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

      // Patch prototype.send ONLY — keep window.WebSocket constructor completely native
      // so Meta's Lightspeed/MQTT client identity checks (instanceof, static constants) never break.
      const nativeAddEventListener = NativeWS.prototype.addEventListener;
      const attachedWs = new WeakSet<WebSocket>();
      NativeWS.prototype.addEventListener = function (
        this: WebSocket,
        type: string,
        listener: EventListenerOrEventListenerObject,
        options?: boolean | AddEventListenerOptions,
      ) {
        if (!attachedWs.has(this)) {
          attachedWs.add(this);
          nativeAddEventListener.call(this, 'message', (ev: Event) => {
            try {
              const data = (ev as MessageEvent).data;
              if (typeof data === 'string') {
                harvestWebSocketIncoming(data);
              } else if (data instanceof ArrayBuffer) {
                const txt = new TextDecoder('utf-8', { fatal: false }).decode(new Uint8Array(data));
                harvestWebSocketIncoming(txt);
              } else if (data instanceof Blob) {
                data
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
        }
        return nativeAddEventListener.call(this, type, listener, options);
      };

      health.websocket = true;
    } catch {
      health.websocket = false;
    }

    // ─── 5. Screenshot / Focus-Loss Heuristic Shield ────────────────────────────
    // Note: Do NOT drop document visibilitychange listeners — Instagram's Comet/Lightspeed
    // DM client relies on visibilitychange for syncing chats and page hydration!
    // Desktop browsers already prevent websites from detecting OS screenshots.
    try {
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

    // ─── 6. Screen-Share Hook (getDisplayMedia) ─────────────────────────────────
    // Detects when a page initiates screen sharing via navigator.mediaDevices.getDisplayMedia
    // and notifies Nista so Blur Mode activates automatically.
    try {
      const mediaDevices = navigator.mediaDevices as MediaDevices | undefined;
      if (mediaDevices && typeof mediaDevices.getDisplayMedia === 'function') {
        const origGetDisplayMedia = mediaDevices.getDisplayMedia.bind(mediaDevices);
        mediaDevices.getDisplayMedia = function (constraints?: DisplayMediaStreamOptions) {
          emitMainToIso({ kind: 'screen_share_started', at: Date.now() });
          return origGetDisplayMedia(constraints);
        };
      }
    } catch {
      // Never break native media APIs
    }

    // ─── 7. Ironclad Story Auto-Loop Shield (MAIN world, all slides/users) ───────
    // Prevents Instagram React from resetting video.loop=false or firing onEnded
    // when advancing to the 2nd/3rd story slide or clicking Like.
    try {
      const isStoriesRoute = () => /^\/stories\//i.test(location.pathname);
      const isScrubbing = () => document.documentElement.dataset.nistaScrubbing === '1';

      const loopDesc = Object.getOwnPropertyDescriptor(HTMLMediaElement.prototype, 'loop');
      if (loopDesc?.get && loopDesc?.set && loopDesc.configurable) {
        const nativeGet = loopDesc.get;
        const nativeSet = loopDesc.set;
        Object.defineProperty(HTMLMediaElement.prototype, 'loop', {
          configurable: true,
          enumerable: loopDesc.enumerable ?? true,
          get() {
            if (loopStories && isStoriesRoute() && this instanceof HTMLVideoElement) {
              return true;
            }
            return nativeGet.call(this);
          },
          set(val: boolean) {
            if (loopStories && isStoriesRoute() && this instanceof HTMLVideoElement) {
              nativeSet.call(this, true);
              return;
            }
            nativeSet.call(this, Boolean(val));
          },
        });
      }

      const forceLoopOnVideo = (el: EventTarget | null) => {
        if (!loopStories || !isStoriesRoute()) return;
        if (!(el instanceof HTMLVideoElement)) return;
        try {
          el.loop = true;
        } catch {
          // ignore
        }
      };

      const rewindStoryVideo = (v: HTMLVideoElement) => {
        try {
          v.loop = true;
          v.currentTime = 0;
          void v.play().catch(() => {});
        } catch {
          // ignore
        }
      };

      window.addEventListener(
        'ended',
        (e: Event) => {
          if (!loopStories || !isStoriesRoute()) return;
          const target = e.target;
          if (!(target instanceof HTMLVideoElement)) return;
          e.stopImmediatePropagation();
          e.preventDefault();
          rewindStoryVideo(target);
        },
        true,
      );

      for (const evt of ['loadedmetadata', 'canplay', 'play', 'playing', 'durationchange'] as const) {
        window.addEventListener(
          evt,
          (e: Event) => forceLoopOnVideo(e.target),
          true,
        );
      }

      window.setInterval(() => {
        if (!loopStories || !isStoriesRoute() || isScrubbing()) return;
        const videos = document.querySelectorAll('video');
        for (const v of videos) {
          const r = v.getBoundingClientRect();
          if (r.width < 120 || r.height < 120) continue;
          if (!v.loop) {
            try {
              v.loop = true;
            } catch {
              // ignore
            }
          }
          if (v.paused || !Number.isFinite(v.duration) || v.duration <= 0.6) continue;
          const margin = v.duration > 1.5 ? 0.45 : 0.2;
          if (v.duration - v.currentTime <= margin) {
            rewindStoryVideo(v);
          }
        }
      }, 50);
    } catch {
      // Never break host page
    }

    // ─── 8. Background Reel Playback Shield (YouTube-style tab/app switch) ─────
    // Suppresses Instagram's automatic video.pause() when switching tabs, minimizing,
    // or Alt+Tabbing on desktop — WITHOUT touching document.visibilitychange so
    // Instagram's Lightspeed/Comet DM sync stays 100% intact.
    try {
      const nativePause = HTMLMediaElement.prototype.pause;
      const nativePlay = HTMLMediaElement.prototype.play;
      let lastBlurAt: number | null = null;
      let lastUserGestureAt: number | null = null;
      let isPageUnloading = false;
      let lastPlayingVideo: HTMLVideoElement | null = null;
      const userPausedVideos = new WeakSet<HTMLVideoElement>();

      window.addEventListener(
        'blur',
        () => {
          lastBlurAt = Date.now();
        },
        true,
      );
      window.addEventListener(
        'focus',
        () => {
          lastBlurAt = null;
        },
        true,
      );
      for (const gestureEvt of ['pointerdown', 'keydown'] as const) {
        window.addEventListener(
          gestureEvt,
          () => {
            lastUserGestureAt = Date.now();
          },
          true,
        );
      }
      window.addEventListener('beforeunload', () => {
        isPageUnloading = true;
      });
      window.addEventListener('pagehide', () => {
        isPageUnloading = true;
      });
      window.addEventListener('pageshow', () => {
        isPageUnloading = false;
      });

      window.addEventListener(
        'playing',
        (e: Event) => {
          const t = e.target;
          if (!(t instanceof HTMLVideoElement)) return;
          if (t.closest('#nista-shadow-root-host')) return;
          if (!isBackgroundPlayEligibleRoute(location.pathname)) return;
          userPausedVideos.delete(t);
          lastPlayingVideo = t;
        },
        true,
      );

      HTMLMediaElement.prototype.pause = function (this: HTMLMediaElement) {
        const now = Date.now();
        const isVideo = this instanceof HTMLVideoElement;
        const block =
          isVideo &&
          !this.closest('#nista-shadow-root-host') &&
          shouldBlockBackgroundPause({
            enabled: backgroundReelPlay,
            pathname: location.pathname,
            isVideo,
            isConnected: this.isConnected,
            isPaused: this.paused,
            isEnded: this.ended,
            readyState: this.readyState,
            allowPauseAttr: this.dataset?.nistaAllowPause === '1',
            isPageUnloading,
            isTabHidden: document.hidden,
            msSinceWindowBlur: lastBlurAt === null ? null : now - lastBlurAt,
            msSinceUserGesture: lastUserGestureAt === null ? null : now - lastUserGestureAt,
          });
        if (block) {
          return;
        }
        if (isVideo) {
          userPausedVideos.add(this);
          if (this === lastPlayingVideo) lastPlayingVideo = null;
        }
        return nativePause.call(this);
      };

      // Safety net: if Instagram pauses the active Reel right after visibilitychange
      // via an internal path, resume it once cleanly (still never mutating visibilityState).
      document.addEventListener('visibilitychange', () => {
        if (!document.hidden || !backgroundReelPlay || isPageUnloading) return;
        const target = lastPlayingVideo;
        if (!target || !target.isConnected || target.ended || userPausedVideos.has(target)) return;
        if (target.dataset?.nistaAllowPause === '1') return;
        if (!isBackgroundPlayEligibleRoute(location.pathname)) return;
        window.setTimeout(() => {
          if (
            !document.hidden ||
            !backgroundReelPlay ||
            isPageUnloading ||
            !target.isConnected ||
            target.ended ||
            userPausedVideos.has(target) ||
            target.dataset?.nistaAllowPause === '1'
          ) {
            return;
          }
          if (target.paused) {
            void nativePlay.call(target).catch(() => {});
          }
        }, 120);
      });
    } catch {
      // Never break host media playback
    }

    reportHealth();
    setTimeout(reportHealth, 1200);
  },
});
