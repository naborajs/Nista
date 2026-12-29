import type {
  MediaMeta,
  MediaVariant,
  StoryHistoryEntry,
  StoryViewerRecord,
  VaultMessage,
} from '../shared/types';
import { emitMainToIso } from '../shared/bridge';
import { looksLikeUnsendPayload } from './patterns';

type JsonRecord = Record<string, unknown>;

function asRecord(v: unknown): JsonRecord | null {
  return v && typeof v === 'object' && !Array.isArray(v) ? (v as JsonRecord) : null;
}

function asString(v: unknown): string | undefined {
  return typeof v === 'string' && v.length > 0 ? v : undefined;
}

function asNumber(v: unknown): number | undefined {
  return typeof v === 'number' && Number.isFinite(v) ? v : undefined;
}

function pickBestCandidate(node: unknown): { url: string; width?: number; height?: number } | null {
  const rec = asRecord(node);
  if (!rec) return null;
  const list = Array.isArray(rec.candidates) ? rec.candidates : Array.isArray(node) ? node : null;
  if (!list) return null;
  let best: { url: string; width?: number; height?: number; score: number } | null = null;
  for (const item of list) {
    const c = asRecord(item);
    const url = asString(c?.url) || asString(c?.src);
    if (!url) continue;
    const width = asNumber(c?.width) ?? asNumber(c?.config_width) ?? 0;
    const height = asNumber(c?.height) ?? asNumber(c?.config_height) ?? 0;
    const score = width * height;
    if (!best || score > best.score || (score === best.score && width > (best.width ?? 0))) {
      best = { url, width: width || undefined, height: height || undefined, score };
    }
  }
  return best ? { url: best.url, width: best.width, height: best.height } : null;
}

function pickBestGraphqlDisplay(node: JsonRecord): { url: string; width?: number; height?: number } | null {
  const resources = Array.isArray(node.display_resources) ? node.display_resources : null;
  let best: { url: string; width?: number; height?: number; score: number } | null = null;
  if (resources) {
    for (const item of resources) {
      const r = asRecord(item);
      const url = asString(r?.src) || asString(r?.url);
      if (!url) continue;
      const width = asNumber(r?.config_width) ?? asNumber(r?.width) ?? 0;
      const height = asNumber(r?.config_height) ?? asNumber(r?.height) ?? 0;
      const score = width * height;
      if (!best || score > best.score || (score === best.score && width > (best.width ?? 0))) {
        best = { url, width: width || undefined, height: height || undefined, score };
      }
    }
  }
  const direct = asString(node.display_url);
  if (direct && !best) {
    return { url: direct };
  }
  return best ? { url: best.url, width: best.width, height: best.height } : null;
}

function pickBestProfilePic(rec: JsonRecord): string | undefined {
  let bestUrl: string | undefined;
  let bestScore = -1;

  const versions = Array.isArray(rec.hd_profile_pic_versions) ? rec.hd_profile_pic_versions : [];
  for (const item of versions) {
    const v = asRecord(item);
    const url = asString(v?.url);
    if (!url) continue;
    const score = (asNumber(v?.width) ?? 0) * (asNumber(v?.height) ?? 0);
    if (score > bestScore) {
      bestScore = score;
      bestUrl = url;
    }
  }

  const hdInfo = asRecord(rec.hd_profile_pic_url_info);
  const hdInfoUrl = asString(hdInfo?.url);
  if (hdInfoUrl) {
    const score = (asNumber(hdInfo?.width) ?? 0) * (asNumber(hdInfo?.height) ?? 0) || 1;
    if (score > bestScore) {
      bestScore = score;
      bestUrl = hdInfoUrl;
    }
  }

  return (
    bestUrl ||
    asString(rec.profile_pic_url_hd) ||
    asString(rec.profile_pic_url)
  );
}

function asHttpUrl(v: unknown): string | undefined {
  return typeof v === 'string' && /^https?:\/\//i.test(v) ? v : undefined;
}

