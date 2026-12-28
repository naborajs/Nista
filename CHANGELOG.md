# Changelog

All notable changes to **Nista** are documented in this file.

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
- Pinned **Blur Mode** toggle in the left sidebar (`Alt+Shift+B`) with floating **`Turn off blur mode`** + **`⚙`** gear shortcut bar
- Blurs DMs, open chats, and search names by default (`panicBlurChats: true`) — hovering temporarily unblurs only that item
- Adjustable **Blur Density** slider (`4px–30px`)
- **Auto-Blur on Screenshot** (`PrintScreen`, `Win+Shift+S`, `Ctrl+Shift+S`, `Cmd+Shift+3/4/5`) and **Auto-Blur on Screensaver / OS Lock** (`chrome.idle`)
- GitHub Releases download count badge + optional privacy-first anonymous active-user heartbeat (`src/shared/telemetry.ts` + `supabase/nista_telemetry.sql`)
