# Security Policy

## Reporting a Vulnerability

If you discover a security or privacy vulnerability in **Nista** (especially anything affecting Ghost Mode leak protection, local cookie encryption, permissions, or XSS/injection on Instagram Web), please **do not** open a public issue with exploit details.

Instead:
- Use **GitHub Security Advisories** ("Report a vulnerability") on [naborajs/Nista](https://github.com/naborajs/Nista/security/advisories), or
- Open a minimal issue asking for a private contact channel.

## Scope & Security Model

- **100% local-first:** Nista has no backend server, no analytics, and no remote telemetry.
- **Encrypted local account storage:** Multi-account session cookies are encrypted using Web Crypto (`AES-GCM`, 256-bit non-extractable key stored in IndexedDB) on your device only.
- **Content Security:** Open-in-new-tab actions validate `http://` / `https://` schemes strictly.
- **Minimal permissions:** `storage`, `unlimitedStorage`, `cookies`, `declarativeNetRequest`, `downloads`, `alarms`, `idle`, and `tabCapture`, scoped solely to Instagram and Instagram CDN hosts.
- **No external writes:** Folder access uses Chromium's user-granted File System Access API handle, which resets to a permission prompt after browser restart until you click **Allow**.
