# Changelog

All notable changes to **Nista** are documented in this file.

## [1.1.1] — 2026-12-30

Focused reliability release adding **YouTube-style Background Reel Playback**, **strict per-account Auto-Save isolation** (retiring legacy global lists & unscoped statuses), **next-day boot / folder-permission recovery**, and **5-worker audit hardening** across Ghost Mode, Harvester, modals, uploads, and Vault storage.

### Background Reel Playback (Desktop)
- **YouTube-style background audio/video playback** — Reels, Home feed videos, and Profile videos keep playing seamlessly when switching browser tabs, minimizing, or `Alt+Tab`-bing to another desktop app (default ON under **Settings → `[APPEARANCE]` → Background Reel Playback**)
- **DM-safe pause shield** (`src/shared/background-play.ts` + `MAIN`-world `HTMLMediaElement.prototype.pause` guard + `120ms` `visibilitychange` resume safety net) — leaves `document.visibilitychange` and `document.visibilityState` completely native so Instagram Lightspeed/Comet DM sync stays intact
- **Smart exclusions & clean exits** — excludes `/stories/`, `/direct/`, and `/accounts/`; respects manual in-tab Pause/Space, tab close (`beforeunload`/`pagehide`), detached/ended videos, and Home exit from `/reels/` (`data-nista-allow-pause`)

### Auto-Save Stories & Strict Account Isolation
- **Retires legacy global `autoSaveStoryUsers` list** on the first scoped per-account write and stops falling back to it once any account has a scoped list, preventing old pre-isolation entries from bleeding across switched accounts
- **Strict `getAutoSaveStatus()` lookup** across Settings, Vault, Profile Download Modal, Popup, and toggle toasts; prunes stale unscoped status keys once `ownerUserId:username` entries are written
- **Next-day restart recovery & 1-click folder `Allow`** — detects Chromium's post-restart `'prompt'` permission reset, checks stories on browser startup/IG tab load/wake, retries stale overnight GraphQL tokens (HTTP 200 `{ errors }` / `{ data: null }`), fixes a cross-user HTML story leak in `collectStoryNodesDeep`, and prevents misleading toggle toasts on errors or missing folder permission

### Ghost Mode, Harvester, UI & Upload Polish
- **Ghost Mode & Harvester hardening** — URL-encoded `FormData` capture, `text/javascript`/`for (;;);`/NDJSON/JSON/batch GraphQL support, `video_resources`/`playable_url*` extraction, Relay `viewers.edges`, normalized `storyId` dedupe, `ownerUserId` on initial viewer inserts, and orphan media blob cleanup
- **Modal & theme polish** — `Escape` close & busy locks across Story Studio, Profile Download, Schedule DM, Download Menu, and Lightbox; 2-click confirm cache/log resets in Settings & Vault; `?` tooltip clipping fix; light-theme & volume-capsule contrast polish

---

## [1.1.0] — 2026-12-29

Major upgrade focused on the **standalone 2-column Nista Vault Command Center**, **0 ms Screen-Share Blur Mode**, **silent MP4 Auto-Save Stories**, **ironclad Story looping & single progress bar**, **single-folder bulk downloads**, and **2026 Instagram Web Create Post** support.

### Standalone Nista Vault Command Center (A–Z Rebuild)
- **2-column standalone app shell** with left rail navigation, live count badges, Account Scope switcher (`@active` vs `All Accounts`), live cache meter, and responsive layout across all 5 themes
- **Overview Dashboard** with clickable KPI cards, **Critical Highlights** alerts (unsent DMs today, story unlikes, auto-save errors), **Chats with Deleted DMs**, **Top Repeat Story Viewers**, and live **Auto-Save Status**
- **Deleted DMs grouped by chat** with thread filter pills (`@sender` / `Chat #id`, unsent & media counts), `All / Today / Text / Media` filters, inline `Copy`, `Open Chat`, and single-item delete
- **Story Viewers Timeline + Repeat Viewers Leaderboard** ranked by stories seen, likes, and unlikes
- **Multi-select everywhere** — checkboxes, `Select All`, and sticky action bar showing `X selected of Y` with `Copy`, `JSON`, `CSV`, `Delete (X)`, and `Clear`
- **Preferences & Storage Inspector** — memorized last tab & account scope, live Vault toggles, IndexedDB v6 stats (`DM Messages`, `Media Blobs`, `Scheduled`, `Saved Records`), `Clear Media Cache`, RFC-4180 **CSV export**, full **JSON Backup**, and validated **JSON Import** (non-destructive merge)

