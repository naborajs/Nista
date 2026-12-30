<div align="center">

<img src="public/icons/icon-128.png" width="96" height="96" alt="Nista — Open-Source Instagram Ghost Mode, Vault & Downloader Logo" />

# Nista — Instagram Ghost Mode, Vault & Downloader

### Open-Source Anonymous Story Viewer, Anti-Delete DM Vault, Auto-Save MP4 Stories, Story Loop Lock, Screen-Share Blur & Bulk Media Downloader for Instagram Web

**Works in Google Chrome, Brave, Microsoft Edge, Arc, Vivaldi & Opera (Manifest V3). 100% local-first. Zero tracking. Zero servers. Free & MIT-licensed forever.**

<p>
  <a href="https://github.com/naborajs/Nista/releases/latest"><img src="https://img.shields.io/github/v/release/naborajs/Nista?style=flat-square&color=ff4f64&label=release" alt="Nista Latest Release v1.1.1" /></a>
  <a href="https://github.com/naborajs/Nista/releases"><img src="https://img.shields.io/github/downloads/naborajs/Nista/total?style=flat-square&color=10b981&label=downloads" alt="Total Downloads" /></a>
  <a href="https://github.com/naborajs/Nista/actions/workflows/ci.yml"><img src="https://img.shields.io/github/actions/workflow/status/naborajs/Nista/ci.yml?branch=main&style=flat-square&label=CI" alt="CI Build Status" /></a>
  <a href="LICENSE"><img src="https://img.shields.io/github/license/naborajs/Nista?style=flat-square&color=2a373a" alt="MIT License" /></a>
  <a href="https://github.com/naborajs/Nista/stargazers"><img src="https://img.shields.io/github/stars/naborajs/Nista?style=flat-square&color=111113" alt="GitHub Stars" /></a>
  <img src="https://img.shields.io/badge/Manifest-V3-0095f6?style=flat-square" alt="Chrome Manifest V3" />
  <img src="https://img.shields.io/badge/Tests-72%2F72%20pass-10b981?style=flat-square" alt="72 of 72 tests passing" />
</p>

<p>
  <a href="https://github.com/naborajs/Nista/releases/latest"><strong>⬇ Direct Download (v1.1.1 .zip)</strong></a> ·
  <a href="#quick-install-chrome--brave--edge">30-Second Setup</a> ·
  <a href="#whats-new-in-v111">What's New in v1.1.1</a> ·
  <a href="#complete-feature-guide">Features</a> ·
  <a href="#comparison">Comparison</a> ·
  <a href="#privacy--permissions">Privacy</a> ·
  <a href="#faq">FAQ</a>
</p>

</div>

---

## Why Nista?

Most Instagram browser extensions are closed-source, lock downloads behind subscriptions, break Instagram DMs with sloppy blocking, or pop up endless **Save As** dialogs on bulk downloads.

**Nista** brings pro-grade privacy, archiving, and media controls to desktop Chromium browsers — **open-source, local-first, and \$0 forever**:

- **Anonymous Story Viewer & Ghost DMs** — dual-layer protection (`MAIN`-world `document_start` hooks + session `declarativeNetRequest`)
- **Standalone 2-Column Nista Vault** — Overview dashboard, **Deleted DMs grouped by chat**, **Repeat Story Viewers leaderboard**, multi-select (`Copy / JSON / CSV / Delete`), memorized preferences, Storage Inspector, and non-destructive Backup Import/Export
- **Silent MP4 Auto-Save Stories** — per-account tracked lists, self-healing GraphQL `doc_id` learner, always saves real `.mp4` videos into organized `Nista/Stories/@username/AutoSaved/` folders with **zero Save As prompts**
- **Background Reel Playback (YouTube-Style)** — Reels and videos keep playing when you switch tabs, minimize, or `Alt+Tab` to other desktop apps without breaking Instagram DM sync
- **Ironclad Story Loop Lock & Single Progress Bar** — loops every slide (1st, 2nd, 3rd, even after Like/Next, plus photo-only pause) with a single clean draggable bar
- **0 ms Screen-Share Blur Mode** — `prepaint.js` blurs Instagram **before frame 0 paints**, plus auto-blur on **screen share**, **screenshots**, and **OS lock/screensaver**
- **Ghost-Safe `/schedule` DMs & 3-Column Story Studio** — schedule messages and publish/schedule stories directly from desktop Chromium
- **Single-Folder Bulk Downloader & Full Carousels** — pick one folder once (`File System Access API`) and download posts, reels, stories, highlights, and carousels cleanly

