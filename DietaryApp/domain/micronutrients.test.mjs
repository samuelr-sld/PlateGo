import test from 'node:test';
import assert from 'node:assert/strict';
import {
  MICRO_FIELDS, MICRO_GROUPS, MICRO_META,
  extractMicros, formatMicroValue, mealMicroSummary, microsForServing, summarizeMicronutrients,
} from './micronutrients.js';
import { validateMeal } from './meal.js';
import { scanToDraft, applyCandidate } from './scan.js';
import { parseDraft, toDraft } from './mealForm.js';
import { openNodeDb } from '../data/nodeSqliteAdapter.mjs';
import { migrate, MIGRATIONS } from '../data/schema.js';
import { createMealRepository } from '../data/mealRepository.js';
import { createSyncEngine } from '../data/sync.js';

const fullPer100g = (scale = 1) => ({
  calories: 150, protein: 10, carbs: 20, fat: 3,
  fiber_g: 2.5 * scale, sugars_g: 1.2 * scale, sat_fat_g: 0.8 * scale, cholesterol_mg: 35 * scale,
  sodium_mg: 120 * scale, potassium_mg: 280 * scale, calcium_mg: 40 * scale, iron_mg: 1.8 * scale, magnesium_mg: 30 * scale, zinc_mg: 1.5 * scale,
  vit_a_ug: 50 * scale, vit_c_mg: 12 * scale, vit_d_ug: 2.2 * scale, vit_e_mg: 0.9 * scale, vit_k_ug: 18 * scale, vit_b12_ug: 0.6 * scale, folate_ug: 25 * scale,
});

const makeItem = (id, grams, per100g) => ({ id, name: `food-${id}`, grams, per100g });
const makeMeal = (id, dayKey, items, extra = {}) => ({
  id,
  loggedAt: dayKey ? Date.parse(`${dayKey}T12:00:00Z`) : null,
  tzOffsetMin: dayKey ? 0 : null,
  dayKey,
  category: 'lunch',
  items,
  source: { kind: 'manual' },
  revision: { rev: 1, updatedAt: 1 },
  deletedAt: null,
  ...extra,
});

test('defines all 17 micronutrients across 3 groups with g/mg/µg units', () => {
  assert.equal(MICRO_FIELDS.length, 17);
  assert.deepEqual(MICRO_GROUPS.map((g) => g.title), ['Other nutrients', 'Minerals', 'Vitamins']);
  assert.deepEqual(MICRO_GROUPS.map((g) => g.fields.length), [4, 6, 7]);
  assert.equal(MICRO_META.fiber_g.unit, 'g');
  assert.equal(MICRO_META.sodium_mg.unit, 'mg');
  assert.equal(MICRO_META.vit_a_ug.unit, 'µg');
  assert.equal(MICRO_META.folate_ug.unit, 'µg');
});

test('scaling: micros scale by per100g * grams / 100 and round to 1 dp; zero stays 0; missing stays null', () => {
  const scaled = microsForServing({ ...fullPer100g(1), sat_fat_g: 0, vit_d_ug: null }, 150);
  assert.equal(scaled.fiber_g, 3.8); // 2.5 * 1.5 = 3.75 -> 3.8
  assert.equal(scaled.potassium_mg, 420);
  assert.equal(scaled.vit_a_ug, 75);
  assert.equal(scaled.sat_fat_g, 0);
  assert.equal(scaled.vit_d_ug, null);
  assert.equal(scaled.folate_ug, 37.5);

  assert.throws(() => microsForServing({ fiber_g: -1 }, 100), RangeError);
  assert.throws(() => microsForServing({ sodium_mg: NaN }, 100), RangeError);
  assert.throws(() => microsForServing({ vit_c_mg: '5' }, 100), RangeError);

  const badMeal = makeMeal('m1', '2026-10-12', [makeItem('i1', 100, { calories: 100, protein: 1, carbs: 1, fat: 1, fiber_g: -2 })]);
  assert.ok(validateMeal(badMeal).length > 0);
});