function pickBestVideo(versions: unknown): { url: string; width?: number; height?: number } | null {
  if (!Array.isArray(versions)) return null;
  let best: { url: string; width?: number; height?: number; score: number } | null = null;
  for (const item of versions) {
    const v = asRecord(item);
    const url = asHttpUrl(v?.url) || asHttpUrl(v?.src);
    if (!url) continue;
    const width = asNumber(v?.width) ?? asNumber(v?.config_width) ?? 0;
    const height = asNumber(v?.height) ?? asNumber(v?.config_height) ?? 0;
    const score = width * height || 1;
    if (!best || score > best.score || (score === best.score && width > (best.width ?? 0))) {
      best = { url, width: width || undefined, height: height || undefined, score };
    }
  }
  return best ? { url: best.url, width: best.width, height: best.height } : null;
}

function pickBestVideoFromNode(node: JsonRecord): { url: string; width?: number; height?: number } | null {
  const fromVersions = pickBestVideo(node.video_versions);
  if (fromVersions) return fromVersions;
  const fromResources = pickBestVideo(node.video_resources);
  if (fromResources) return fromResources;
  const directUrl =
    asHttpUrl(node.playable_url_quality_hd) ||
    asHttpUrl(node.playable_url) ||
    asHttpUrl(node.video_url);
  return directUrl ? { url: directUrl } : null;
}

function extractAudioUrl(node: JsonRecord): string | undefined {
  const musicMeta = asRecord(node.music_metadata);
  const musicInfo = asRecord(musicMeta?.music_info);
  const musicAsset = asRecord(musicInfo?.music_asset_info);
  const clipsMeta = asRecord(node.clips_metadata);
  const clipsMusic = asRecord(clipsMeta?.music_info);
  const clipsAsset = asRecord(clipsMusic?.music_asset_info);
  const origSound = asRecord(clipsMeta?.original_sound_info);
  const stickers = Array.isArray(node.story_music_stickers) ? node.story_music_stickers : [];
  const firstSticker = asRecord(stickers[0]);
  const stickerAsset = asRecord(firstSticker?.music_asset_info);
  const directAudio = asRecord(node.audio_asset_info);

  return (
    asString(musicAsset?.progressive_download_url) ||
    asString(clipsAsset?.progressive_download_url) ||
    asString(origSound?.progressive_download_url) ||
    asString(stickerAsset?.progressive_download_url) ||
    asString(directAudio?.progressive_download_url) ||
    undefined
  );
}

function hasStoryMusicSticker(node: JsonRecord): boolean {
  if (Array.isArray(node.story_music_stickers) && node.story_music_stickers.length > 0) {
    return true;
  }
  if (node.music_metadata) return true;
  const clipsMeta = asRecord(node.clips_metadata);
  return Boolean(clipsMeta?.music_info);
}

function toEpochMs(raw: unknown): number | undefined {
  const n = asNumber(raw);
  if (!n) return undefined;
  // Instagram uses seconds for taken_at, microseconds for DM timestamp
  if (n > 1e14) return Math.floor(n / 1000);
  if (n > 1e11) return Math.floor(n);
  if (n > 1e9) return Math.floor(n * 1000);
  return undefined;
}

