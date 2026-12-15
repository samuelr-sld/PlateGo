import test from 'node:test';
import assert from 'node:assert/strict';
import {
  validatePlateRegistration, needsPlateChoice, platePickerOptions, formatPlateDiameter, normalizePlateArea,
} from './plates.js';
import { createScanClient } from '../data/scanClient.js';

test('validatePlateRegistration trims name, parses optional cm diameter to mm, and rejects bad inputs', () => {
  assert.deepEqual(validatePlateRegistration({ name: '  White dinner plate  ', diameterCm: '' }), {
    errors: [], value: { name: 'White dinner plate', diameter_mm: null },
  });
  assert.deepEqual(validatePlateRegistration({ name: 'Bowl', diameterCm: '18,5' }), {
    errors: [], value: { name: 'Bowl', diameter_mm: 185 },
  });
  assert.equal(validatePlateRegistration({ name: '   ', diameterCm: '' }).errors.length, 1);
  assert.equal(validatePlateRegistration({ name: 'x'.repeat(61), diameterCm: '' }).errors.length, 1);
  assert.equal(validatePlateRegistration({ name: 'Bowl', diameterCm: '0' }).errors.length, 1);
  assert.equal(validatePlateRegistration({ name: 'Bowl', diameterCm: '65' }).errors.length, 1);
  assert.equal(validatePlateRegistration({ name: 'Bowl', diameterCm: 'abc' }).errors.length, 1);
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
  assert.deepEqual(await client.deletePlate('p1'), { deleted: 'p1' });
  await assert.rejects(
    client.startPlateRegistration({ name: 'Dinner', diameter_mm: 260 }),
    (err) => err.status === 409 && err.code === 'scale_busy' && /a scan is in progress/.test(err.message)
  );
  assert.deepEqual(await client.getPlateRegistration(), { status: 'waiting' });
  assert.deepEqual(await client.cancelPlateRegistration(), { status: 'waiting' });
  assert.ok(seen.every((s) => s.auth === 'Bearer tok'));
  assert.deepEqual(seen.map((s) => [s.method, s.url.replace('http://laptop:8000', '')]), [
    ['GET', '/api/plates'],
    ['DELETE', '/api/plates/p1'],
    ['POST', '/api/plates/registration'],
    ['GET', '/api/plates/registration'],
    ['DELETE', '/api/plates/registration'],
  ]);
});