test('sums foods that have known values across a meal; unknown only when no food has data', () => {
  const p1 = fullPer100g(1); // 100g -> fiber 2.5, vit_c 12
  const p2 = fullPer100g(2); // 50g  -> fiber 2.5, vit_c 12
  const complete = mealMicroSummary([makeItem('1', 100, p1), makeItem('2', 50, p2)]);
  assert.equal(complete.completeCount, 17);
  assert.equal(complete.nutrients.fiber_g.total, 5);
  assert.equal(complete.nutrients.vit_c_mg.total, 24);
  assert.equal(formatMicroValue(complete.nutrients.vit_c_mg, 'mg'), '24 mg');

  const partialFood = { calories: 100, protein: 1, carbs: 1, fat: 1, fiber_g: 3, vit_c_mg: null };
  const manualFood = { calories: 200, protein: 2, carbs: 2, fat: 2 };
  const twoItems = mealMicroSummary([makeItem('1', 100, p1), makeItem('2', 100, partialFood)]);
  assert.equal(twoItems.totalFoods, 2);
  assert.equal(twoItems.completeCount, 17);
  assert.equal(twoItems.nutrients.fiber_g.total, 5.5);
  assert.equal(twoItems.nutrients.vit_c_mg.total, 12);
  assert.equal(twoItems.nutrients.vit_c_mg.knownFoods, 1);
  assert.equal(twoItems.nutrients.vit_c_mg.missingFoods, 1);
  assert.equal(formatMicroValue(twoItems.nutrients.vit_c_mg, 'mg'), '12 mg');

  const mixed = mealMicroSummary([makeItem('1', 100, p1), makeItem('2', 100, partialFood), makeItem('3', 100, manualFood)]);
  assert.equal(mixed.totalFoods, 3);
  assert.equal(mixed.completeCount, 17);
  assert.equal(mixed.nutrients.fiber_g.total, 5.5);
  assert.equal(mixed.nutrients.fiber_g.missingFoods, 1);
  assert.equal(mixed.nutrients.vit_c_mg.total, 12);
  assert.equal(mixed.nutrients.vit_c_mg.incomplete, true);
  assert.equal(mixed.nutrients.vit_c_mg.missingFoods, 2);
  assert.equal(formatMicroValue(mixed.nutrients.vit_c_mg, 'mg'), '12 mg');

  const noneKnown = mealMicroSummary([makeItem('3', 100, manualFood)]);
  assert.equal(noneKnown.completeCount, 0);
  assert.equal(noneKnown.nutrients.vit_c_mg.total, null);
  assert.equal(formatMicroValue(noneKnown.nutrients.vit_c_mg, 'mg'), '—');
});

test('page totals (summarizeMicronutrients): period filtering, averages per logged day, sums known foods', () => {
  const meals = [
    makeMeal('d1', '2026-10-12', [makeItem('1', 100, fullPer100g(1))]),
    makeMeal('d2', '2026-10-13', [makeItem('2', 200, fullPer100g(1))]),
    makeMeal('del', '2026-10-13', [makeItem('3', 100, { calories: 10, protein: 1, carbs: 1, fat: 1 })], { deletedAt: 999 }),
    makeMeal('undated', null, [makeItem('4', 100, { calories: 10, protein: 1, carbs: 1, fat: 1 })]),
    makeMeal('outside', '2026-10-20', [makeItem('5', 100, fullPer100g(1))]),
  ];

  const week = summarizeMicronutrients(meals, { from: '2026-10-12', to: '2026-10-18' });
  assert.equal(week.mealCount, 2);
  assert.equal(week.foodCount, 2);
  assert.equal(week.loggedDays, 2);
  assert.equal(week.nutrients.fiber_g.total, 7.5);
  assert.equal(week.nutrients.fiber_g.perLoggedDay, 3.8); // 7.5 / 2 = 3.75 -> 3.8
  assert.equal(week.nutrients.folate_ug.total, 75);
  assert.equal(week.nutrients.folate_ug.perLoggedDay, 37.5);

  // Adding a manual food without micros still sums the foods that DO have data.
  const mixed = summarizeMicronutrients([
    ...meals,
    makeMeal('d3', '2026-10-14', [makeItem('6', 100, { calories: 250, protein: 5, carbs: 30, fat: 10 })]),
  ], { from: '2026-10-12', to: '2026-10-18' });
  assert.equal(mixed.foodCount, 3);
  assert.equal(mixed.nutrients.iron_mg.total, 5.4);
  assert.equal(mixed.nutrients.iron_mg.perLoggedDay, 1.8);
  assert.equal(mixed.nutrients.iron_mg.incomplete, true);
  assert.equal(mixed.nutrients.iron_mg.missingFoods, 1);
  assert.equal(formatMicroValue(mixed.nutrients.iron_mg, 'mg'), '5.4 mg');

  const empty = summarizeMicronutrients(meals, { from: '2026-11-01', to: '2026-11-07' });
  assert.equal(empty.foodCount, 0);
  assert.equal(empty.nutrients.iron_mg.total, null);
  assert.equal(empty.nutrients.iron_mg.incomplete, false);
  assert.equal(formatMicroValue(empty.nutrients.iron_mg, 'mg'), '—');
});