### Silent MP4 Auto-Save Stories & Structured Folder Hierarchy
- **Per-account Auto-Save tracking & privacy cache** (`autoSaveStoryUsersByAccount` + account-scoped user cache keyed by `ds_user_id`, with HttpOnly-safe `NISTA_GET_ACTIVE_USER_ID` lookup via `chrome.cookies`) — switching Instagram accounts isolates tracked lists, privacy checks, and status lines completely
- **Self-healing GraphQL `doc_id` learner & stale-token recovery** (captures live `POST /api/graphql` form/JSON/batch & `GET /graphql/query` story queries including `text/javascript`/`for (;;);`/NDJSON responses, strips stale overnight tokens including `fb_dtsg`/`lsd`/`jazoest`/`__rev`/`__spin_t`/`__hsi`/`__s` on HTTP 200 `{ errors }` or `{ data: null }`, rejects mutations & highlights, supports IG 2026 `reel_media`/`reels` map/`pk_id`/Relay `{ node }` shapes)
- **Next-day restart recovery & 1-click folder permission regrant** — detects Chromium's post-restart `'prompt'` folder permission reset, shows live status (`active`, `needs_permission`, `today` count, exact per-account error) in **Settings**, **Vault Overview**, **Profile Download Modal**, **Popup**, and an inline toast banner with a **1-click `Allow`** button; never displays misleading `"no unsaved live stories"` toasts when permission or fetch errors occur
- **Unified background ledger** with `chrome.alarms` 10-minute polling, browser-startup & IG-open force-checks, `x-ig-www-claim` sync, parent `reelUser` / `inStoryReel` (excluding highlights) harvest inheritance, and step-level diagnostics (no silent `HTTP 404`/`500` or login-redirect swallowing)
- **Always saves video Stories as real `.mp4`** — `media_type === 2` videos are never downgraded to `.jpg` thumbnails (`guessExtension` enforces kind-matched extensions); added `video_resources`, `video_url`, and `playable_url` fallbacks; defaulted `preferPhotoForMusicStories` to `false`
- **Single-Folder Bulk Downloader & Silent Auto-Save** — File System Access API (`showDirectoryPicker`, remembered handle in `nista_fs_handles`) writes multi-story Auto-Save batches silently file-by-file (falling back to ZIP only when no folder is chosen) and organizes media under:
  `Nista/Stories/@user/AutoSaved/`, `Nista/Highlights/@user/<Title>/`, `Nista/Posts/@user/Single/`, `Nista/Posts/@user/Carousels/<date>_<code>/`, `Nista/Reels/@user/`, `Nista/Profiles/@user/`, and `Nista/Pinned/@user/`
- Added **Download Folder** (`CHOOSE` / `ALLOW` / `CHANGE` / `RESET`) control in **Settings → Downloads**, `Pick folder` in the Profile Download Modal, and inline 2-click confirm clears across **Settings** and **Vault**

### Reliability, Ghost Mode & UI Polish (Audit Pass)
- **Ghost Mode & Harvester hardening** — URL-encoded `FormData` body capture (fixing `+`/`&`/`=`/`%` corruption), `x-fb-friendly-name`/`x-fb-lsd` header enrichment, `for (;;);` XSSI stripping, `mediaMap`/`storyHintMap` merge preservation, Relay `viewers.edges` support, `ownerUserId` on initial viewer inserts, normalized `storyId` dedupe in IndexedDB, orphan media blob cleanup on delete, and partitioned `ds_user_id` cookie fallback
- **Modal, Sidebar & Theme polish** — `Escape` close & busy locks across **Story Studio**, **Profile Download**, **Schedule DM**, **Download Menu**, and **Lightbox**; `Create Post` submenu `aria-label` + delayed `Reel` fallback; fixed `?` tooltip edge clipping, `cream-white` popup idle & active blur contrast, bright-frame volume capsule readability, `videoControlsEnabled` re-enable reset, and `reel-loop-guard` URL query keying
- **2026 Instagram Web `Create Post` & `Schedule DM` reliability** — handles `status === 'fail'` on direct publish/schedule requests, POST fallback on highlight fetches, and avoids double-submit races

