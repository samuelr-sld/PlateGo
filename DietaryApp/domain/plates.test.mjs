import test from 'node:test';
import assert from 'node:assert/strict';
import {
  validatePlateRegistration, needsPlateChoice, platePickerOptions, formatPlateDiameter, normalizePlateArea,
  SHUTDOWN_CONFIRM, SHUTDOWN_MESSAGES, describeShutdownError, requestScannerShutdown,
} from './plates.js';
import { createScanClient, plateImageSource } from '../data/scanClient.js';

test('validatePlateRegistration trims plate name and rejects blank or overlong names', () => {
  assert.deepEqual(validatePlateRegistration({ name: '  White dinner plate  ' }), {
    errors: [], value: { name: 'White dinner plate' },
  });
  assert.equal(validatePlateRegistration({ name: '   ' }).errors.length, 1);
  assert.equal(validatePlateRegistration({ name: 'x'.repeat(61) }).errors.length, 1);
  assert.equal(formatPlateDiameter(null), null);
  assert.equal(formatPlateDiameter(260), '26 cm');
  assert.equal(formatPlateDiameter(185), '18.5 cm');
});

test('needsPlateChoice is true only for uncertain or none statuses', () => {
  assert.equal(needsPlateChoice({ plate: { status: 'uncertain' } }), true);
  assert.equal(needsPlateChoice({ plate: { status: 'none' } }), true);
  assert.equal(needsPlateChoice({ plate: { status: 'matched' } }), false);
  assert.equal(needsPlateChoice({ plate: { status: 'user_selected' } }), false);
  assert.equal(needsPlateChoice(null), false);
});

test('platePickerOptions prioritizes candidates, deduplicates allPlates, and flags too-heavy plates', () => {
  const c1 = { id: 'p1', name: 'Dinner', weight_g: 400 };
  const p2 = { id: 'p2', name: 'Heavy tray', weight_g: 600 };
  const scan = { measured_total_grams: 550, plate: { status: 'uncertain', candidates: [c1] } };
  const opts = platePickerOptions(scan, [c1, p2]);
  assert.deepEqual(opts.map((o) => [o.id, o.isCandidate, o.tooHeavy]), [
    ['p1', true, false],
    ['p2', false, true],
  ]);
});

test('normalizePlateArea preserves backend percentages, cm2, note, and empty flag verbatim', () => {
  assert.equal(normalizePlateArea(null), null);
  assert.equal(normalizePlateArea({ slices: [] }), null);
  const area = {
    plate_cm2: 530.9,
    food_pct: 62.5,
    note: 'Share of the plate each food covers in the photo. Area is not weight.',
    slices: [
      { region_id: 1, label: 'rice', plate_pct: 40.2, cm2: 213.4 },
      { region_id: 2, label: 'adobo', plate_pct: 22.3, cm2: 118.4 },
      { region_id: null, label: 'empty', plate_pct: 37.5, cm2: 199.1 },
    ],
  };
  const norm = normalizePlateArea(area);
  assert.equal(norm.plateCm2, 530.9);
  assert.equal(norm.foodPct, 62.5);
  assert.equal(norm.note, area.note);
  assert.deepEqual(norm.slices, [
    { key: '1', regionId: 1, label: 'rice', platePct: 40.2, cm2: 213.4, isEmpty: false },
    { key: '2', regionId: 2, label: 'adobo', platePct: 22.3, cm2: 118.4, isEmpty: false },
    { key: 'empty-2', regionId: null, label: 'empty', platePct: 37.5, cm2: 199.1, isEmpty: true },
  ]);
});

test('createScanClient plate methods call expected endpoints and surface server error messages', async () => {
  const seen = [];
  const client = createScanClient({
    baseUrl: 'http://laptop:8000',
    token: 'tok',
    fetchImpl: async (url, init) => {
      seen.push({ url, method: init.method ?? 'GET', body: init.body, auth: init.headers.Authorization });
      if (url.endsWith('/api/plates') && (!init.method || init.method === 'GET')) {
        return { ok: true, json: async () => ({ plates: [{ id: 'p1', name: 'Plate', weight_g: 300 }] }) };
      }
      if (url.endsWith('/api/plates/p1') && init.method === 'PATCH') {
        return { ok: true, json: async () => ({ id: 'p1', name: JSON.parse(init.body).name, weight_g: 300 }) };
      }
      if (url.endsWith('/api/plates/p1') && init.method === 'DELETE') {
        return { ok: true, json: async () => ({ deleted: 'p1' }) };
      }
      if (url.endsWith('/api/plates/registration') && init.method === 'POST') {
        return { ok: false, status: 409, json: async () => ({ error: { code: 'scale_busy', message: 'a scan is in progress' } }) };
      }
      if (url.endsWith('/api/plates/registration')) {
        return { ok: true, json: async () => ({ registration: { status: 'waiting' } }) };
      }
      return { ok: true, json: async () => ({}) };
    },
  });

  assert.equal((await client.listPlates())[0].id, 'p1');
  assert.deepEqual(await client.renamePlate('p1', 'White plate'), { id: 'p1', name: 'White plate', weight_g: 300 });
  assert.deepEqual(await client.deletePlate('p1'), { deleted: 'p1' });
  await assert.rejects(
    client.startPlateRegistration(),
    (err) => err.status === 409 && err.code === 'scale_busy' && /a scan is in progress/.test(err.message)
  );
  assert.deepEqual(await client.getPlateRegistration(), { status: 'waiting' });
  assert.deepEqual(await client.cancelPlateRegistration(), { status: 'waiting' });
  assert.ok(seen.every((s) => s.auth === 'Bearer tok'));
  assert.equal(seen[1].body, JSON.stringify({ name: 'White plate' }));
  assert.equal(seen[3].body, '{}');
  assert.deepEqual(seen.map((s) => [s.method, s.url.replace('http://laptop:8000', '')]), [
    ['GET', '/api/plates'],
    ['PATCH', '/api/plates/p1'],
    ['DELETE', '/api/plates/p1'],
    ['POST', '/api/plates/registration'],
    ['GET', '/api/plates/registration'],
    ['DELETE', '/api/plates/registration'],
  ]);
});

