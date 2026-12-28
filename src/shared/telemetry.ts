// Privacy-first anonymous heartbeat client for Nista.
// Sends ONLY: random install UUID, extension version, and browser family (never any Instagram data).
// Disabled unless VITE_NISTA_TELEMETRY_URL and VITE_NISTA_TELEMETRY_ANON_KEY are provided at build time.

const INSTALL_ID_KEY = 'nista_anon_install_id_v1';
const LAST_PING_KEY = 'nista_anon_last_ping_v1';
const PING_INTERVAL_MS = 24 * 60 * 60 * 1000;

function detectBrowserFamily(): string {
  const ua = typeof navigator !== 'undefined' ? navigator.userAgent : '';
  if (/Edg\//i.test(ua)) return 'edge';
  if (/OPR\//i.test(ua)) return 'opera';
  if (/Brave/i.test(ua)) return 'brave';
  if (/Chrome\//i.test(ua)) return 'chrome';
  return 'chromium';
}

async function getOrCreateInstallId(): Promise<string> {
  const stored = await chrome.storage.local.get(INSTALL_ID_KEY);
  if (typeof stored[INSTALL_ID_KEY] === 'string' && stored[INSTALL_ID_KEY].length > 10) {
    return stored[INSTALL_ID_KEY];
  }
  const id = crypto.randomUUID();
  await chrome.storage.local.set({ [INSTALL_ID_KEY]: id });
  return id;
}

export async function sendAnonymousHeartbeatIfDue(version: string): Promise<void> {
  const baseUrl = (import.meta.env.VITE_NISTA_TELEMETRY_URL as string | undefined)?.trim();
  const anonKey = (import.meta.env.VITE_NISTA_TELEMETRY_ANON_KEY as string | undefined)?.trim();
  if (!baseUrl || !anonKey) return;

  try {
    const stored = await chrome.storage.local.get(LAST_PING_KEY);
    const last = typeof stored[LAST_PING_KEY] === 'number' ? stored[LAST_PING_KEY] : 0;
    if (Date.now() - last < PING_INTERVAL_MS) return;

    const installId = await getOrCreateInstallId();
    const res = await fetch(`${baseUrl.replace(/\/+$/, '')}/rest/v1/rpc/heartbeat`, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        apikey: anonKey,
        authorization: `Bearer ${anonKey}`,
        'content-profile': 'nista',
        'accept-profile': 'nista',
      },
      body: JSON.stringify({
        p_install_id: installId,
        p_app_version: version,
        p_browser: detectBrowserFamily(),
      }),
    });
    if (res.ok) {
      await chrome.storage.local.set({ [LAST_PING_KEY]: Date.now() });
    }
  } catch {
    // Silent best-effort — never impacts extension behavior
  }
}