### Story Looping, Single Progress Bar & Stable Carousel Video Bar
- **Ironclad Story looping across every slide** — `MAIN`-world `HTMLMediaElement.prototype.loop` lock, capture-phase `ended` suppression, fast `50ms`/`60ms` rewind guards across all story `<video>` elements (works on 2nd/3rd slides and after clicking Like), scrub-safe dragging guard, and one-shot native `Pause` on pure photo stories
- **Single Story progress bar** — hides Instagram's thin native Story progress line (`data-nista-story-progress="1"`) while Nista's draggable top seek bar is active at `r.top + 10px`
- **Stable Home/Profile carousel video bar** — `pickBestHoveredVideo()` scores playing/topmost/centered videos over hidden paused `0:00`/`0:30` music `<video>` elements and anchors the bar cleanly to the bottom edge of the post card

### 0 ms Screen-Share Blur Mode & 2026 Create Post
- **0 ms anti-flash `prepaint.js`** (`runAt: 'document_start'`) applies theme, Blur Mode, chat blur, and blur density immediately from `localStorage` before Instagram paints a single frame
- **Auto-Blur on Screen Share** (default ON) via `tabCapture` API, `MAIN`-world `navigator.mediaDevices.getDisplayMedia` hook, and `beforeprint`
- **Cleaner sidebar UI** — removed the floating top-right Blur pill; pinned a prominent coral **`Blur Mode ON/OFF`** button at the bottom of the left rail (`Alt+Shift+B`)
- **2026 Instagram Web `Create Post` fix** — locates Instagram's new `Create new > Post` sidebar link (`svg[aria-label="Post"]`) so creating Photos, Carousels, and Reels works cleanly even while Instagram's duplicate sidebar is hidden

---

## [1.0.0] — 2026-12-28

First major open-source release of **Nista — Instagram Privacy & Power Suite** for Chrome, Brave, Edge, Arc, and Vivaldi (Manifest V3).

### Ghost Mode & Privacy
- Dual-layer Ghost Shield (`MAIN`-world `document_start` hooks + session `declarativeNetRequest` rules)
- Anonymous Story viewing with per-story one-shot **Eye** override (resets automatically on the next story)
- Auto-view registration on outgoing Story Like (prevents anomalous liked-without-viewing state)
- Anonymous DM reading with auto-mark-read on reply, manual **Mark Seen**, and per-chat allowlist
- Outgoing Typing Status blocking across HTTP & WebSocket/MQTT
- Pause Reels Watch History & telemetry blocking without breaking Instagram SPA navigation
- Anonymous Live stream heartbeat blocking
- Strict Lock Mode & live Diagnostics panel (hook health, blocked counters, sanitized export)

### Anti-Delete DM Vault & Per-Account Analytics
- Captures incoming & outgoing DMs locally in IndexedDB v6 (`nista_vault`) with optional local media blob cache
- Flags unsent messages inline in DMs and inside the **Vault** drawer with exact `Sent` & `Unsent` timestamps
- **Story Viewers** timeline with `#viewOrder`, `First seen`, `Last seen`, `Liked` / `Unliked` tracking, per-story selector pills, and configurable Time Zone (`Auto (Device Local)` default, including `Asia/Kolkata`)
- Per-account isolation (`This Account` / `All Accounts` scope chips) across Pinned, Deleted DMs, Story Viewers, Ghost History, and Downloads
- Confirmed-only **Downloads** logging (`chrome.downloads.onChanged` — cancelled/interrupted downloads are excluded) with file size & **Auto-saved stories** per-account counter
- Clean `?` hover tooltips replacing verbose UI captions

