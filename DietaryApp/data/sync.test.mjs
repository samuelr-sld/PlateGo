import test from 'node:test';
import assert from 'node:assert/strict';
import { openNodeDb } from './nodeSqliteAdapter.mjs';
import { migrate } from './schema.js';
import { createMealRepository } from './mealRepository.js';
import { createSyncEngine } from './sync.js';
import { parseScannerSettings, SCANNER_SETTINGS_KEY } from './scanClient.js';

const T = Date.UTC(2026, 9, 10, 12);
const rice = (grams = 150) => ({ name: 'rice', grams, per100g: { calories: 130, protein: 2.7, carbs: 28, fat: 0.3 } });
const input = (over = {}) => ({
  loggedAt: T,
  tzOffsetMin: 480,
  category: 'lunch',
  items: [rice()],
  source: { kind: 'manual' },
  ...over,
});

const device = async (uid) => {
  const db = openNodeDb();
  await migrate(db);
  const repo = createMealRepository(db);
  if (uid) await repo.setIdentity(uid);
  return { db, repo };
};

// In-memory mock implementing the exact testbench/sync_store.py contract.
const makeSyncServer = ({ expectedToken = 'scanner-tok' } = {}) => {
  const rows = new Map(); // `${uid}:${mealId}` -> { seq, rev, lastEditId, meal }
  let nextSeq = 0;
  const requests = [];
  let inject = null; // optional (reqInfo) => response override

  const jsonRes = (status, body) => ({
    ok: status >= 200 && status < 300,
    status,
    json: async () => body,
  });

  const fetchImpl = async (url, init = {}) => {
    const parsed = new URL(url);
    requests.push({ method: init.method ?? 'GET', path: parsed.pathname, query: parsed.search, auth: init.headers?.Authorization });

    if (init.headers?.Authorization !== `Bearer ${expectedToken}`) {
      return jsonRes(401, { error: { code: 'unauthorized', message: 'bad token' } });
    }
    if (inject) {
      const override = inject({ url, init, path: parsed.pathname });
      inject = null;
      if (override instanceof Error) throw override;
      if (override) return override;
    }

    const postMatch = parsed.pathname.match(/^\/api\/sync\/([^/]+)\/meals\/([^/]+)$/);
    if ((init.method ?? 'GET') === 'POST' && postMatch) {
      const uid = decodeURIComponent(postMatch[1]);
      const mealId = decodeURIComponent(postMatch[2]);
      const body = JSON.parse(init.body);
      assert.ok(!('originalScanJson' in body.meal), 'originalScan must be sent as plain object, not originalScanJson');

      const key = `${uid}:${mealId}`;
      const cur = rows.get(key);
      if (cur && cur.lastEditId === body.editId) {
        return jsonRes(200, { rev: cur.rev });
      }
      if (cur && cur.rev !== body.baseRemoteRev && !(body.sentEditIds ?? []).includes(cur.lastEditId)) {
        return jsonRes(409, { error: 'conflict', remote: { ...cur.meal, rev: cur.rev, lastEditId: cur.lastEditId } });
      }
      const rev = cur ? cur.rev + 1 : 1;
      const seq = ++nextSeq;
      rows.set(key, {
        seq,
        rev,
        lastEditId: body.editId,
        meal: { ...body.meal, id: mealId, ownerUid: uid },
      });
      return jsonRes(200, { rev });
    }

    const getMatch = parsed.pathname.match(/^\/api\/sync\/([^/]+)\/meals$/);
    if ((init.method ?? 'GET') === 'GET' && getMatch) {
      const uid = decodeURIComponent(getMatch[1]);
      const after = Number(parsed.searchParams.get('after') ?? '0');
      const limit = Number(parsed.searchParams.get('limit') ?? '100');
      const matched = [...rows.values()]
        .filter((r) => r.meal.ownerUid === uid && r.seq > after)
        .sort((a, b) => a.seq - b.seq)
        .slice(0, limit);
      const meals = matched.map((r) => ({ ...r.meal, rev: r.rev, lastEditId: r.lastEditId }));
      return jsonRes(200, { meals, cursor: matched.length ? matched[matched.length - 1].seq : null });
    }

    return jsonRes(404, { error: 'not_found' });
  };

  return {
    fetchImpl,
    requests,
    rows,
    failNextWith: (errOrRes) => { inject = () => errOrRes; },
    seed: (uid, meal, rev = 1, lastEditId = 'seed') => {
      const seq = ++nextSeq;
      rows.set(`${uid}:${meal.id}`, { seq, rev, lastEditId, meal: { ...meal, ownerUid: uid } });
    },
  };
};