test('scan -> form draft -> SQLite -> HTTP sync preserves all 17 micros and clears when unmapped candidate chosen', async () => {
  const mappedCand = {
    label: 'salmon',
    taxonomy: 'foodseg103',
    source: 'yolo',
    confidence: 0.9,
    per_100g: {
      energy_kcal: 208, protein_g: 20, carbs_g: 0, fat_g: 13,
      ...Object.fromEntries(MICRO_FIELDS.map((k, idx) => [k, k === 'vit_k_ug' ? null : idx + 0.5])),
    },
  };
  const unmappedCand = { label: 'mystery_sauce', taxonomy: 'foodseg103', source: 'yolo', confidence: 0.4, per_100g: null };
  const scan = {
    scan_id: 'sc-micro-1',
    result_id: 'res-1',
    timestamp: '2026-10-12T10:00:00+00:00',
    status: 'ready',
    measured_total_grams: 200,
    tare_g: 0,
    net_grams: 200,
    suggested_grams: 200,
    foods: [{ region_id: 1, candidates: [mappedCand, unmappedCand] }],
  };

  // Switching to unmapped candidate drops micros rather than keeping previous candidate values.
  const d = scanToDraft(scan, Date.UTC(2026, 9, 12, 12, 0));
  assert.equal(d.items[0].micros.fiber_g, 0.5);
  assert.equal(d.items[0].micros.vit_k_ug, null);
  const switched = applyCandidate(d.items[0], unmappedCand);
  assert.equal(switched.micros, null);
  const switchedParsed = parseDraft({ ...d, items: [{ ...switched, calories: '100', protein: '1', carbs: '1', fat: '1' }] }, null, Date.UTC(2026, 9, 12, 18, 0));
  assert.equal(extractMicros(switchedParsed.input.items[0].per100g), null);

  // Keeping mapped candidate persists all 17 fields in SQLite and round-trips over HTTP sync.
  const now = Date.UTC(2026, 9, 12, 18, 0);
  const { errors, input } = parseDraft(d, null, now);
  assert.deepEqual(errors, []);

  const db1 = openNodeDb();
  const db2 = openNodeDb();
  await migrate(db1);
  await migrate(db2);
  const r1 = createMealRepository(db1);
  const r2 = createMealRepository(db2);
  await r1.setIdentity('u-micro');
  await r2.setIdentity('u-micro');

  const created = await r1.createMeal({ ...input, source: { kind: 'camera', ref: scan.scan_id } });
  assert.equal(created.micros.fiber_g, 1); // 0.5 * 200 / 100
  assert.equal(created.micros.vit_k_ug, null);

  const remote = new Map();
  let seq = 0;
  const fetchImpl = async (url, init = {}) => {
    const p = new URL(url);
    if ((init.method ?? 'GET') === 'POST') {
      const b = JSON.parse(init.body);
      remote.set(b.meal.id, { ...b.meal, rev: 1, lastEditId: b.editId, seq: ++seq });
      return { ok: true, status: 200, json: async () => ({ rev: 1 }) };
    }
    const after = Number(p.searchParams.get('after') ?? '0');
    const list = [...remote.values()].filter((x) => x.seq > after);
    return { ok: true, status: 200, json: async () => ({ meals: list, cursor: list.length ? list[list.length - 1].seq : null }) };
  };

  await createSyncEngine({ repo: r1, baseUrl: 'http://pi:8000', token: 't', uid: 'u-micro', fetchImpl }).push();
  await createSyncEngine({ repo: r2, baseUrl: 'http://pi:8000', token: 't', uid: 'u-micro', fetchImpl }).pull();

  const synced = await r2.getMeal(created.id);
  assert.equal(synced.items[0].per100g.folate_ug, 16.5);
  assert.equal(synced.micros.folate_ug, 33); // 16.5 * 200 / 100
  assert.equal(synced.micros.vit_k_ug, null);

  // Editing meal through MealForm preserves existing micros.
  const editDraft = toDraft(synced, now);
  editDraft.items[0].grams = '100';
  const updated = await r2.updateMeal(synced.id, synced.revision.rev, parseDraft(editDraft, synced, now).patch);
  assert.equal(updated.micros.folate_ug, 16.5);
});

