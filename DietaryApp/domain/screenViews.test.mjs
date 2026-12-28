import test from 'node:test';
import assert from 'node:assert/strict';
import {
  greeting, calorieBalance, fiberRow, microPreview, mealSections, plateInfo, registrationCountdown,
  formatDayHeading, groupMealsByDay,
} from './screenViews.js';

const DAY = '2026-12-12';
const item = (grams, per100g) => ({ id: `i${grams}`, name: 'x', grams, per100g });
const meal = (id, category, items, extra = {}) => ({
  id, category, dayKey: DAY, loggedAt: Number(id.replace(/\D/g, '')) || 1, deletedAt: null, items,
  totals: { calories: items.some((i) => i.per100g.calories == null) ? null : items.reduce((s, i) => s + i.per100g.calories * i.grams / 100, 0) },
  ...extra,
});

test('greeting follows the local hour boundaries and optional preferred name', () => {
  assert.equal(greeting(0), 'Good morning');
  assert.equal(greeting(11), 'Good morning'); // 11:59
  assert.equal(greeting(12), 'Good afternoon'); // 12:00
  assert.equal(greeting(17), 'Good afternoon'); // 17:59
  assert.equal(greeting(18), 'Good evening'); // 18:00
  assert.equal(greeting(23), 'Good evening');

  assert.equal(greeting(11, 'John'), 'Good morning, John');
  assert.equal(greeting(12, 'John'), 'Good afternoon, John');
  assert.equal(greeting(17, 'John'), 'Good afternoon, John');
  assert.equal(greeting(18, 'John'), 'Good evening, John');
  assert.equal(greeting(9, '   '), 'Good morning');
});

test('calorie balance: remaining, over, no goal, unknown total', () => {
  assert.deepEqual(calorieBalance({ total: 1500, goal: 2000 }), { hasGoal: true, total: 1500, goal: 2000, remaining: 500, over: 0 });
  assert.deepEqual(calorieBalance({ total: 2300, goal: 2000 }), { hasGoal: true, total: 2300, goal: 2000, remaining: 0, over: 300 });
  assert.equal(calorieBalance({ total: 900, goal: null }).hasGoal, false);
  assert.equal(calorieBalance({ total: null, goal: 2000 }).remaining, null);     // unknown is never shown as "2000 left"
});

test('fiber row uses fiber_g, the fiber goal, and sums foods with known values', () => {
  const full = [meal('m1', 'lunch', [item(200, { calories: 100, fiber_g: 3 })])];
  assert.deepEqual({ ...fiberRow(full, DAY, 30), fraction: undefined },
    { key: 'fiber', unit: 'g', total: 6, goal: 30, incomplete: false, missingFoods: 0, fraction: undefined, over: false });
  assert.equal(fiberRow(full, DAY, 30).fraction, 0.2);
  const partial = [...full, meal('m2', 'dinner', [item(100, { calories: 50, fiber_g: null })])];
  const r = fiberRow(partial, DAY, 30);
  assert.equal(r.total, 6);
  assert.equal(r.incomplete, true);
  assert.equal(r.fraction, 0.2);
  const none = [meal('m2', 'dinner', [item(100, { calories: 50, fiber_g: null })])];
  assert.equal(fiberRow(none, DAY, 30).total, null);
  assert.equal(fiberRow(none, DAY, 30).fraction, 0);
  assert.equal(fiberRow(full, DAY).goal, null);
});

test('micro preview: labels, units, unknown text', () => {
  const ms = [meal('m1', 'lunch', [item(100, { calories: 100, sodium_mg: 400, vit_c_mg: null })])];
  const p = Object.fromEntries(microPreview(ms, DAY).map((x) => [x.key, x]));
  assert.equal(p.sodium_mg.text, '400 mg');
  assert.equal(p.sodium_mg.label, 'Sodium');
  assert.equal(p.vit_c_mg.total, null);
  assert.equal(p.vit_c_mg.text, '—');
});