test('HTTP transport: push 200 with Bearer token and plain originalScan, then pull on second device', async () => {
  const srv = makeSyncServer();
  const a = await device('u1');
  const b = await device('u1');

  const scanPayload = { boxes: [[1, 2], [3, 4]], score: 0.9 };
  const m = await a.repo.createMeal(input({ source: { kind: 'camera', ref: 's1' }, originalScan: scanPayload }));

  const engineA = createSyncEngine({ repo: a.repo, baseUrl: 'http://pi.local:8000/', token: 'scanner-tok', uid: 'u1', fetchImpl: srv.fetchImpl });
  const rA = await engineA.syncOnce();
  assert.deepEqual(rA, { pushed: 1, pulled: 1, applied: 0, conflicts: 0 });
  assert.equal((await a.repo.listOutbox()).length, 0);
  assert.equal((await a.repo.getMeal(m.id)).remoteRev, 1);
  assert.equal(srv.requests[0].auth, 'Bearer scanner-tok');
  assert.equal(srv.requests[0].path, `/api/sync/u1/meals/${m.id}`);

  const engineB = createSyncEngine({ repo: b.repo, baseUrl: 'http://pi.local:8000', token: 'scanner-tok', uid: 'u1', fetchImpl: srv.fetchImpl });
  const rB = await engineB.syncOnce();
  assert.deepEqual(rB, { pushed: 0, pulled: 1, applied: 1, conflicts: 0 });
  const onB = await b.repo.getMeal(m.id);
  assert.deepEqual(onB.originalScan, scanPayload);
  assert.equal(onB.remoteRev, 1);
});

test('HTTP transport: 409 conflict records conflict and resolves cleanly with local or cloud', async () => {
  const srv = makeSyncServer();
  const a = await device('u1');
  const b = await device('u1');

  const m = await a.repo.createMeal(input());
  const engineA = createSyncEngine({ repo: a.repo, baseUrl: 'http://pi.local:8000', token: 'scanner-tok', uid: 'u1', fetchImpl: srv.fetchImpl });
  const engineB = createSyncEngine({ repo: b.repo, baseUrl: 'http://pi.local:8000', token: 'scanner-tok', uid: 'u1', fetchImpl: srv.fetchImpl });

  await engineA.syncOnce();
  await engineB.syncOnce();

  // Both update concurrently offline; B pushes first (rev 2), then A pushes stale base 1 -> 409.
  await b.repo.updateMeal(m.id, 1, { category: 'dinner' });
  await engineB.push();

  await a.repo.updateMeal(m.id, 1, { category: 'snack' });
  const res = await engineA.push();
  assert.deepEqual(res, { pushed: 0, conflicts: 1 });

  const conflicts = await a.repo.listConflicts();
  assert.equal(conflicts.length, 1);
  assert.equal(conflicts[0].remote.category, 'dinner');
  assert.equal(conflicts[0].remoteRev, 2);

  await a.repo.resolveConflict(conflicts[0].id, 'local');
  const res2 = await engineA.push();
  assert.deepEqual(res2, { pushed: 1, conflicts: 0 });
  assert.equal((await a.repo.getMeal(m.id)).remoteRev, 3);

  // Pull on B brings rev 3 cleanly.
  await engineB.pull();
  assert.equal((await b.repo.getMeal(m.id)).category, 'snack');
});

