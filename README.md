<div align="center">

<img src="public/icons/icon-128.png" width="96" height="96" alt="Nista Logo" />

# Nista

### Open-Source Ghost Mode, Anti-Delete DM Vault, Scheduled DMs, Story Studio & Max-Quality Media Suite for Instagram Web

**Built for Chrome, Brave, Edge, Arc, and Vivaldi (Manifest V3). 100% local-first. Zero servers. Zero tracking. \$0 forever.**

<p>
  <a href="https://github.com/naborajs/Nista/releases/latest"><img src="https://img.shields.io/github/v/release/naborajs/Nista?style=flat-square&color=ff4f64&label=release" alt="Latest Release" /></a>
  <a href="https://github.com/naborajs/Nista/releases"><img src="https://img.shields.io/github/downloads/naborajs/Nista/total?style=flat-square&color=10b981&label=downloads" alt="Total Downloads" /></a>
  <a href="https://github.com/naborajs/Nista/actions/workflows/ci.yml"><img src="https://img.shields.io/github/actions/workflow/status/naborajs/Nista/ci.yml?branch=main&style=flat-square&label=CI" alt="CI Status" /></a>
  <a href="LICENSE"><img src="https://img.shields.io/github/license/naborajs/Nista?style=flat-square&color=2a373a" alt="MIT License" /></a>
  <a href="https://github.com/naborajs/Nista/stargazers"><img src="https://img.shields.io/github/stars/naborajs/Nista?style=flat-square&color=111113" alt="GitHub Stars" /></a>
  <img src="https://img.shields.io/badge/Manifest-V3-0095f6?style=flat-square" alt="Manifest V3" />
</p>

<p>
  <a href="https://github.com/naborajs/Nista/releases/latest"><strong>⬇ Direct Download (v1.0.0 .zip)</strong></a> ·
  <a href="#quick-install-chrome--brave--edge">30-Second Setup</a> ·
  <a href="#features">Features</a> ·
  <a href="#blur-mode--screen-share-privacy">Blur Mode</a> ·
  <a href="#privacy--permissions">Privacy</a> ·
  <a href="#faq">FAQ</a>
</p>

</div>

---

## Why Nista?

Most Instagram browser extensions are closed-source, lock downloads behind paywalls, or break Instagram's chat and profile pages with sloppy network blocking.

**Nista** brings mobile-mod power features to desktop Chromium browsers — cleanly, locally, and openly:

- **Anonymous Story Viewer & Ghost DMs** with dual-layer protection (`MAIN`-world hooks + session `declarativeNetRequest`)
- **Anti-Delete DM Vault** that keeps unsent messages and media readable locally in IndexedDB
- **Ghost-Safe `/schedule` DMs** right inside Instagram chat — no typing indicator, no read receipt
- **Publish & Schedule Stories** directly from Chrome/Brave with a 3-column 9:16 Story Studio
- **Max-Quality Downloads & Full Carousel Expansion** (original resolution, lossless PNG video frames, ZIP or separate files)
- **Native-feeling UI** with 5 themes (including AMOLED Black & Coral), hover-expandable single sidebar, translucent volume slider, and resilient multi-account switching

> **Zero backend servers. Zero analytics. Zero ads. Zero spam bots.** Everything stays inside your browser.

---

## Quick Install (Chrome / Brave / Edge)

### Option A — Download Ready-Made Release (Recommended)