function parseMediaNode(node: JsonRecord): MediaMeta | null {
  const code = asString(node.code) || asString(node.shortcode);
  const pk =
    asString(node.pk) ||
    (typeof node.pk === 'number' ? String(node.pk) : undefined) ||
    asString(node.id)?.split('_')[0];

  const sidecarEdges = asRecord(node.edge_sidecar_to_children)?.edges;
  const hasMediaShape =
    Boolean(node.image_versions2) ||
    Boolean(node.video_versions) ||
    Boolean(node.video_resources) ||
    Boolean(node.display_resources) ||
    Boolean(node.display_url) ||
    Boolean(node.video_url) ||
    Boolean(node.playable_url) ||
    Boolean(node.playable_url_quality_hd) ||
    Array.isArray(node.carousel_media) ||
    Array.isArray(sidecarEdges);

  if (!hasMediaShape || (!code && !pk)) return null;

  const user = asRecord(node.user) || asRecord(node.owner);
  const username = asString(user?.username);
  const userId =
    asString(user?.pk) ||
    (typeof user?.pk === 'number' ? String(user.pk) : undefined) ||
    asString(user?.id) ||
    (typeof user?.id === 'number' ? String(user.id) : undefined);
  const hdProfilePicUrl = user ? pickBestProfilePic(user) : undefined;

  const takenAt = toEpochMs(node.taken_at) || toEpochMs(node.taken_at_timestamp);
  const captionRec = asRecord(node.caption);
  const gqlCaptionEdges = asRecord(node.edge_media_to_caption)?.edges;
  const gqlCaptionText = Array.isArray(gqlCaptionEdges)
    ? asString(asRecord(asRecord(gqlCaptionEdges[0])?.node)?.text)
    : undefined;
  const caption = asString(captionRec?.text) || gqlCaptionText;
  const image = pickBestCandidate(node.image_versions2) || pickBestGraphqlDisplay(node);
  const video = pickBestVideoFromNode(node);
  const audioUrl = extractAudioUrl(node);
  const hasAudio = Boolean(node.has_audio) || Boolean(audioUrl) || hasStoryMusicSticker(node);

  const isStory = Boolean(node.expiring_at) || node.product_type === 'story' || Boolean(node.story_music_stickers);
  const isReel = node.product_type === 'clips' || (node.media_type === 2 && Boolean(node.clips_metadata));

  const carouselItems: MediaVariant[] = [];
  if (Array.isArray(node.carousel_media)) {
    node.carousel_media.forEach((rawItem, idx) => {
      const ci = asRecord(rawItem);
      if (!ci) return;
      const cImg = pickBestCandidate(ci.image_versions2) || pickBestGraphqlDisplay(ci);
      const cVid = pickBestVideoFromNode(ci);
      if (cVid) {
        carouselItems.push({
          id: `${code || pk}_${idx}`,
          kind: 'video',
          url: cVid.url,
          width: cVid.width,
          height: cVid.height,
        });
      } else if (cImg) {
        carouselItems.push({
          id: `${code || pk}_${idx}`,
          kind: 'image',
          url: cImg.url,
          width: cImg.width,
          height: cImg.height,
        });
      }
    });
  } else if (Array.isArray(sidecarEdges)) {
    sidecarEdges.forEach((rawEdge, idx) => {
      const ci = asRecord(asRecord(rawEdge)?.node);
      if (!ci) return;
      const cImg = pickBestCandidate(ci.image_versions2) || pickBestGraphqlDisplay(ci);
      const cVid = pickBestVideoFromNode(ci);
      if (cVid) {
        carouselItems.push({
          id: `${code || pk}_${idx}`,
          kind: 'video',
          url: cVid.url,
          width: cVid.width,
          height: cVid.height,
        });
      } else if (cImg) {
        carouselItems.push({
          id: `${code || pk}_${idx}`,
          kind: 'image',
          url: cImg.url,
          width: cImg.width,
          height: cImg.height,
        });
      }
    });
  }

  return {
    key: code || pk!,
    username,
    userId,
    takenAt,
    caption,
    isStory,
    isReel,
    isCarousel: carouselItems.length > 0,
    hasAudio,
    imageUrl: image?.url,
    videoUrl: video?.url,
    audioUrl,
    hdProfilePicUrl,
    carouselItems,
    updatedAt: Date.now(),
  };
}