test('HTTP transport: lost-ack retry, sentEditIds rebase, and HTTP failure backoff', async () => {
  const srv = makeSyncServer();
  const nowRef = { ms: 10000 };
  const a = await device('u1');
  const engine = createSyncEngine({
    repo: a.repo,
    baseUrl: 'http://pi.local:8000',
    token: 'scanner-tok',
    uid: 'u1',
    fetchImpl: srv.fetchImpl,
    now: () => nowRef.ms,
  });

  const m = await a.repo.createMeal(input());

  // 1) Network failure triggers backoff and keeps outbox row.
  srv.failNextWith(new Error('network_down'));
  await assert.rejects(engine.push(), /network_down/);
  const ob1 = await a.repo.listOutbox();
  assert.equal(ob1.length, 1);
  assert.equal(ob1[0].attempts, 1);
  assert.ok(ob1[0].next_attempt_at > nowRef.ms);
  assert.equal((await engine.push()).pushed, 0); // skipped until backoff elapses

  // Advance clock past backoff (2000ms)
  nowRef.ms += 5000;

  // 2) Server saves rev 1, but client does not see the 200 (simulated via lost ack on server then retry with same editId):
  await engine.push(); // push succeeds at rev 1
  // Simulate lost ack scenario where server already stored 'e-lost' at rev 2 and client retries same editId:
  await a.repo.updateMeal(m.id, 1, { category: 'dinner' });
  const ob2 = await a.repo.listOutbox();
  const editId = ob2[0].edit_id;
  srv.rows.get(`u1:${m.id}`).rev = 2;
  srv.rows.get(`u1:${m.id}`).lastEditId = editId;
  srv.rows.get(`u1:${m.id}`).meal.category = 'dinner';
  // Same editId returns rev 2 idempotently:
  assert.deepEqual(await engine.push(), { pushed: 1, conflicts: 0 });
  assert.equal((await a.repo.getMeal(m.id)).remoteRev, 2);

  // 3) Unacked edit in sent_edits prevents false 409 when user edits again offline.
  await a.repo.updateMeal(m.id, 2, { category: 'breakfast' });
  const firstPending = (await a.repo.listOutbox())[0].edit_id;
  // Simulate push 1 sent (saved in sent_edits) and accepted by server, then lost response before ack:
  await a.repo.beginPush('u1', m.id);
  srv.rows.get(`u1:${m.id}`).rev = 3;
  srv.rows.get(`u1:${m.id}`).lastEditId = firstPending;
  // User edits again locally before ack -> new edit_id in outbox, baseRemoteRev still 2, sentEditIds contains firstPending.
  await a.repo.updateMeal(m.id, 3, { category: 'lunch' });
  assert.deepEqual(await engine.push(), { pushed: 1, conflicts: 0 });
  assert.equal((await a.repo.getMeal(m.id)).remoteRev, 4);
});

test('HTTP transport: paging by numeric seq cursor and deletedAt tombstones', async () => {
  const srv = makeSyncServer();
  const b = await device('u1');

  for (let i = 0; i < 5; i++) {
    srv.seed('u1', {
      id: `m-${i}`,
      loggedAt: T + i * 1000,
      tzOffsetMin: 480,
      dayKey: '2026-10-10',
      category: 'lunch',
      items: [{ id: `it-${i}`, ...rice() }],
      source: { kind: 'manual', ref: null },
      originalScan: null,
      createdAt: T,
      deletedAt: i === 4 ? T + 9000 : null,
    }, 1, `e-${i}`);
  }

  const engine = createSyncEngine({
    repo: b.repo,
    baseUrl: 'http://pi.local:8000',
    token: 'scanner-tok',
    uid: 'u1',
    pageSize: 2,
    fetchImpl: srv.fetchImpl,
  });

  const pulled = await engine.pull();
  assert.deepEqual(pulled, { pulled: 5, applied: 5, conflicts: 0 });
  assert.deepEqual(srv.requests.map((r) => r.query), ['?after=0&limit=2', '?after=2&limit=2', '?after=4&limit=2']);
  assert.deepEqual(await b.repo.getPullCursor('u1'), { seq: 5 });
  assert.equal((await b.repo.listMeals()).length, 4);
  assert.equal((await b.repo.getMeal('m-4')).deletedAt, T + 9000);
});