> **Zero backend servers. Zero ads. Zero telemetry by default.** Your Instagram cookies, messages, and saved records never leave your browser.

---

## What's New in v1.1.1

See the full [CHANGELOG.md](CHANGELOG.md) for details.

- **YouTube-Style Background Reel Playback:** Reels, Home videos, and Profile videos keep playing when you switch tabs, minimize, or `Alt+Tab` to another desktop app — toggle anytime in **Settings → `[APPEARANCE]` → Background Reel Playback** (default ON). Leaves `document.visibilitychange` completely native so Instagram DM sync stays intact.
- **Strict Per-Account Auto-Save Isolation:** Retires legacy global `autoSaveStoryUsers` lists and unscoped status keys so each Instagram account only displays and checks its own tracked list and status lines.
- **Next-Day Auto-Save Recovery & 1-Click `Allow`:** Automatically checks today's stories on startup, IG tab load, and wake; retries stale overnight GraphQL tokens; and surfaces a 1-click **`Allow`** banner when Chromium resets download folder permission after restart.
- **5-Worker Audit Hardening:** Fixes cross-user HTML story leakage, `FormData`/NDJSON/JSON/batch GraphQL capture, Ghost Mode/Harvester video fields, DB orphan blob cleanup, modal `Escape`/busy locks, 2-click confirm resets, and light-theme/tooltip polish.

## What's New in v1.1.0

See the full [CHANGELOG.md](CHANGELOG.md) for details.

- **Nista Vault Command Center (A–Z Rebuild):** Standalone 2-column app shell with **Overview** KPIs & critical alerts, **Deleted DMs grouped by chat** (`Open Chat`, `Today / Text / Media` filters), **Story Viewers Timeline + Repeat Viewers Leaderboard**, multi-select checkboxes + sticky **`X selected of Y`** action bar, **RFC-4180 CSV export**, **JSON Backup Import/Export**, **Preferences**, and **IndexedDB v6 Storage Inspector**.
- **Silent MP4 Auto-Save Stories:** Per-account isolation (`ds_user_id`, including HttpOnly-safe cookie lookup via `chrome.cookies`), self-healing GraphQL `doc_id` capture (POST form, JSON/batch body & GET query, with stale overnight token stripping), `chrome.alarms` polling + IG-open/startup force-checks, real `.mp4` video priority (never downgrading `media_type === 2` videos to `.jpg`), **1-click `Allow`** folder permission recovery after browser restarts, and real per-account error/today counts.
- **Single-Folder Bulk Downloader & Structured Paths:** Pick one folder once in **Settings → Downloads → Download Folder** to bypass repeated Brave/Chrome Save As dialogs, neatly organized under `Nista/<Type>/@username/`.
- **Story Loop Lock & Single Top Bar:** Loops every story slide indefinitely until you click Next/Prev (including after clicking Like) and hides Instagram's thin native line while Nista's draggable seek bar is active.
- **Stable Carousel Video Bar:** Stops hidden `0:00`/`0:30` background-music videos inside carousel posts from stealing the seek bar into the middle of the post.
- **0 ms Screen-Share Blur Mode:** `prepaint.js` runs at `document_start`, adds `tabCapture` + `getDisplayMedia` + `beforeprint` auto-blur, removes the floating top-right pill, and pins a crisp coral **`Blur Mode ON/OFF`** button in the left rail.
- **2026 Instagram Web `Create Post` Fix:** Restores Instagram's native **Create new post** modal via the updated `Create new > Post` sidebar link even when IG's duplicate sidebar is hidden.

