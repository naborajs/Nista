# Contributing to Nista

Thanks for helping make **Nista** a faster, cleaner, more private Instagram Web extension!

## Local Development Setup

```bash
git clone https://github.com/naborajs/Nista.git
cd Nista
npm install
npm run build
```

Load `.output/chrome-mv3` via **Developer mode → Load unpacked** in Chrome, Brave, Edge, Arc, or Vivaldi.

For hot-reload development:

```bash
npm run dev
```

## Before Opening a Pull Request

1. Create a feature or fix branch from `main` (`git checkout -b feat/your-feature`).
2. Keep changes focused and minimal — avoid unrelated refactors.
3. Run all checks locally and make sure everything passes:
   ```bash
   npm test
   npm run typecheck
   npm run build
   ```
4. Never commit secrets, personal cookies, HAR traces, or `.output/` / `*.zip` artifacts.
5. Open a PR targeting `main` describing **what** changed, **why**, and **how** you tested it in Chrome/Brave.

## Code Map

| Directory | Responsibility |
| :--- | :--- |
| `src/entrypoints/main-hook.content.ts` | `MAIN`-world `document_start` hooks (Ghost Mode, React Fiber reader, GraphQL `doc_id` learner, Story loop lock, `getDisplayMedia` hook) |
| `src/entrypoints/prepaint.content.ts` | `0 ms` `document_start` anti-flash theme & Blur Mode applier |
| `src/entrypoints/ui.content.tsx` | Isolated Shadow DOM React host, state sync, Vault & modal mounting |
| `src/entrypoints/background.ts` | MV3 service worker (DNR rules, confirmed download logging, `chrome.alarms`, Story/DM schedulers, silent auto-save, `tabCapture` blur, account vault) |
| `src/entrypoints/popup/` | Toolbar popup with Basic / Recommended / Advanced presets & quick toggles |
| `src/ghost/` | Request classification patterns, passive JSON/WebSocket harvesting, DNR rule builder |
| `src/features/` | DOM overlays, top-level media portal, single-folder writer, profile/carousel downloader, exact dates, focus mode, Reel Loop Guard |
| `src/components/` | Sidebar, Settings, Diagnostics, 2-column Vault Command Center, Story Studio, Schedule DM, Profile Download modal |
| `src/storage/` | IndexedDB v6 (`nista_vault`), unified auto-save ledger, AES-GCM encrypted local cookie vault, settings sync |
| `src/shared/` | Shared types, defaults, formatters, pure auto-save & vault analytics helpers, safe runtime bridge |
| `tests/` | Node native test suite (`node --test tests/*.test.ts`, 60 tests across 12 suites) |