test('meal sections: fixed order, empty main meals kept, unknown only when used, kcal null if any unknown', () => {
  const ms = [
    meal('m3', 'lunch', [item(100, { calories: 300 })]),
    meal('m1', 'lunch', [item(100, { calories: 200 })]),
    meal('m2', 'breakfast', [item(100, { calories: null })]),
    meal('m4', 'dinner', [item(100, { calories: 500 })], { deletedAt: 5 }),
  ];
  const s = mealSections(ms);
  assert.deepEqual(s.map((x) => x.category), ['breakfast', 'lunch', 'dinner', 'snack']);
  assert.deepEqual(s[1].meals.map((m) => m.id), ['m1', 'm3']);                   // ordered by time
  assert.equal(s[1].kcal, 500);
  assert.equal(s[0].kcal, null);                                                    // unknown calories -> unknown section total
  assert.equal(s[2].empty, true);                                                   // deleted meal not shown
  assert.equal(mealSections([meal('m9', 'unknown', [item(1, { calories: 1 })])]).at(-1).category, 'unknown');
});

test('plate info never claims a tare that was not applied', () => {
  const scan = (plate, extra = {}) => ({ originalScan: { tareG: 400, netGrams: 250, measuredTotalGrams: 650, plate, ...extra } });
  const m = plateInfo(scan({ status: 'matched', plate: { name: 'White', weight_g: 400 } }));
  assert.deepEqual([m.status, m.tareApplied, m.plateName, m.tareG, m.netG], ['matched', true, 'White', 400, 250]);
  const u = plateInfo(scan({ status: 'uncertain', plate: null, candidates: [{ name: 'White' }] }));
  assert.deepEqual([u.tareApplied, u.plateName, u.tareG], [false, null, null]);
  assert.equal(plateInfo(scan({ status: 'none', plate: null })).tareApplied, false);
  assert.equal(plateInfo(scan(null)).status, 'none');                              // scans from before saved plates
  assert.equal(plateInfo(scan({ status: 'user_selected', plate: { name: 'Blue', weight_g: 300 } })).plateName, 'Blue');
  assert.equal(plateInfo({ originalScan: null }).status, 'not_scanned');
});

test('registration countdown matches the 120 s server limit', () => {
  assert.deepEqual(registrationCountdown(0, 0), { secondsLeft: 120, expired: false, text: '2:00 left' });
  assert.equal(registrationCountdown(0, 59_500).text, '1:01 left');
  assert.deepEqual(registrationCountdown(0, 120_000), { secondsLeft: 0, expired: true, text: 'Expired' });
});

test('28-day grouping keeps chronological order per day, includes empty days, and flags unknown calories', () => {
  assert.match(formatDayHeading(DAY, DAY), /^Today · /);
  assert.match(formatDayHeading('2026-12-11', DAY), /^Yesterday · /);
  assert.equal(formatDayHeading('2025-12-12', DAY), 'Fri, Dec 12, 2025');

  const ms = [
    meal('m2', 'dinner', [item(100, { calories: 500 })], { dayKey: DAY, loggedAt: 20 }),
    meal('m1', 'breakfast', [item(100, { calories: 300 })], { dayKey: DAY, loggedAt: 10 }),
    meal('m3', 'lunch', [item(100, { calories: null })], { dayKey: '2026-12-10', loggedAt: 5 }),
    meal('m4', 'snack', [item(100, { calories: 999 })], { dayKey: DAY, deletedAt: 1 }),
  ];
  const groups = groupMealsByDay(ms, DAY, 28);
  assert.equal(groups.length, 28);
  assert.equal(groups[0].dayKey, DAY);
  assert.deepEqual(groups[0].data.map((m) => m.id), ['m1', 'm2']);
  assert.equal(groups[0].totalCalories, 800);
  assert.equal(groups[1].empty, true);
  assert.equal(groups[1].data[0].__empty, true);
  assert.equal(groups[2].hasUnknownCalories, true);
});
