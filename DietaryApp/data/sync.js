// Bidirectional sync between the local SQLite diary and the testbench /api/sync/{uid}/meals API.
// Push: each outbox row POSTs the meal with its baseRemoteRev and sentEditIds (optimistic concurrency,
// idempotent by editId). Pull: pages ordered by numeric seq from a durable cursor { seq }.

export class SyncConflict extends Error {
  constructor(remote) {
    super(`meal ${remote.id} changed on the backup server`);
    this.remote = remote;
  }
}

const toRemote = (m, uid) => ({
  id: m.id,
  ownerUid: uid,
  loggedAt: m.loggedAt,
  tzOffsetMin: m.tzOffsetMin,
  dayKey: m.dayKey,
  category: m.category,
  items: m.items,
  source: { kind: m.source.kind, ref: m.source.ref ?? null },
  originalScan: m.originalScan ?? null,
  createdAt: m.createdAt,
  deletedAt: m.deletedAt,
});

export const createSyncEngine = ({
  repo,
  baseUrl,
  token,
  uid,
  pageSize = 100,
  fetchImpl = fetch,
  timeoutMs = 10000,
  now = () => Date.now(),
}) => {
  const root = String(baseUrl ?? '').replace(/\/+$/, '');

  const call = async (path, init = {}) => {
    const c = new AbortController();
    const timer = setTimeout(() => c.abort(), timeoutMs);
    try {
      const headers = { Authorization: `Bearer ${token}`, ...(init.headers ?? {}) };
      if (init.body != null) headers['Content-Type'] = 'application/json';
      return await fetchImpl(`${root}${path}`, { ...init, signal: c.signal, headers });
    } finally {
      clearTimeout(timer);
    }
  };

  const pushOne = async (mealId) => {
    const p = await repo.beginPush(uid, mealId);
    if (!p) return null;
    let rev;
    try {
      const res = await call(`/api/sync/${encodeURIComponent(uid)}/meals/${encodeURIComponent(mealId)}`, {
        method: 'POST',
        body: JSON.stringify({
          meal: toRemote(p.meal, uid),
          editId: p.editId,
          baseRemoteRev: p.baseRemoteRev ?? null,
          sentEditIds: p.sentEditIds ?? [],
        }),
      });
      if (res.status === 409) {
        const data = await res.json();
        throw new SyncConflict(data.remote);
      }
      if (!res.ok) {
        const data = await res.json().catch(() => null);
        const err = new Error(data?.error?.message || data?.detail || `sync API ${res.status}`);
        err.status = res.status;
        err.code = data?.error?.code ?? data?.error ?? `http_${res.status}`;
        throw err;
      }
      rev = (await res.json()).rev;
    } catch (e) {
      if (e instanceof SyncConflict) {
        await repo.recordConflict(uid, mealId, e.remote);
        return 'conflict';
      }
      await repo.failPush(uid, mealId, e?.code ?? e?.message, now());
      throw e;
    }
    await repo.ackPush(uid, mealId, p.editId, rev);
    return 'pushed';
  };

  const push = async () => {
    const s = { pushed: 0, conflicts: 0 };
    // A network error aborts the round (the failed row gets its backoff); the rest keep their schedule.
    for (const id of await repo.duePushes(uid, now())) {
      const r = await pushOne(id);
      if (r === 'pushed') s.pushed++;
      if (r === 'conflict') s.conflicts++;
    }
    return s;
  };

  const pull = async () => {
    const s = { pulled: 0, applied: 0, conflicts: 0 };
    let cursor = await repo.getPullCursor(uid);
    for (;;) {
      const after = typeof cursor?.seq === 'number' ? cursor.seq : 0;
      const res = await call(`/api/sync/${encodeURIComponent(uid)}/meals?after=${after}&limit=${pageSize}`);
      if (!res.ok) {
        const data = await res.json().catch(() => null);
        const err = new Error(data?.error?.message || data?.detail || `sync API ${res.status}`);
        err.status = res.status;
        err.code = data?.error?.code ?? `http_${res.status}`;
        throw err;
      }
      const data = await res.json();
      const meals = Array.isArray(data?.meals) ? data.meals : [];
      if (!meals.length || data.cursor == null) break;
      cursor = { seq: data.cursor };
      const r = await repo.applyRemotePage(uid, meals, cursor);
      s.pulled += meals.length;
      s.applied += r.applied;
      s.conflicts += r.conflicts;
      if (meals.length < pageSize) break;
    }
    return s;
  };

  return {
    push,
    pull,
    async syncOnce() {
      const a = await push();
      const b = await pull();
      return { pushed: a.pushed, pulled: b.pulled, applied: b.applied, conflicts: a.conflicts + b.conflicts };
    },
  };
};

// Runs sync rounds one at a time: now, after local changes (debounced) and on an interval.
// stop() prevents further rounds; a round already running finishes, and its local writes are
// refused by the repository if the identity changed meanwhile.
export const startAutoSync = ({
  repo,
  baseUrl,
  token,
  uid,
  onStatus = () => {},
  intervalMs = 30000,
  debounceMs = 1500,
  fetchImpl = fetch,
}) => {
  const engine = createSyncEngine({ repo, baseUrl, token, uid, fetchImpl });
  let stopped = false;
  let running = false;
  let again = false;
  let debounce = null;

  const run = async () => {
    if (stopped) return;
    if (running) {
      again = true;
      return;
    }
    running = true;
    onStatus({ state: 'syncing' });
    try {
      const r = await engine.syncOnce();
      if (!stopped) onStatus({ state: 'idle', lastSyncAt: Date.now(), ...r });
    } catch (e) {
      if (!stopped) onStatus({ state: 'error', error: e?.code ?? e?.message ?? String(e) });
    }
    running = false;
    if (again) {
      again = false;
      run();
    }
  };

  const kick = () => {
    clearTimeout(debounce);
    debounce = setTimeout(run, debounceMs);
  };
  const offChange = repo.onChange(kick);
  const interval = setInterval(run, intervalMs);
  run();

  return {
    syncNow: run,
    stop() {
      stopped = true;
      clearTimeout(debounce);
      clearInterval(interval);
      offChange();
    },
  };
};