### Scheduled DMs (`/schedule`) & Story Studio
- Type `/schedule` inside any DM chat (or click the bare **Clock** icon inline beside Call/Video/Info) to schedule messages via persistent `chrome.alarms`
- Ghost-safe direct delivery (`POST /api/v1/direct_v2/threads/broadcast/text/`) — zero typing status and zero read receipts, with `ownerUserId` account-mismatch safety
- 3-column **Publish Stories Studio** (`Add Story` inline with Stories tray using real-time `requestAnimationFrame` scroll tracking, plus top-aligned fallback when 0 stories exist): multi-file queue, gradient backdrop, draggable text caption, Link/Location stickers, Close Friends toggle, video scrub/mute, Export `1080×1920`, direct browser photo upload, and persistent Story scheduling

### Max-Quality Downloads, Carousels & Direct CDN Links
- Always selects maximum uploaded resolution across `image_versions2.candidates`, `video_versions`, GraphQL `display_resources`/`edge_sidecar_to_children`, `hd_profile_pic_versions`, and `srcset` (`pickBestSrcset`)
- Lossless PNG Story video frame capture and `0.98` quality Story Studio export
- Redesigned native Instagram-style **Profile Download Modal** with instant DOM-seeded stats, `Posts` / `Reels` / `Stories` / `Highlights` tabs, multi-select checkboxes, **`ZIP file` vs `Separate files`** toggle, **`Auto-save stories`** pill toggle, and **full carousel expansion** with zero-padded naming (`Posts/{date}_{code}/{user}_{date}_{code}_01.jpg`, `_02.jpg`, …)
- Resilient Highlights/Feed fallback (DOM + inline JSON + HTML) eliminating HTTP 404 errors on newer Instagram Web sessions
- 3-tier **Open in New Tab** CDN resolver (Tier 0 exact `media_meta` → Tier 1 strict `MAIN`-world React Fiber → Tier 2 `storyOnly` cache → Tier 3 `/media/{id}/info/` + `/feed/user/{id}/story/` + real `www-claim-v2` header) eliminating `HTTP 500` and wrong-reel mismatches

### Media Controls, Navigation, Themes & Multi-Account Switcher
- Top-level `#nista-media-portal` fixed overlay eliminating Instagram click-capture issues
- Inset hover seek bar inside **Reels** & **Stories** top edge (keeping IG's native Reel sound button intact)
- Bottom hover bar on **Home / Profile** feed videos with instant `pointerdown` Play/Pause, native Fullscreen, bare speaker icon, and frosted translucent vertical volume slider (mouse wheel `±5%`, sticky session volume)
- Bare Story hover icons (`Eye`, `Image` PNG frame, `Pin`, `Fullscreen`, `Open Tab`, `Download`) with background URL prefetch
- Hover-expandable single left sidebar (`64px → 228px`) with `Add Story` → `Profile` → `Home` → `Reels` → … order, hiding duplicate Instagram sidebars cleanly and removing the `/direct/` left gap
- Resilient **Multi-Account Switcher** (AES-GCM encrypted local cookie store, `__Host-` / `partitionKey` / `sameSite` handling, post-switch verification, automatic rollback on expired sessions, 2s grace window)
- **5 themes** (**Royal Dark**, **Royal Black AMOLED**, **Cream White**, **Coral Light**, **Coral Dark**), toolbar popup presets (**Basic** / **Recommended** / **Advanced**), auto-dimmed toolbar icon outside Instagram, **Reel Loop Guard**, and compact click-to-copy dates

### Screen-Share Blur Mode & Anonymous Stats
- Pinned **Blur Mode** toggle in the left sidebar (`Alt+Shift+B`)
- Blurs DMs, open chats, and search names by default (`panicBlurChats: true`) — hovering temporarily unblurs only that item
- Adjustable **Blur Density** slider (`4px–30px`)
- **Auto-Blur on Screenshot** (`PrintScreen`, `Win+Shift+S`, `Ctrl+Shift+S`, `Cmd+Shift+3/4/5`) and **Auto-Blur on Screensaver / OS Lock** (`chrome.idle`)
- GitHub Releases download count badge + optional privacy-first anonymous active-user heartbeat (`src/shared/telemetry.ts` + `supabase/nista_telemetry.sql`)