test('SQLite v4 -> v5 migration adds meal_micros and leaves legacy meals unknown (null, never 0)', async () => {
  const db = openNodeDb();
  for (const [i, sql] of MIGRATIONS.slice(0, 4).entries()) {
    await db.withExclusiveTransactionAsync(async (t) => {
      await t.execAsync(sql);
      await t.execAsync(`PRAGMA user_version = ${i + 1}`);
    });
  }

  // Simulate an old v4 meal inserted before v5 existed (no meal_micros table yet).
  await db.runAsync(
    `INSERT INTO meals (id, owner_status, owner_uid, logged_at, tz_offset_min, day_key, category, items_json,
       calories, protein, carbs, fat, source_kind, source_ref, original_scan_json, rev, created_at, updated_at)
     VALUES (?, 'owned', ?, ?, 0, '2026-10-10', 'lunch', ?, 130, 2.7, 28, 0.3, 'manual', NULL, NULL, 1, 1000, 1000)`,
    ['old-m1', 'u1', Date.UTC(2026, 9, 10, 12), JSON.stringify([{ id: 'i1', name: 'rice', grams: 100, per100g: { calories: 130, protein: 2.7, carbs: 28, fat: 0.3 } }])]
  );

  const ver = await migrate(db);
  assert.equal(ver, MIGRATIONS.length);
  const tables = (await db.getAllAsync("SELECT name FROM sqlite_master WHERE type = 'table'")).map((r) => r.name);
  assert.ok(tables.includes('meal_micros'));

  const repo = createMealRepository(db);
  await repo.setIdentity('u1');
  const legacy = await repo.getMeal('old-m1');
  assert.equal(legacy.micros.fiber_g, null);
  assert.equal(legacy.micros.sodium_mg, null);
  assert.equal(legacy.micros.vit_c_mg, null);

  const legacySummary = mealMicroSummary(legacy.items);
  assert.equal(legacySummary.completeCount, 0);
  assert.equal(legacySummary.nutrients.fiber_g.incomplete, true);
  assert.equal(legacySummary.nutrients.fiber_g.missingFoods, 1);

  // Creating a meal after v5 populates meal_micros atomically.
  const fresh = await repo.createMeal({
    loggedAt: Date.UTC(2026, 9, 11, 12),
    tzOffsetMin: 0,
    category: 'dinner',
    items: [{ name: 'spinach', grams: 100, per100g: fullPer100g(1) }],
    source: { kind: 'manual' },
  });
  const storedRow = await db.getFirstAsync('SELECT * FROM meal_micros WHERE meal_id = ?', [fresh.id]);
  assert.ok(storedRow);
  assert.equal(JSON.parse(storedRow.micros_json).folate_ug, 25);
  assert.equal(JSON.parse(storedRow.missing_json).folate_ug, 0);
});
