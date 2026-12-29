# Privacy Policy

**Nista** is built to keep your Instagram activity private and entirely on your own device.

## What Data Nista Collects

**None.** Nista does **not** operate any backend server, send analytics, collect telemetry, track browsing history, or transmit data to the developer or any third party.

## What Data Is Stored Locally on Your Device

Everything below stays exclusively in your browser's local extension storage (`chrome.storage.local` and IndexedDB):

- **Preferences & theme settings**
- **Saved multi-account sessions** (encrypted locally with AES-GCM via Web Crypto)
- **Anti-Delete DM Vault** (messages captured while Nista runs, optional local media blob cache)
- **Story Viewers timeline & Ghost Story history**
- **Confirmed Download log & per-account auto-saved story ledger** (plus learned GraphQL query template with no personal data, and per-account resolved user metadata cache)
- **Download Folder handle** (stored locally via Chromium's File System Access API; browsers reset write permission to a prompt after restart until you click **Allow**)
- **Scheduled Stories & Scheduled DMs** (local `chrome.alarms` queue)
- **Pinned posts, quick-reply snippets, private contact notes & memorized Vault UI preferences**

You can inspect, export (JSON/CSV), import/merge, or permanently delete any of this data anytime from **Vault** or **Settings** (all destructive clears use an explicit 2-click confirm), or by removing the extension.

## Network Requests

Nista only communicates directly between your browser and Instagram's own hosts (`www.instagram.com`, `i.instagram.com`, `*.cdninstagram.com`, `*.fbcdn.net`) — using your existing authenticated session — to perform actions you initiate (downloading media, publishing/scheduling stories, sending scheduled DMs, or checking auto-save stories).

## Optional Anonymous Install Count

Official builds only enable anonymous heartbeat counts when configured with `VITE_NISTA_TELEMETRY_URL` and `VITE_NISTA_TELEMETRY_ANON_KEY`. When enabled, it sends **only** a randomly generated UUID, extension version, and browser family once per day (zero Instagram usernames, cookies, messages, URLs, or personal identifiers). Total release downloads are counted natively by GitHub Releases.