test('plateImageSource builds authenticated image sources and returns null when missing', () => {
  assert.deepEqual(
    plateImageSource('http://laptop:8000', 'tok', '/api/plates/p1/image'),
    { uri: 'http://laptop:8000/api/plates/p1/image', headers: { Authorization: 'Bearer tok' } }
  );
  assert.deepEqual(
    plateImageSource('http://laptop:8000/', 'tok', 'api/plates/p1/image'),
    { uri: 'http://laptop:8000/api/plates/p1/image', headers: { Authorization: 'Bearer tok' } }
  );
  assert.equal(plateImageSource('http://laptop:8000', 'tok', null), null);
  assert.equal(plateImageSource('http://laptop:8000', 'tok', undefined), null);
  assert.equal(plateImageSource('http://laptop:8000', 'tok', ''), null);
  assert.equal(plateImageSource('http://laptop:8000', 'tok', '   '), null);
  assert.equal(plateImageSource('', 'tok', '/api/plates/p1/image'), null);
  assert.deepEqual(
    plateImageSource('http://laptop:8000', 'tok', 'http://laptop:8000/api/plates/p1/image'),
    { uri: 'http://laptop:8000/api/plates/p1/image', headers: { Authorization: 'Bearer tok' } }
  );
  assert.deepEqual(
    plateImageSource('http://laptop:8000', 'tok', 'https://cdn.example.com/plate.png'),
    { uri: 'https://cdn.example.com/plate.png', headers: {} }
  );

  const client = createScanClient({ baseUrl: 'http://laptop:8000', token: 'tok' });
  assert.deepEqual(
    client.plateImageSource('/api/plates/p1/image'),
    { uri: 'http://laptop:8000/api/plates/p1/image', headers: { Authorization: 'Bearer tok' } }
  );
  assert.equal(client.plateImageSource(null), null);
});

test('createScanClient.shutdownScanner handles 202, 401, 404, and 405 with Bearer token and no body', async () => {
  const seen = [];
  let nextStatus = 202;
  let nextBody = { status: 'shutting_down' };
  const client = createScanClient({
    baseUrl: 'http://pi:8000',
    token: 'tok-pi',
    fetchImpl: async (url, init) => {
      seen.push({ url, method: init.method, body: init.body, auth: init.headers.Authorization });
      return {
        ok: nextStatus >= 200 && nextStatus < 300,
        status: nextStatus,
        json: async () => nextBody,
      };
    },
  });

  const okRes = await client.shutdownScanner();
  assert.deepEqual(okRes, { status: 'shutting_down' });
  assert.deepEqual(seen[0], {
    url: 'http://pi:8000/api/system/shutdown',
    method: 'POST',
    body: undefined,
    auth: 'Bearer tok-pi',
  });

  nextStatus = 401;
  nextBody = { error: { code: 'unauthorized', message: 'Invalid token' } };
  await assert.rejects(
    client.shutdownScanner(),
    (err) => err.status === 401 && /Invalid token/.test(err.message)
  );

  nextStatus = 404;
  nextBody = { error: { message: 'Not found' } };
  await assert.rejects(
    client.shutdownScanner(),
    (err) => err.status === 404 && describeShutdownError(err) === SHUTDOWN_MESSAGES.unsupported
  );

  nextStatus = 405;
  nextBody = {};
  await assert.rejects(
    client.shutdownScanner(),
    (err) => err.status === 405 && describeShutdownError(err) === SHUTDOWN_MESSAGES.unsupported
  );
});

test('requestScannerShutdown confirms before shutting down and maps outcomes', async () => {
  let confirmArg = null;
  let called = 0;
  const cancelled = await requestScannerShutdown({
    confirm: async (opts) => { confirmArg = opts; return false; },
    shutdown: async () => { called += 1; },
  });
  assert.deepEqual(confirmArg, SHUTDOWN_CONFIRM);
  assert.equal(confirmArg.message, 'To turn it on again you must unplug its power and plug it back in.');
  assert.equal(confirmArg.cancelLabel, 'Cancel');
  assert.equal(confirmArg.confirmLabel, 'Turn off');
  assert.equal(called, 0);
  assert.deepEqual(cancelled, { status: 'cancelled' });

  const ok = await requestScannerShutdown({
    confirm: async () => true,
    shutdown: async () => { called += 1; return { status: 'shutting_down' }; },
  });
  assert.equal(called, 1);
  assert.deepEqual(ok, {
    status: 'shutting_down',
    message: 'Scanner is turning off. Wait 20 seconds before unplugging it.',
  });

  const unsupported = await requestScannerShutdown({
    confirm: async () => true,
    shutdown: async () => { const err = new Error('scan API 404'); err.status = 404; throw err; },
  });
  assert.deepEqual(unsupported, {
    status: 'error',
    message: "This scanner can't be turned off from the app.",
  });

  const offline = await requestScannerShutdown({
    confirm: async () => true,
    shutdown: async () => { throw new TypeError('Network request failed'); },
  });
  assert.deepEqual(offline, {
    status: 'error',
    message: SHUTDOWN_MESSAGES.offline,
  });
});
