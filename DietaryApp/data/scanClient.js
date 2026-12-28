// Phone -> scanner API (testbench, port 8000). Uses its own address and pairing token, separate from the laptop AI gateway.
import { normalizeBaseUrl } from '../ai/providers.js';

export const SCANNER_SETTINGS_KEY = 'platego.scanner.settings';
export const AI_SETTINGS_KEY = 'platego.assistant.settings';

// Expo inlines EXPO_PUBLIC_* at bundle time; both are empty unless DietaryApp/.env.local sets them.
export const PRESET_HOST = process.env.EXPO_PUBLIC_PLATEGO_HOST ?? '';
export const PRESET_TOKEN = process.env.EXPO_PUBLIC_PLATEGO_TOKEN ?? '';
// The scanner runs on the Raspberry Pi (its own Tailscale address); until then it shares the laptop's.
const SCANNER_HOST = process.env.EXPO_PUBLIC_PLATEGO_SCANNER_HOST || PRESET_HOST;
const PRESET_SCANNER = { baseUrl: SCANNER_HOST && `${SCANNER_HOST}:8000`, token: PRESET_TOKEN };
const PRESET_AI = { baseUrl: PRESET_HOST && `${PRESET_HOST}:8100`, token: PRESET_TOKEN };

// A saved home Wi-Fi address (changes with the router) is replaced by the fixed Tailscale preset, when one is set.
export const isStaleLanUrl = (url) => !!PRESET_HOST && /^https?:\/\/(192\.168\.|10\.|172\.(1[6-9]|2\d|3[01])\.)/.test(String(url ?? ''));

const parseEndpointSettings = (raw, fallback) => {
  try {
    // Nothing saved yet: use the fixed Tailscale address and token from DietaryApp/.env.local, if set.
    let obj = raw == null ? fallback : typeof raw === 'string' ? JSON.parse(raw) : raw;
    if (isStaleLanUrl(obj?.baseUrl)) obj = fallback;
    const baseUrl = normalizeBaseUrl(obj?.baseUrl);
    const token = String(obj?.token ?? '').trim();
    return baseUrl && token ? { baseUrl, token } : null;
  } catch {
    return null;
  }
};

// Extracts normalized { baseUrl, token } from stored scanner settings (object or JSON string), or returns null.
export const parseScannerSettings = (raw) => parseEndpointSettings(raw, PRESET_SCANNER);

// Extracts normalized { baseUrl, token } from stored AI gateway settings (object or JSON string), or returns null.
export const parseAiSettings = (raw) => parseEndpointSettings(raw, PRESET_AI);

// Swaps the port in an address for the testbench port (used if user enters another port on the same host).
export const scanBaseUrl = (gatewayUrl, port = 8000) => {
  const u = normalizeBaseUrl(gatewayUrl);
  return u && `${u.replace(/:\d+$/, '')}:${port}`;
};

// Turns a plate's `image_url` (e.g. "/api/plates/<id>/image") into a React Native <Image source> with auth headers, or null.
export const plateImageSource = (baseUrl, token, imageUrl) => {
  if (typeof imageUrl !== 'string') return null;
  const path = imageUrl.trim();
  if (!path) return null;
  const base = normalizeBaseUrl(baseUrl);
  const tok = String(token ?? '').trim();
  const headers = tok ? { Authorization: `Bearer ${tok}` } : {};
  if (/^https?:\/\//i.test(path)) {
    const sameOrigin = !!base && (path === base || path.startsWith(`${base}/`));
    return { uri: path, headers: sameOrigin ? headers : {} };
  }
  if (!base) return null;
  return { uri: `${base}${path.startsWith('/') ? path : `/${path}`}`, headers };
};

export const createScanClient = ({ baseUrl, token, fetchImpl = fetch, timeoutMs = 4000 }) => {
  const call = async (path, init = {}) => {
    const c = new AbortController();
    const timer = setTimeout(() => c.abort(), timeoutMs);
    try {
      const res = await fetchImpl(baseUrl + path, {
        ...init, signal: c.signal, headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
      });
      if (!res.ok) {
        const data = await res.json().catch(() => null);
        const err = new Error(data?.error?.message || `scan API ${res.status}`);
        err.status = res.status;
        err.code = data?.error?.code ?? null;
        throw err;
      }
      return await res.json();
    } finally {
      clearTimeout(timer);
    }
  };
  return {
    latest: async () => (await call('/api/scans/latest')).scan,
    acknowledge: (scanId, outcome) => call(`/api/scans/${encodeURIComponent(scanId)}/acknowledge`, { method: 'POST', body: JSON.stringify({ outcome }) }),
    listPlates: async () => (await call('/api/plates')).plates ?? [],
    renamePlate: (plateId, name) =>
      call(`/api/plates/${encodeURIComponent(plateId)}`, { method: 'PATCH', body: JSON.stringify({ name }) }),
    deletePlate: (plateId) => call(`/api/plates/${encodeURIComponent(plateId)}`, { method: 'DELETE' }),
    startPlateRegistration: () => call('/api/plates/registration', { method: 'POST', body: '{}' }),
    getPlateRegistration: async () => (await call('/api/plates/registration')).registration,
    cancelPlateRegistration: async () => (await call('/api/plates/registration', { method: 'DELETE' })).registration,
    shutdownScanner: () => call('/api/system/shutdown', { method: 'POST' }),
    plateImageSource: (imageUrl) => plateImageSource(baseUrl, token, imageUrl),
  };
};

// Polls for the newest unacknowledged scan and hands each scan_id to onScan once (processing scans wait for the next tick).
// canShow() false (a form is already open) leaves the scan unseen so it is offered later.
export const startScanPolling = ({ getClient, onScan, canShow = () => true, intervalMs = 2500 }) => {
  const seen = new Set();
  let stopped = false;
  let timer;
  const tick = async () => {
    try {
      const client = await getClient();
      const scan = client ? await client.latest() : null;
      if (scan && scan.status !== 'processing' && !seen.has(scan.scan_id) && canShow()) {
        seen.add(scan.scan_id);
        onScan(scan, client);
      }
    } catch { /* laptop unreachable or off: try again next tick */ }
    if (!stopped) timer = setTimeout(tick, intervalMs);
  };
  tick();
  return () => { stopped = true; clearTimeout(timer); };
};