function parseDmItem(item: JsonRecord, threadId: string, source: 'api' | 'websocket'): VaultMessage | null {
  const messageId = asString(item.item_id) || asString(item.id);
  const userIdRaw = item.user_id ?? item.sender_id;
  const senderId =
    asString(userIdRaw) || (typeof userIdRaw === 'number' ? String(userIdRaw) : 'unknown');
  if (!messageId || !threadId) return null;

  const timestamp = toEpochMs(item.timestamp) || Date.now();
  const itemType = asString(item.item_type) || 'unknown';
  let type: VaultMessage['type'] = 'unknown';
  let text = asString(item.text);
  let mediaUrl: string | undefined;

  if (itemType === 'text' || text) {
    type = 'text';
  }
  if (itemType === 'media') {
    const media = asRecord(item.media);
    const vid = pickBestVideo(media?.video_versions);
    const img = pickBestCandidate(media?.image_versions2);
    if (vid) {
      type = 'video';
      mediaUrl = vid.url;
    } else if (img) {
      type = 'image';
      mediaUrl = img.url;
    }
  } else if (itemType === 'voice_media') {
    type = 'voice';
    const vm = asRecord(item.voice_media);
    const media = asRecord(vm?.media);
    const audio = asRecord(media?.audio);
    mediaUrl = asString(audio?.audio_src);
  } else if (itemType === 'clip' || itemType === 'reel_share') {
    type = 'reel_share';
    const clip = asRecord(item.clip);
    const cMedia = asRecord(clip?.clip);
    const rs = asRecord(item.reel_share);
    text = text || asString(rs?.text);
    const media = asRecord(cMedia || rs?.media);
    mediaUrl = pickBestVideo(media?.video_versions)?.url || pickBestCandidate(media?.image_versions2)?.url;
  } else if (itemType === 'story_share' || itemType === 'story_reply') {
    type = 'story_reply';
    const sr = asRecord(item.story_share);
    text = text || asString(sr?.message) || asString(sr?.text);
  } else if (itemType === 'link') {
    type = 'link';
    const link = asRecord(item.link);
    text = text || asString(link?.text);
  }

  return {
    messageId,
    threadId,
    senderId,
    timestamp,
    type,
    text,
    mediaUrl,
    source,
  };
}