1. Download the latest **`nista-*-chrome.zip`** from [**Releases**](https://github.com/naborajs/Nista/releases/latest).
2. Extract the zip to a permanent folder (e.g., `C:\Extensions\Nista`).
3. Open `chrome://extensions` (or `brave://extensions` / `edge://extensions`).
4. Turn off any other Instagram sidebar/ghost extension so controls don't overlap.
5. Enable **Developer mode** (top right).
6. Click **Load unpacked** and select the extracted folder (the one containing `manifest.json`).
7. Open [instagram.com](https://www.instagram.com/) and hard-refresh (`Ctrl + Shift + R` / `Cmd + Shift + R`).

### Option B — Build From Source

```bash
git clone https://github.com/naborajs/Nista.git
cd Nista
npm install
npm run build
```

Then load **`.output/chrome-mv3`** via **Developer mode → Load unpacked**.

---

## Features

### Ghost Mode & Privacy Shield

- **View Stories Anonymously** — blocks Story seen beacons across `fetch`, `XHR`, `sendBeacon`, and DNR rules. A per-story **Eye** button lets you send a one-shot view for *only* the current story (automatically resets to Ghost on the next story).
- **Auto-View on Story Like** — liking a story automatically registers your view so you never appear in someone's likes without showing as a viewer.
- **Anonymous DM Reading** — blocks HTTP and WebSocket/MQTT read receipts, with optional **Auto-Mark Read on Reply**, one-click **Mark Seen**, and per-chat allowlist.
- **Disable Typing Status** — suppresses outgoing typing indicators across REST, GraphQL, and WebSocket frames.
- **Pause Reels Watch History** — blocks watch-time and telemetry beacons without breaking Instagram SPA navigation or Relay queries.
- **Anonymous Live Viewing** — blocks explicit Live heartbeat/join signals.
- **Strict Lock Mode & Live Diagnostics** — real-time hook health (`fetch`, `XHR`, `sendBeacon`, `WebSocket`, `DNR`), blocked counters, and sanitized snapshot export.

### Scheduled DMs (`/schedule`)

- Type **`/schedule`** inside any DM chat (`/direct/t/...`) and press `Enter` or `Space` — or click the bare **Clock** icon docked inline next to Call / Video / Info.
- Choose quick presets (`+5 min`, `+30 min`, `+1 hour`, `Tomorrow 9 AM`) or any exact date/time.
- Persists in IndexedDB v6 (`scheduled_dms`) and delivers via `chrome.alarms` directly through Instagram's API — **zero typing indicator and zero read receipt**.
- Account-scoped safety: if you switch accounts before delivery time, Nista pauses the message safely until the original account is active.

### Story Studio (Publish & Schedule Stories From Desktop)

- Inline **`+ Add Story`** button docked cleanly at the front of the Stories tray — scrolls out pixel-for-pixel in real time via `requestAnimationFrame` so Instagram's `<` arrow never overlaps it (and pins cleanly at the top when you follow 0 accounts).
- 3-column Studio with multi-file queue, gradient backdrop auto-matched to photo colors, draggable text caption, Link & Location stickers, Close Friends toggle, video scrub/mute, `1080×1920` export, direct browser photo upload, and persistent `chrome.alarms` scheduling.

### Anti-Delete DM Vault & Story Viewer Analytics

- **Anti-Delete DM Vault** — preserves incoming & outgoing DMs (plus optional local media cache) in IndexedDB so unsent messages stay visible inline and inside the **Vault** drawer with exact `Sent` & `Unsent` timestamps.
- **Story Viewers Timeline** — tracks viewer order (`#`), `First seen`, `Last seen`, `Liked` / `Unliked` changes, per-story selector pills, and selectable **Time Zone** (`Auto (Device Local)` default).
- **Per-Account Isolation** — clean **`This Account` / `All Accounts`** scope chips across Pinned, Deleted DMs, Story Viewers, Ghost History, and Downloads.
- **Confirmed-Only Download Log** — listens to `chrome.downloads.onChanged` so cancelled or failed downloads never clutter Vault, shows real file sizes, and displays an **Auto-saved stories** summary card per `@username`.

### Max-Quality Media, Carousels & Profile Downloader

- Always selects the **highest uploaded resolution** across `image_versions2.candidates`, `video_versions`, GraphQL `display_resources`/`edge_sidecar_to_children`, `hd_profile_pic_versions`, and `srcset` (`pickBestSrcset`).
- **Full Carousel Expansion** — multi-photo/video posts display a slide-count badge (`4` / `Multi`), show exact totals (`Download 12 files (5 posts)`), and save every slide into clean zero-padded filenames:
  `Posts/{date}_{code}/{username}_{date}_{code}_01.jpg`, `_02.jpg`, …
- **Native Instagram Profile UI** — subtle native-font info strip with direct **`Auto-save stories`** pill toggle right on the profile header, plus a redesigned modal with **`Posts` · `Reels` · `Stories` · `Highlights`** tabs, multi-select checkboxes, **`ZIP file` vs `Separate files`** toggle, and instant DOM-seeded stats.
- **Resilient Story & Highlight Resolution** — DOM / inline JSON / HTML fallbacks avoid HTTP 404/500 errors on newer Instagram Web sessions.
- **Lossless PNG Story Frame Capture** — grab crisp still frames from video/music stories without 30s looping audio bloat.
- **Instant 3-Tier "Open in New Tab"** — resolves signed progressive `fbcdn.net` `.mp4` / HD image URLs via exact `media_meta` → strict `MAIN`-world React Fiber → direct `/api/v1/media/{id}/info/` + `/feed/user/{id}/story/` (never opens the wrong cached Reel, never sends a Story seen receipt!).

### Modern Controls, Navigation, Themes & Multi-Account Switcher

- **Top-Level Media Portal (`#nista-media-portal`)** — eliminates Instagram's click-capture blocking on Reels, Stories, and feed videos.
- **Reels & Stories** — sleek transparent hover seek bar cleanly **inset inside** the top edge (Instagram keeps its native Reel sound button intact); Story hover bar includes `Eye`, `Image (PNG)`, `Pin`, `Fullscreen`, `Open Tab`, and `Download` with instant `pointerdown` response and URL prefetching.
- **Home / Profile Feed Videos** — bottom hover bar with instant Play/Pause, native Fullscreen, bare speaker icon, and frosted **translucent** vertical volume slider (drag or mouse wheel `±5%`, sticky session volume).
- **Single Hover-Expandable Left Rail** (`64px → 228px`) with `Add Story` → `Profile` → `Home` → `Reels` → `Messages` → `Explore` → `Search` → `Notifications`, hiding duplicate Instagram sidebars cleanly (zero dead gap on `/direct/`).
- **Resilient Multi-Account Switcher** — local AES-GCM encrypted cookie vault (`__Host-`, `partitionKey`, `sameSite`, `secure` handling), post-switch verification, automatic rollback on expired sessions, and a 2-second grace window.
- **5 Built-In Themes** — **Royal Dark**, **Royal Black (AMOLED `#000000`)**, **Cream White**, **Coral Light**, and **Coral Dark**, plus toolbar popup presets (**Basic** / **Recommended** / **Advanced**) and auto-dimmed toolbar icon outside Instagram.
- **Focus & Extras** — **Reel Loop Guard** (configurable threshold), chat-safe **Panic Blur (`Alt + Shift + B`)**, compact click-to-copy dates (no year), quick-reply snippets, and private contact notes.

### Blur Mode & Screen-Share Privacy

- **One-click sidebar toggle** — pinned at the bottom of the left rail (`Blur Mode` / `Blur ON`) and accessible via **`Alt + Shift + B`**.
- **Blurs chats & search names by default** — hides DM thread lists, open conversations, and Search results; hovering over any single item temporarily lifts blur *only* on that item. Toggle **Blur Chats & Search Names** off anytime if you want DMs readable while media stays blurred.
- **Adjustable Blur Density** — smooth slider from `4px` (light) to `30px` (heavy).
- **Auto-Blur on Screenshot** — pressing `PrintScreen`, `Win + Shift + S`, `Ctrl + Shift + S`, or `Cmd + Shift + 3/4/5` automatically enables Blur Mode even if it was off before, and shows a floating **`Turn off blur mode`** button + **`⚙`** gear shortcut.
- **Auto-Blur on Screensaver / OS Lock** — uses `chrome.idle` to automatically blur Instagram when your screen locks or goes idle, so it opens safely blurred when you return.

---

## Ghost Mode Architecture

| Protection | Layer 1 (`MAIN`-world `document_start`) | Layer 2 (`declarativeNetRequest`) | Preserves IG Stability? |
| :--- | :--- | :--- | :--- |
| Story Seen Receipts | `fetch` / `XHR` / `sendBeacon` intercept | Session block rule | Yes — allows manual Eye & Story Likes |
| DM Read Receipts | HTTP + WebSocket/MQTT frame intercept | Session block rule | Yes — allows replies & DM sends |
| Typing Indicators | HTTP + WebSocket/MQTT frame intercept | Session block rule | Yes — never blocks outgoing messages |
| Reels Watch History | Telemetry/watch-time synthetic `200 OK` | Selective session rules | Yes — keeps Relay read queries intact |
| Live Heartbeat | Explicit join/heartbeat block | — | Yes — stream plays normally |

---

## Development

```bash
npm install          # Install dependencies & prepare WXT types
npm run dev          # Hot-reload dev build
npm test             # Run Node test suite (40+ tests)
npm run typecheck    # Strict TypeScript check
npm run build        # Production MV3 build (.output/chrome-mv3)
npm run zip          # Build distributable Chrome Web Store .zip
```

See [CONTRIBUTING.md](CONTRIBUTING.md) for the code map and PR guidelines.

---

## Privacy & Permissions

Read our full [Privacy Policy](PRIVACY.md) and [Security Policy](SECURITY.md).

| Permission | Why Nista Needs It |
| :--- | :--- |
| `storage` / `unlimitedStorage` | Local settings, encrypted account metadata, IndexedDB Vault |
| `cookies` | Multi-account switching and CSRF headers for Instagram Web requests |
| `declarativeNetRequest` | Session-level network Ghost Mode rules |
| `downloads` | Saving media/ZIPs locally and logging only confirmed completed files |
| `alarms` | Persistent local scheduling for Stories and `/schedule` DMs |
| `idle` | Optional auto-blur when your OS screensaver/lock triggers |
| Host: `instagram.com`, `cdninstagram.com`, `fbcdn.net` | Strictly scoped to Instagram and its media CDNs |

### Anonymous Active-User & Download Tracking

- **Downloads** are tracked natively via [GitHub Releases](https://github.com/naborajs/Nista/releases) (live badge at the top of this README).
- **Active Users** support is built in via optional, privacy-first anonymous heartbeats (`src/shared/telemetry.ts` + `supabase/nista_telemetry.sql`). It sends **only** a random install UUID, extension version, and browser family — zero Instagram data, cookies, usernames, or URLs. Leave `VITE_NISTA_TELEMETRY_URL` / `VITE_NISTA_TELEMETRY_ANON_KEY` unset for zero outbound pings.

---

## Honest Platform Limits

- **Direct Story Publishing:** Browser upload supports **photos**; Instagram restricts licensed music stickers and video story encoding to the mobile app.
- **Story Viewers Timestamps:** Instagram does not return exact server-side watch times, so Nista records the **first-detected timestamp** when you open Viewers.
- **Anti-Delete DMs:** Preserves only messages received while Nista was active.
- **Scheduled DMs / Stories:** Uses local `chrome.alarms`; Chrome/Brave must be open to fire on time (missed items run automatically on next browser launch).
- **Account Joined Date / Last Active:** Shown whenever Instagram exposes them; otherwise hidden by Instagram itself (Last Active is DM-only).

---

## FAQ

<details>
<summary><strong>Does Nista work on Brave, Edge, Arc, and Vivaldi?</strong></summary>
Yes — it is standard Chromium Manifest V3 and runs cleanly on Chrome, Brave, Edge, Arc, Vivaldi, and Opera.
</details>

<details>
<summary><strong>Do I need to pay \$5 for the Chrome Web Store to use it?</strong></summary>
No. Loading unpacked via Developer Mode is 100% free forever.
</details>

<details>
<summary><strong>Does Nista send my cookies or messages anywhere?</strong></summary>
Never. There is no Nista server. Saved session cookies are encrypted locally with AES-GCM (256-bit non-extractable Web Crypto key) inside your own browser profile.
</details>

<details>
<summary><strong>Why is my toolbar icon dimmed on non-Instagram tabs?</strong></summary>
By design — Nista dims itself outside <code>instagram.com</code> so you can immediately tell when it is active.
</details>

---

## License

Licensed under the [MIT License](LICENSE) © 2026 [Nishant Sarkar](https://github.com/naborajs).

*Disclaimer: Nista is an independent open-source project and is not affiliated with, endorsed by, or sponsored by Instagram or Meta Platforms, Inc.*
