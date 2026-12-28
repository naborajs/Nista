# Nista — Instagram Privacy & Power Suite

A **local-first** Chromium extension (Chrome, Brave, Edge, Arc, Vivaldi) built with **WXT + React + TypeScript**.

> **Zero servers. Zero fake download limits. Zero spam/growth bots.**

---

## Features

- **Dual-Layer Ghost Mode** (`MAIN`-world `document_start` hooks + session `declarativeNetRequest` rules):
  - **View Stories anonymously** — verified live in Brave; manual **Eye** button sends a one-shot 10s view when you choose
  - **Auto-View on Story Like** — liking a story automatically registers your view so it never looks anomalous
  - **View DMs anonymously** — HTTP + WebSocket/MQTT read-receipt blocking with **auto-mark read on reply**, manual **Mark Seen**, and per-chat allowlist
  - **Disable Typing Status** — blocks typing indicators over HTTP & WebSocket
  - **Pause Reels Watch History** — blocks seen-state, watch-time & logging beacons
  - **Anonymous Live Viewing** — blocks explicit heartbeat/join requests *(verify viewer counts live with 2 accounts)*
  - **Screenshot / Visibility Shield** — suppresses `visibilitychange` & `PrintScreen` telemetry hooks
  - **Strict Lock Mode & Diagnostics Drawer** — live hook health (`fetch`, `XHR`, `sendBeacon`, `WebSocket`, `DNR`, `Focus Shield`), blocked counters, and sanitized snapshot export
- **Story Studio & Story Viewers Timeline**:
  - **Publish Story** from Chrome/Brave (9:16 preview, Fit/Fill, text overlay, Export 9:16 `1080×1920`, direct browser photo upload via `rupload_igphoto` / `configure_to_story`)
  - **Story Viewers Timeline** — tracks viewers, like indicator (`♥`), and first-detected timestamps locally in IndexedDB
- **Anti-Delete DM Vault (IndexedDB)**:
  - Preserves incoming & outgoing messages locally as they arrive, flags unsent/removed messages inline & inside the **DM Vault** drawer, optional LRU media cache, JSON export
- **Smart Media & Music-Story Downloader**:
  - Native inline **Download** (`↓`) and **Download All** (`⊞↓`) icons right beside Instagram’s Save/Bookmark button on Posts & Carousels (+ Reels vertical rail)
  - Guaranteed **Story bar** with **Save**, **Image** (clean still photo for 30s music-over-photo stories, including live `<video>` canvas fallback), **Eye**, **Expand** lightbox, and **More** (Photo / Video / Audio / Folder category / note)
- **Focus, Themes & Account Switcher**:
  - **3 working themes** across Nista & Instagram Web: **Royal Dark**, **Royal Black (AMOLED `#000000`)**, and **Cream White (`#f7f4ee`)**
  - **Reel Loop Guard** (*"You fell into the loop"* after configurable N reels, default 5), Focus Mode toggles, and **Panic Blur (`Alt+Shift+B`)**
  - **Folder-structured Settings** with one Master Ghost key & live active feature count
  - **Resizable sidebar** (collapses to Nista logo only) and vertically resizable modals
  - **Local Account Switcher** (encrypted session cookies stored locally; DOM + API metadata capture)
  - **Compact Click-to-Copy Dates** (no year, no side copy button — click the date to copy), unlocked text selection, HD profile-picture zoom, Reels volume memory & playback speed (`0.75x–2x`), quick-reply snippets & private contact notes

---

## Install & Test Locally (\$0)

```bash
npm install
npm run build
```

1. Open `chrome://extensions` or `brave://extensions`.
2. Toggle off any competing Instagram sidebar/ghost extension so they don't overlap.
3. Enable **Developer mode** (top right).
4. Click **Load unpacked** and select `Nista\.output\chrome-mv3`.
5. Open `https://www.instagram.com/` and hard-refresh (`Ctrl + Shift + R`).

| Command | Purpose |
| :--- | :--- |
| `npm run dev` | Hot-reload dev build |
| `npm run typecheck` | Strict TypeScript check |
| `npm run build` | Production MV3 build (`.output/chrome-mv3`) |
| `npm run zip` | Packaged `.zip` for sharing or store upload |

---

## Honest Platform Limits

- **Direct Story Publish** supports **photo uploads** from the browser; Instagram restricts licensed in-app music stickers and video story encoding to the mobile app.
- **Story Viewers** logs the **first-detected timestamp** because Instagram does not return exact server-side watch times.
- **Anti-Delete** preserves only messages received while Nista was active.
- **Account Switching** reloads active Instagram tabs because Chromium shares cookies per browser profile.