---

## Quick Install (Chrome / Brave / Edge)

### Option A — Download Ready-Made Release (Recommended)

1. Download **`nista-1.1.1-chrome.zip`** from [**GitHub Releases**](https://github.com/naborajs/Nista/releases/latest).
2. Extract the zip to a permanent folder (e.g., `C:\Extensions\Nista` or `~/Extensions/Nista`).
3. Open `chrome://extensions` (or `brave://extensions` / `edge://extensions`).
4. Disable any conflicting Instagram ghost/sidebar extension so icons don't overlap.
5. Toggle **Developer mode** ON (top right).
6. Click **Load unpacked** and select the extracted folder (the one containing `manifest.json`).
7. Open [instagram.com](https://www.instagram.com/) and hard-refresh (`Ctrl + Shift + R` / `Cmd + Shift + R`).

> **Tip for 100% silent Auto-Save & bulk downloads:** In **Nista Settings → `[DOWNLOADS]` → `Download Folder` → `CHOOSE`**, pick `Downloads/Nista` once (or disable *Ask where to save each file before downloading* in `brave://settings/downloads` / `chrome://settings/downloads`).

### Option B — Build From Source

```bash
git clone https://github.com/naborajs/Nista.git
cd Nista
npm install
npm test
npm run typecheck
npm run build
```

Then load **`.output/chrome-mv3`** via **Developer mode → Load unpacked**.

---

## Complete Feature Guide

### 1. Ghost Mode & Anonymous Instagram Viewing

- **Anonymous Story Viewer** — blocks Story seen beacons across `fetch`, `XHR`, `sendBeacon`, and `declarativeNetRequest`. Includes a per-story one-shot **Eye** button to send a view for *only* that story (automatically resets to Ghost on the next slide).
- **Auto-View on Story Like** — liking a story automatically registers your view so you never appear as a liker without appearing as a viewer.
- **Anonymous DM Reader** — blocks HTTP & WebSocket/MQTT read receipts with optional **Auto-Mark Read on Reply**, manual **Mark Seen**, and per-chat allowlists.
- **Hide Typing Status** — suppresses outgoing typing indicators across REST, GraphQL, and WebSocket frames.
- **Pause Reels Watch History & Anonymous Live** — blocks watch-time telemetry and explicit Live join/heartbeat signals without breaking Instagram SPA navigation.
- **Strict Lock Mode & Live Diagnostics** — view live hook health (`fetch`, `XHR`, `sendBeacon`, `WebSocket`, `DNR`), blocked counts, and exportable diagnostics.

### 2. Nista Vault — Anti-Delete DMs, Story Analytics & Backups

- **Overview Command Center** — clickable KPI cards, Critical Highlights alerts, **Chats with Deleted DMs**, **Top Repeat Story Viewers**, and active-account **Auto-Save Status**.
- **Anti-Delete DM Vault** — preserves incoming and outgoing messages (plus optional local media blobs) in IndexedDB v6 (`nista_vault`), grouped by chat thread so you immediately see *which conversations* deleted messages, with `All / Today / Text / Media` filters, inline `Copy`, and `Open Chat`.
- **Story Viewers Timeline & Repeat Viewers Leaderboard** — tracks `#viewOrder`, `First seen`, `Last seen`, `Liked` / `Unliked` changes, per-story selector pills, and timezone support (`Auto (Device Local)` default, e.g., `Asia/Kolkata`).
- **Multi-Select Bulk Actions** — checkboxes + **Select All** on every list tab with a live **`X selected of Y`** bar (`Copy`, `JSON`, `CSV`, `Delete`).
- **Memorized Preferences, Import/Export & Storage Inspector** — remembers your last open Vault tab and account scope, displays IndexedDB v6 store counts & cache meter, exports RFC-4180 **CSV** & full **JSON backups**, and safely merges imported backups without wiping existing data.
- **Per-Account Isolation** — switch cleanly between **`@active`** and **`All Accounts`**.

### 3. Auto-Save Stories & Single-Folder Bulk Downloader

- **Per-Account Tracking** — every logged-in Instagram profile (`ds_user_id`) has its own independent tracked list, resolved user privacy cache, and status lines (safe even when cookies are HttpOnly via `chrome.cookies`).
- **Self-Healing GraphQL Engine** — learns Instagram's live story `doc_id` automatically (POST form, JSON/batch body, GET query, `for (;;);` & `text/javascript` responses), strips stale overnight tokens (`fb_dtsg`, `lsd`, `jazoest`, `__rev`, `__spin_t`, `__hsi`, `__s`, …) on HTTP 200 `{ errors }` or `{ data: null }` responses, and runs on browser startup, `chrome.alarms`, and every Instagram open.
- **Restart-Safe Folder Permission Recovery** — Chromium resets File System Access folder permissions to `'prompt'` after a browser restart. Nista detects this immediately, displays the real permission state plus a **1-click `Allow`** button in **Settings → `[DOWNLOADS]`**, the **Vault Overview**, and an inline toast banner, and resumes silent writes without Save As spam.
- **Always MP4 for Videos** — real video stories (`media_type === 2`) always save as `.mp4` (never downgraded to thumbnail `.jpg`; `guessExtension` enforces kind-matched extensions). Still want a clean frame? Use the manual Story **Image (PNG)** icon anytime.
- **Single-Folder Bulk Writer** — pick one folder once using the File System Access API for zero repeated Save As dialogs (multi-story Auto-Save batches write silently file-by-file before ever falling back to ZIP), with automatic structured subfolders:
  - `Nista/Stories/@user/` & `Nista/Stories/@user/AutoSaved/`
  - `Nista/Highlights/@user/<Title>/`
  - `Nista/Posts/@user/Single/` & `Nista/Posts/@user/Carousels/<date>_<code>/`
  - `Nista/Reels/@user/` · `Nista/Videos/@user/` · `Nista/Profiles/@user/` · `Nista/Pinned/@user/`
- **Max-Quality Selection & Full Carousels** — picks the highest resolution across `image_versions2`, `video_versions`, `video_resources`, GraphQL `display_resources`, `hd_profile_pic_versions`, and `srcset`, with **ZIP file** or **Separate files** modes.
- **Instant 3-Tier "Open in New Tab"** — resolves exact signed `fbcdn.net` `.mp4` / HD images without sending Story seen receipts or opening the wrong cached Reel.

### 4. Story Looping, Media Portal & Modern Controls

- **Ironclad Story Looping** — locks `HTMLMediaElement.prototype.loop` on `/stories/`, intercepts `ended`, rewinds across every slide (`50ms`/`60ms`), and pauses pure photo stories until you click Next/Prev.
- **Single Clean Story Seek Bar** — hides Instagram's thin native line while Nista's draggable bar is active on hover.
- **Top-Level `#nista-media-portal`** — eliminates Instagram click hijacking on Reels, Stories, and Home/Profile videos (with stable carousel bottom anchoring and a frosted translucent vertical volume slider on Home/Profile videos).
- **Single Hover-Expandable Left Rail (`64px → 228px`)** — includes **`Add Story`**, **`Create Post`** (native IG `Create new > Post`), **`Profile`**, **`Home`**, **`Reels`**, **`Messages`**, **`Explore`**, **`Search`**, **`Notifications`**, Vault shortcuts, and the coral **`Blur Mode`** button.

### 5. Scheduled DMs (`/schedule`), Story Studio & Multi-Account Switcher

- **Ghost-Safe `/schedule` DMs** — type `/schedule` inside any DM chat (or click the **Clock** icon inline next to Call / Video / Info) to schedule via `chrome.alarms` with zero typing indicator and zero read receipt.
- **3-Column Story Studio** — inline `+ Add Story` button in the Stories tray (scrolls out smoothly with the tray), multi-file queue, auto-matched gradients, draggable text captions, Link/Location stickers, Close Friends toggle, `1080×1920` export, and persistent scheduling.
- **Resilient Multi-Account Switcher** — AES-GCM encrypted local cookie vault with post-switch verification and automatic rollback on expired sessions.
- **5 Built-In Themes** — **Royal Dark**, **Royal Black (AMOLED `#000000`)**, **Cream White**, **Coral Light**, and **Coral Dark**, plus toolbar popup presets (**Basic** / **Recommended** / **Advanced**) and auto-dimmed toolbar icon outside Instagram.

### 6. 0 ms Blur Mode & Screen-Share Privacy

- **Zero-Flash Protection** — `prepaint.js` (`document_start`) blurs Instagram on frame 0 before any media or DM flashes.
- **Blurs Chats & Search Names by Default** — hovering over a single chat or search item temporarily lifts blur *only* on that item.
- **Adjustable Blur Density (`4px–30px`)** and **one-click coral sidebar toggle** (`Alt + Shift + B`).
- **Automatic Triggers:** **Screen share** (`tabCapture` + `getDisplayMedia` + `beforeprint`), **screenshot hotkeys** (`PrintScreen`, `Win + Shift + S`, `Ctrl + Shift + S`, `Cmd + Shift + 3/4/5`), and **OS screensaver/lock** (`chrome.idle`).

---

## Comparison

| Feature | Nista (v1.1.1) | Typical Closed-Source IG Extensions |
| :--- | :---: | :---: |
| Open Source (MIT) & Local-First | **Yes (\$0)** | Rarely / Paid Pro |
| Dual-Layer Ghost Stories & DMs | **Yes** | Partial |
| Anti-Delete DM Vault (Grouped by Chat + CSV/JSON) | **Yes** | No / Paid |
| Auto-Save Video Stories as `.mp4` (Per-Account) | **Yes** | Rarely / `.jpg` only |
| Single-Folder Bulk Downloads (Zero Save As Spam) | **Yes** | No |
| Story Looping Across Every Slide + Single Seek Bar | **Yes** | No |
| 0 ms Prepaint + Screen-Share / Screenshot Blur | **Yes** | No |
| Ghost-Safe `/schedule` DMs | **Yes** | No |
| Story Studio + Native `Create Post` Button | **Yes** | Paid add-on |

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
npm test             # Run Node test suite (72/72 tests across 14 suites)
npm run typecheck    # Strict TypeScript check
npm run build        # Production MV3 build (.output/chrome-mv3)
npm run zip          # Build distributable Chrome Web Store .zip
```

See [CONTRIBUTING.md](CONTRIBUTING.md) for the code map and pull request guidelines.

---

## Privacy & Permissions

Read the full [Privacy Policy](PRIVACY.md) and [Security Policy](SECURITY.md).

| Permission | Why Nista Needs It |
| :--- | :--- |
| `storage` / `unlimitedStorage` | Local settings, encrypted account metadata, IndexedDB v6 Vault |
| `cookies` | Multi-account switching and CSRF headers for Instagram Web requests |
| `declarativeNetRequest` | Session-level network Ghost Mode rules |
| `downloads` | Saving media/ZIPs locally and logging only confirmed completed files |
| `alarms` | Persistent local scheduling for Stories, `/schedule` DMs & Auto-Save polling |
| `idle` | Auto-blur when your OS screensaver or screen lock triggers |
| `tabCapture` | Detecting active tab capture to auto-enable Blur Mode during screen shares |
| Host: `instagram.com`, `cdninstagram.com`, `fbcdn.net` | Strictly scoped to Instagram and its media CDNs |

---

## Honest Platform Limits

- **Direct Story Publishing:** Browser upload supports **photos**; Instagram restricts licensed music stickers and video story encoding to the mobile app.
- **Story Viewer Timestamps:** Instagram does not expose exact server-side watch times, so Nista records the **first-detected timestamp** when you open Viewers (true 24/7 offline capture would require running a separate watcher on your own server).
- **Anti-Delete DMs:** Preserves only messages received while Nista was active.
- **Scheduled DMs / Stories & Auto-Save:** Uses local `chrome.alarms`; Chrome/Brave must be open to fire on time (missed items run automatically on next launch). MV3 service workers cannot access the Instagram-origin `FileSystemDirectoryHandle` when no Instagram tab is open, and Chromium resets folder write permission to `'prompt'` after browser restarts until you click **Allow** once.
- **Account Joined Date / Last Active:** Shown whenever Instagram exposes them; otherwise hidden by Instagram itself (Last Active is DM-only).
- **Chrome Screen-Share Detection:** Covers in-page `getDisplayMedia`, `tabCapture`, `beforeprint`, screenshot shortcuts, and `chrome.idle`; Chrome does not expose external desktop shares (Zoom/Discord) to extensions.

---

## FAQ

<details>
<summary><strong>Does Nista work on Brave, Edge, Arc, Vivaldi, and Opera?</strong></summary>
Yes — Nista is standard Chromium Manifest V3 and runs cleanly on Chrome, Brave, Edge, Arc, Vivaldi, and Opera.
</details>

<details>
<summary><strong>How do I view Instagram Stories anonymously without sending a seen receipt?</strong></summary>
Enable Ghost Mode (ON by default). Nista blocks Story seen requests at both the JS hook layer and <code>declarativeNetRequest</code>. Use the per-story <strong>Eye</strong> button whenever you intentionally want to mark a single slide viewed.
</details>

<details>
<summary><strong>Why was Brave asking where to save every file during Auto-Save or bulk downloads?</strong></summary>
When Brave's global <em>Ask where to save each file before downloading</em> setting is ON, Chromium ignores <code>saveAs: false</code>. Select your folder once in <strong>Settings → [DOWNLOADS] → Download Folder → CHOOSE</strong> so Nista writes silently via the File System Access API (or turn off that Brave setting).
</details>

<details>
<summary><strong>Why do I need to click Allow once after restarting my browser?</strong></summary>
Chromium resets File System Access API folder permissions to <code>prompt</code> on browser restart as a security rule. Open Instagram and click <strong>Allow</strong> once in Nista's toast banner, <strong>Settings → [DOWNLOADS]</strong>, or <strong>Vault → Overview</strong> to resume silent Auto-Save into your chosen folder.
</details>

<details>
<summary><strong>Does Nista save deleted Instagram DMs and video Stories as MP4?</strong></summary>
Yes. Deleted messages captured while Nista runs are grouped by chat inside <strong>Nista Vault → Deleted DMs</strong>, and video Stories (<code>media_type === 2</code>) are always saved as real <code>.mp4</code> videos.
</details>

<details>
<summary><strong>Do I need to pay \$5 for the Chrome Web Store to use it?</strong></summary>
No. Loading unpacked via Developer Mode is 100% free forever.
</details>

<details>
<summary><strong>Does Nista send my cookies, messages, or downloads to any server?</strong></summary>
Never. Everything stays inside your own browser profile (cookies are encrypted locally with a non-extractable AES-GCM 256-bit Web Crypto key).
</details>

---

## Keywords & Search Topics

`instagram-ghost-mode` · `anonymous-story-viewer` · `anonymous-dm` · `anti-delete-instagram-dms` · `instagram-story-downloader` · `auto-save-instagram-stories` · `instagram-carousel-downloader` · `instagram-reels-downloader` · `bulk-instagram-downloader` · `instagram-story-loop` · `screen-share-blur` · `schedule-instagram-dm` · `instagram-multi-account-switcher` · `chrome-extension` · `brave-extension` · `manifest-v3`

## License

Licensed under the [MIT License](LICENSE) © 2026 [Nishant Sarkar](https://github.com/naborajs).

*Disclaimer: Nista is an independent open-source project and is not affiliated with, endorsed by, or sponsored by Instagram or Meta Platforms, Inc.*