test('Migration: reuses prior owner id, clears Firestore cursor, re-queues non-sample meals once', async () => {
  const { db, repo } = await device('old-fb-uid');
  const active = await repo.createMeal(input());
  const del = await repo.createMeal(input());
  const deleted = await repo.deleteMeal(del.id, 1);
  const sample = await repo.createMeal(input({ source: { kind: 'sample' }, items: [{ ...rice(), name: 'SAMPLE oat' }] }));

  // Simulate state already synced with old Firestore backend: outbox empty, remote_rev set, Firestore cursor present.
  await db.runAsync('DELETE FROM outbox');
  await db.runAsync('UPDATE meals SET remote_rev = 4 WHERE id = ?', [active.id]);
  await db.runAsync('UPDATE meals SET remote_rev = 2 WHERE id = ?', [deleted.id]);
  await db.runAsync(
    "INSERT INTO sync_state (key, value) VALUES ('pull_cursor:old-fb-uid', ?)",
    [JSON.stringify({ s: 1700000000, n: 123, id: 'm1' })]
  );

  // Simulate app launch after Firestore removal.
  const freshRepo = createMealRepository(db);
  const res = await freshRepo.ensureLocalIdentity();
  assert.equal(res.uid, 'old-fb-uid');
  assert.equal(res.migrated, true);
  assert.equal(res.requeued, 2);
  assert.equal(await freshRepo.getPullCursor('old-fb-uid'), null);

  const visible = await freshRepo.listMeals();
  assert.deepEqual(visible.map((m) => m.id).sort(), [active.id, sample.id].sort());
  assert.equal((await freshRepo.getMeal(active.id)).remoteRev, null);

  const outbox = await freshRepo.listOutbox();
  assert.equal(outbox.length, 2);
  const byId = Object.fromEntries(outbox.map((o) => [o.meal_id, o]));
  assert.equal(byId[active.id].op, 'upsert');
  assert.equal(byId[active.id].base_remote_rev, null);
  assert.equal(byId[deleted.id].op, 'delete');

  // Next launch after setting new seq cursor and acking must NOT clear cursor or re-queue meals.
  await freshRepo.applyRemotePage('old-fb-uid', [], { seq: 12 });
  await freshRepo.ackPush('old-fb-uid', active.id, byId[active.id].edit_id, 1);
  const res2 = await createMealRepository(db).ensureLocalIdentity();
  assert.equal(res2.uid, 'old-fb-uid');
  assert.equal(res2.migrated, false);
  assert.equal(res2.requeued, 0);
  assert.deepEqual(await freshRepo.getPullCursor('old-fb-uid'), { seq: 12 });
  assert.equal((await freshRepo.listOutbox()).length, 1); // only deleted row remains
});

test('Migration: fresh install generates local UUID, adopts pending data, and persists', async () => {
  const { db, repo } = await device(null);
  const pendingMeal = await repo.createMeal(input());
  await repo.savePreferences(0, { goals: { calories: 2000 } });

  const res1 = await repo.ensureLocalIdentity();
  assert.match(res1.uid, /^[A-Za-z0-9_.:-]+$/);
  assert.equal(res1.adopted, 1);
  assert.equal((await repo.getMeal(pendingMeal.id)).ownerUid, res1.uid);
  assert.equal((await repo.getPreferences()).goals.calories, 2000);

  const repo2 = createMealRepository(db);
  const res2 = await repo2.ensureLocalIdentity();
  assert.equal(res2.uid, res1.uid);
  assert.equal(res2.migrated, false);
});

test('Separate scanner settings key and parser stay independent from AI assistant settings', () => {
  assert.equal(SCANNER_SETTINGS_KEY, 'platego.scanner.settings');
  assert.notEqual(SCANNER_SETTINGS_KEY, 'platego.assistant.settings');
  assert.deepEqual(parseScannerSettings({ baseUrl: 'http://192.168.1.50:8000/', token: ' tok-123 ' }), {
    baseUrl: 'http://192.168.1.50:8000',
    token: 'tok-123',
  });
  assert.deepEqual(parseScannerSettings('{"baseUrl":"http://pi.local:8000","token":"abc"}'), {
    baseUrl: 'http://pi.local:8000',
    token: 'abc',
  });
  assert.equal(parseScannerSettings({ baseUrl: 'http://192.168.1.50:8000', token: '   ' }), null);
  assert.equal(parseScannerSettings({ baseUrl: 'not a url', token: 'abc' }), null);
});