export function harvestJsonPayload(url: string, jsonText: string): void {
  if (!jsonText || jsonText.length < 20 || jsonText.length > 5_000_000) return;
  const cleanedText = jsonText.replace(/^\s*for\s*\(\s*;\s*;\s*\)\s*;\s*/, '').trim();
  let root: unknown;
  try {
    root = JSON.parse(cleanedText);
  } catch {
    return;
  }

  try {
    const mediaMap = new Map<string, MediaMeta>();
    const dmBatch: VaultMessage[] = [];
    const deletedByThread = new Map<string, string[]>();
    const storyHintMap = new Map<string, StoryHistoryEntry>();
    const seenProfileKeys = new Set<string>();
    const seenDmIds = new Set<string>();

    const queue: Array<{
      node: unknown;
      threadId?: string;
      reelUser?: { username?: string; userId?: string };
      inStoryReel?: boolean;
      inHighlightReel?: boolean;
      depth: number;
    }> = [
      { node: root, depth: 0 },
    ];
    let qi = 0;
    let visited = 0;

    while (qi < queue.length && visited < 1200) {
      const current = queue[qi++]!;
      visited += 1;
      if (current.depth > 14) continue;

      if (Array.isArray(current.node)) {
        for (const item of current.node) {
          if (item && typeof item === 'object') {
            queue.push({
              node: item,
              threadId: current.threadId,
              reelUser: current.reelUser,
              inStoryReel: current.inStoryReel,
              inHighlightReel: current.inHighlightReel,
              depth: current.depth + 1,
            });
          }
        }
        continue;
      }

      const rec = asRecord(current.node);
      if (!rec) continue;

      // Active profile hint (viewer object or accounts/edit — NEVER match list_reel_media_viewer!)
      if (rec.username && (rec.hd_profile_pic_versions || rec.hd_profile_pic_url_info || rec.profile_pic_url_hd || rec.profile_pic_url)) {
        const uname = asString(rec.username);
        const pfp = pickBestProfilePic(rec);
        if (uname && pfp && !seenProfileKeys.has(`pfp_${uname}`)) {
          seenProfileKeys.add(`pfp_${uname}`);
          const pKey = `profile_${uname.toLowerCase()}`;
          if (!mediaMap.has(pKey)) {
            mediaMap.set(pKey, {
              key: pKey,
              username: uname.toLowerCase(),
              hdProfilePicUrl: pfp,
              carouselItems: [],
              updatedAt: Date.now(),
            });
          }
          if (/\/accounts\/(?:edit|current_user)/i.test(url) || rec.is_viewer === true) {
            emitMainToIso({
              kind: 'active_profile_hint',
              userId:
                asString(rec.pk) ||
                (typeof rec.pk === 'number' ? String(rec.pk) : undefined) ||
                asString(rec.id),
              username: uname,
              fullName: asString(rec.full_name),
              avatarUrl: pfp,
            });
          }
        }
      }

      // Parse story viewer lists (tracks first-detected watch timestamp & has_liked/unlike state!)
      const isViewerUrl = /list_reel_media_viewer|story.*viewer/i.test(url);
      const viewersObj = asRecord(rec.viewers);
      const hasViewersEdgeList = Array.isArray(viewersObj?.edges);
      if (isViewerUrl || Array.isArray(rec.viewers) || hasViewersEdgeList) {
        const rawList = Array.isArray(rec.viewers)
          ? rec.viewers
          : isViewerUrl && Array.isArray(rec.users)
            ? rec.users
            : null;
        const edgeList = !rawList && hasViewersEdgeList ? (viewersObj!.edges as unknown[]) : null;
        const list = rawList || edgeList;
        const storyIdMatch = url.match(/\/media\/([0-9_]+)\/list_reel_media_viewer/i);
        const rawRecMediaId =
          asString(rec.media_id) ||
          (typeof rec.media_id === 'number' ? String(rec.media_id) : undefined);
        const rawRecPk =
          asString(rec.pk) || (typeof rec.pk === 'number' ? String(rec.pk) : undefined);
        const sid =
          storyIdMatch?.[1]?.split('_')[0] ||
          rawRecMediaId?.split('_')[0] ||
          asString(rec.id)?.split('_')[0] ||
          rawRecPk?.split('_')[0];
        if (list && sid) {
          const viewers: Omit<StoryViewerRecord, 'key' | 'firstDetectedAt' | 'lastDetectedAt'>[] = [];
          list.forEach((entry, idx) => {
            const eRec = asRecord(entry);
            const uRec = asRecord(eRec?.node) || eRec;
            const userObj = asRecord(uRec?.user) || uRec;
            const vId =
              asString(userObj?.pk) ||
              (typeof userObj?.pk === 'number' ? String(userObj.pk) : undefined) ||
              asString(userObj?.id);
            const uname = asString(userObj?.username);
            if (!vId || !uname) return;
            const rawHasLiked =
              typeof eRec?.has_liked === 'boolean'
                ? eRec.has_liked
                : typeof uRec?.has_liked === 'boolean'
                  ? uRec.has_liked
                  : typeof userObj?.has_liked === 'boolean'
                    ? userObj.has_liked
                    : typeof eRec?.has_liked_story === 'boolean'
                      ? eRec.has_liked_story
                      : typeof uRec?.has_liked_story === 'boolean'
                        ? uRec.has_liked_story
                        : undefined;
            const reactedHeart =
              eRec?.reaction_type === 'like' || uRec?.reaction_type === 'like';
            const likedExplicit = typeof rawHasLiked === 'boolean' || reactedHeart;
            viewers.push({
              storyId: sid,
              viewerId: vId,
              username: uname,
              fullName: asString(userObj?.full_name),
              avatarUrl: asString(userObj?.profile_pic_url),
              liked: reactedHeart ? true : Boolean(rawHasLiked),
              likedExplicit,
              viewOrder: idx + 1,
            });
          });
          if (viewers.length > 0) {
            emitMainToIso({ kind: 'story_viewers', storyId: sid, viewers });
          }
        }
      }

      // Track current thread context
      const threadId =
        asString(rec.thread_id) ||
        asString(rec.thread_v2_id) ||
        current.threadId;

      // Parse DM items
      if (threadId && Array.isArray(rec.items) && /direct/i.test(url)) {
        for (const rawItem of rec.items) {
          const itemRec = asRecord(rawItem);
          if (!itemRec) continue;
          const parsed = parseDmItem(itemRec, threadId, 'api');
          if (parsed && !seenDmIds.has(parsed.messageId)) {
            seenDmIds.add(parsed.messageId);
            dmBatch.push(parsed);
          }
        }
      }

      // Parse single DM item
      if (threadId && rec.item_id && rec.item_type) {
        const parsed = parseDmItem(rec, threadId, 'api');
        if (parsed && !seenDmIds.has(parsed.messageId)) {
          seenDmIds.add(parsed.messageId);
          dmBatch.push(parsed);
        }
      }

      // Detect unsend/remove events
      if (threadId && (rec.op === 'remove' || rec.action === 'unsend' || rec.action === 'delete')) {
        const removedId = asString(rec.item_id) || asString(rec.message_id);
        if (removedId) {
          const arr = deletedByThread.get(threadId) ?? [];
          arr.push(removedId);
          deletedByThread.set(threadId, arr);
        }
      }

      // Track parent reel owner context (IG omits item.user inside reels_media/tray items[])
      const recUser = asRecord(rec.user) || asRecord(rec.owner);
      const isHighlightContainer =
        (typeof rec.id === 'string' && rec.id.startsWith('highlight:')) ||
        rec.reel_type === 'highlight_reel';
      const nextInHighlightReel = current.inHighlightReel || isHighlightContainer;
      const isUserStoryContainer =
        !nextInHighlightReel &&
        Array.isArray(rec.items) &&
        !/direct/i.test(url) &&
        (rec.reel_type === 'user_reel' ||
          rec.__typename === 'XDTReelDict' ||
          rec.can_reply !== undefined ||
          rec.latest_reel_media !== undefined ||
          rec.expiring_at !== undefined ||
          rec.seen !== undefined ||
          /reels_media|reels_tray|\/story\//i.test(url));
      const nextInStoryReel = !nextInHighlightReel && (current.inStoryReel || isUserStoryContainer);
      const nextReelUser =
        recUser && (asString(recUser.username) || recUser.pk || recUser.id) && Array.isArray(rec.items)
          ? {
              username: asString(recUser.username) || current.reelUser?.username,
              userId:
                asString(recUser.pk) ||
                (typeof recUser.pk === 'number' ? String(recUser.pk) : undefined) ||
                asString(recUser.id) ||
                (typeof recUser.id === 'number' ? String(recUser.id) : undefined) ||
                current.reelUser?.userId,
            }
          : current.reelUser;

      // Parse media metadata (posts, reels, carousels, stories) — merge richer fields if key repeats
      const media = parseMediaNode(rec);
      if (media) {
        if (nextInStoryReel && !nextInHighlightReel) media.isStory = true;
        if (!media.username && nextReelUser?.username) media.username = nextReelUser.username;
        if (!media.userId && nextReelUser?.userId) media.userId = nextReelUser.userId;

        const prevMedia = mediaMap.get(media.key);
        const mergedMedia: MediaMeta = prevMedia
          ? {
              ...prevMedia,
              ...media,
              username: media.username || prevMedia.username,
              userId: media.userId || prevMedia.userId,
              takenAt: media.takenAt || prevMedia.takenAt,
              caption: media.caption || prevMedia.caption,
              isStory: Boolean(media.isStory || prevMedia.isStory),
              isReel: Boolean(media.isReel || prevMedia.isReel),
              isCarousel: Boolean(media.isCarousel || prevMedia.isCarousel),
              hasAudio: Boolean(media.hasAudio || prevMedia.hasAudio),
              imageUrl: media.imageUrl || prevMedia.imageUrl,
              videoUrl: media.videoUrl || prevMedia.videoUrl,
              audioUrl: media.audioUrl || prevMedia.audioUrl,
              hdProfilePicUrl: media.hdProfilePicUrl || prevMedia.hdProfilePicUrl,
              carouselItems:
                media.carouselItems.length > 0 ? media.carouselItems : prevMedia.carouselItems,
              updatedAt: media.updatedAt,
            }
          : media;
        mediaMap.set(media.key, mergedMedia);

        if (mergedMedia.isStory && mergedMedia.username) {
          const hasMusic = hasStoryMusicSticker(rec);
          const isRealVideo = rec.media_type === 2;
          const prevHint = storyHintMap.get(mergedMedia.key);
          const nextMediaType: StoryHistoryEntry['mediaType'] =
            !isRealVideo && hasMusic && mergedMedia.videoUrl
              ? 'music_photo'
              : mergedMedia.videoUrl
                ? 'video'
                : 'image';
          storyHintMap.set(mergedMedia.key, {
            id: mergedMedia.key,
            username: mergedMedia.username,
            userId: mergedMedia.userId,
            mediaType:
              prevHint?.mediaType === 'video' && nextMediaType === 'image'
                ? 'video'
                : nextMediaType,
            thumbnailUrl: mergedMedia.imageUrl || prevHint?.thumbnailUrl,
            viewedAt: prevHint?.viewedAt ?? Date.now(),
            takenAt: mergedMedia.takenAt || prevHint?.takenAt,
            storyUrl: `https://www.instagram.com/stories/${mergedMedia.username}/${mergedMedia.key}/`,
          });
        }
      }

      for (const val of Object.values(rec)) {
        if (val && typeof val === 'object') {
          queue.push({
            node: val,
            threadId,
            reelUser: nextReelUser,
            inStoryReel: nextInStoryReel,
            inHighlightReel: nextInHighlightReel,
            depth: current.depth + 1,
          });
        }
      }
    }

    const mediaBatch = Array.from(mediaMap.values());
    const storyHints = Array.from(storyHintMap.values());
    if (mediaBatch.length > 0) {
      emitMainToIso({ kind: 'media_meta', items: mediaBatch.slice(0, 80) });
    }
    if (dmBatch.length > 0) {
      emitMainToIso({ kind: 'dm_messages', messages: dmBatch.slice(0, 120) });
    }
    for (const [tid, ids] of deletedByThread.entries()) {
      emitMainToIso({ kind: 'dm_deleted', threadId: tid, messageIds: ids, at: Date.now() });
    }
    for (const story of storyHints.slice(0, 10)) {
      emitMainToIso({ kind: 'story_seen_attempt', story });
    }
  } catch {
    // Passive harvesting must never throw into host requests
  }
}

export function harvestWebSocketIncoming(text: string): void {
  if (!text || text.length < 16) return;

  // Quick check to avoid heavy parsing on irrelevant binary keepalives
  if (
    !text.includes('item_id') &&
    !text.includes('thread_id') &&
    !text.includes('remove') &&
    !text.includes('unsend') &&
    !text.includes('delete')
  ) {
    return;
  }

  // Extract embedded JSON objects from MQTT/Lightspeed binary frames
  const jsonStart = text.indexOf('{');
  const jsonEnd = text.lastIndexOf('}');
  if (jsonStart >= 0 && jsonEnd > jsonStart) {
    const slice = text.slice(jsonStart, jsonEnd + 1);
    try {
      const parsed = JSON.parse(slice) as JsonRecord;
      // Check for unsend signals
      if (looksLikeUnsendPayload(slice)) {
        const threadMatch = slice.match(/"thread_id"\s*:\s*"?(\d{6,})"?/);
        const itemMatch = slice.match(/"(?:item_id|message_id)"\s*:\s*"?([A-Za-z0-9_-]{8,})"?/);
        if (threadMatch?.[1] && itemMatch?.[1]) {
          emitMainToIso({
            kind: 'dm_deleted',
            threadId: threadMatch[1],
            messageIds: [itemMatch[1]],
            at: Date.now(),
          });
        }
      }
      // Check for direct message push
      const tid = asString(parsed.thread_id) || slice.match(/"thread_id"\s*:\s*"?(\d{6,})"?/)?.[1];
      if (tid) {
        const item = parseDmItem(parsed, tid, 'websocket');
        if (item) {
          emitMainToIso({ kind: 'dm_messages', messages: [item] });
        }
      }
    } catch {
      // Binary frame had non-JSON braces; ignore safely
    }
  }
}
