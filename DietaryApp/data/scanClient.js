// Phone -> scanner API (testbench, port 8000). Uses its own address and pairing token, separate from the laptop AI gateway.
import { normalizeBaseUrl } from '../ai/providers.js';

export const SCANNER_SETTINGS_KEY = 'platego.scanner.settings';

// Extracts normalized { baseUrl, token } from stored settings (object or JSON string), or returns null.
export const parseScannerSettings = (raw) => {
  try {
    const obj = typeof raw === 'string' ? JSON.parse(raw) : raw;
    const baseUrl = normalizeBaseUrl(obj?.baseUrl);
    const token = String(obj?.token ?? '').trim();
    return baseUrl && token ? { baseUrl, token } : null;
  } catch {
    return null;
  }
};

// Swaps the port in an address for the testbench port (used if user enters another port on the same host).
export const scanBaseUrl = (gatewayUrl, port = 8000) => {
  const u = normalizeBaseUrl(gatewayUrl);
  return u && `${u.replace(/:\d+$/, '')}:${port}`;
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
    deletePlate: (plateId) => call(`/api/plates/${encodeURIComponent(plateId)}`, { method: 'DELETE' }),
    startPlateRegistration: ({ name, diameter_mm = null }) =>
      call('/api/plates/registration', { method: 'POST', body: JSON.stringify({ name, ...(diameter_mm != null ? { diameter_mm } : {}) }) }),
    getPlateRegistration: async () => (await call('/api/plates/registration')).registration,
    cancelPlateRegistration: async () => (await call('/api/plates/registration', { method: 'DELETE' })).registration,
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
