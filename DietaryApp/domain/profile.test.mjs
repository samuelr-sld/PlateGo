import test from 'node:test';
import assert from 'node:assert/strict';
import {
  ACTIVITIES,
  calculateBmi,
  calculateBmr,
  calculatePlan,
  calculateTdee,
  calorieFloor,
  cmToFtIn,
  DEFAULT_PROFILE,
  ftInToCm,
  kgToLb,
  lbToKg,
  normalizeProfile,
  paceDeltaKcal,
  paceOptions,
  shouldOfferSetupBanner,
  shouldShowOnboarding,
  validateAboutYou,
  validateDisplayName,
} from './profile.js';
import { openNodeDb } from '../data/nodeSqliteAdapter.mjs';
import { migrate, MIGRATIONS } from '../data/schema.js';
import { createMealRepository } from '../data/mealRepository.js';

test('Mifflin-St Jeor BMR matches documented formulas for male, female, and prefer_not_to_say', () => {
  // 10*70 + 6.25*175 - 5*30 = 700 + 1093.75 - 150 = 1643.75
  assert.equal(calculateBmr({ age: 30, sex: 'male', heightCm: 175, weightKg: 70 }).bmr, 1649);
  assert.equal(calculateBmr({ age: 30, sex: 'female', heightCm: 175, weightKg: 70 }).bmr, 1483);
  assert.equal(calculateBmr({ age: 30, sex: 'prefer_not_to_say', heightCm: 175, weightKg: 70 }).bmr, 1566);
});

test('age < 18 is rejected by validateAboutYou, calculateBmr, and normalizeProfile', () => {
  const v = validateAboutYou({ age: 17, sex: 'male', heightCm: 170, weightKg: 65 });
  assert.equal(v.underAge, true);
  assert.ok(v.errors.length > 0);
  assert.match(v.errors[0], /adults/i);
  assert.throws(() => calculateBmr({ age: 17, sex: 'male', heightCm: 170, weightKg: 65 }), RangeError);
  assert.ok(normalizeProfile({ age: 16 }).errors.length > 0);
});

test('TDEE applies all 5 activity multipliers', () => {
  const bmrRaw = 1600;
  const expected = {
    sedentary: 1920,
    light: 2200,
    moderate: 2480,
    very_active: 2760,
    athlete: 3040,
  };
  for (const act of ACTIVITIES) {
    assert.equal(calculateTdee(bmrRaw, act.key), expected[act.key]);
  }
});

test('pace deltas match 7700 kcal/kg for every lose and gain pace', () => {
  assert.equal(paceDeltaKcal('maintain', 0.5), 0);
  assert.equal(paceDeltaKcal('lose', 0.25), -275);
  assert.equal(paceDeltaKcal('lose', 0.5), -550);
  assert.equal(paceDeltaKcal('lose', 0.75), -825);
  assert.equal(paceDeltaKcal('lose', 1.0), -1100);
  assert.equal(paceDeltaKcal('gain', 0.25), 275);
  assert.equal(paceDeltaKcal('gain', 0.5), 550);
});

test('calorie floor (1500 male, 1200 female/unspecified) and 1% weekly cap disable unsafe paces and bind calculatePlan', () => {
  assert.equal(calorieFloor('male'), 1500);
  assert.equal(calorieFloor('female'), 1200);
  assert.equal(calorieFloor('prefer_not_to_say'), 1200);

  // 60 kg person -> 1% cap is 0.6 kg/wk, so 0.75 and 1.0 exceed 1%.
  // TDEE 1800, female floor 1200 -> 0.75 (-825 -> 975) and 1.0 (-1100 -> 700) also breach floor.
  const opts = paceOptions({ weightKg: 60, targetWeightKg: 55, goal: 'lose', tdee: 1800, sex: 'female', todayMs: 0 });
  assert.equal(opts.find((o) => o.paceKgPerWeek === 0.25).disabled, false);
  assert.equal(opts.find((o) => o.paceKgPerWeek === 0.5).disabled, false);
  assert.equal(opts.find((o) => o.paceKgPerWeek === 0.75).disabled, true);
  assert.equal(opts.find((o) => o.paceKgPerWeek === 1.0).disabled, true);
  assert.ok(opts.find((o) => o.paceKgPerWeek === 0.5).projectedDateMs > 0);

  // If 90 kg female has TDEE 2100 and requests 1.0 kg/wk (exceeds 0.9 kg/wk 1% cap and hits floor):
  const capped = calculatePlan({
    age: 35, sex: 'male', heightCm: 170, weightKg: 60, activity: 'sedentary', goal: 'lose', paceKgPerWeek: 1.0,
  });
  assert.equal(capped.calories >= 1500, true);
  assert.equal(capped.percentCapBound, true);
  assert.equal(capped.floorBound, true);
});

test('macro split follows 1.6 g/kg (lose/gain), 1.2 g/kg (maintain), 25% fat, remaining carbs, whole grams', () => {
  const losePlan = calculatePlan({
    age: 28, sex: 'male', heightCm: 180, weightKg: 80, activity: 'moderate', goal: 'lose', paceKgPerWeek: 0.5,
  });
  assert.equal(losePlan.protein, 128); // 80 * 1.6 = 128
  assert.equal(losePlan.fat, Math.round((losePlan.calories * 0.25) / 9));
  assert.equal(losePlan.carbs, Math.round((losePlan.calories - losePlan.protein * 4 - losePlan.fat * 9) / 4));
  assert.ok(Number.isInteger(losePlan.protein) && Number.isInteger(losePlan.carbs) && Number.isInteger(losePlan.fat));

  const maintPlan = calculatePlan({
    age: 28, sex: 'female', heightCm: 165, weightKg: 60, activity: 'light', goal: 'maintain',
  });
  assert.equal(maintPlan.protein, 72); // 60 * 1.2 = 72
  assert.equal(maintPlan.deltaKcal, 0);
});

test('imperial <-> metric conversions and BMI categories', () => {
  assert.equal(ftInToCm(5, 10), 177.8);
  assert.deepEqual(cmToFtIn(177.8), { ft: 5, inches: 10 });
  assert.equal(lbToKg(154.3), 70);
  assert.equal(kgToLb(70), 154.3);

  assert.equal(calculateBmi(50, 175).category, 'Underweight');
  assert.equal(calculateBmi(70, 175).category, 'Normal');
  assert.equal(calculateBmi(82, 175).category, 'Overweight');
  assert.equal(calculateBmi(98, 175).category, 'Obese');
  assert.match(calculateBmi(70, 175).note, /muscle mass/i);
});

test('gate logic: onboarding shown iff !onboardingDone and no prior real meals or goals', () => {
  const blank = { ...DEFAULT_PROFILE, onboardingDone: false };
  const sampleOnly = [{ id: 's1', deletedAt: null, source: { kind: 'sample' } }];
  const realMeal = [{ id: 'm1', deletedAt: null, source: { kind: 'manual' } }];
  const withGoal = { goals: { calories: 2000, protein: null, carbs: null, fat: null, fiber: null } };

  assert.equal(shouldShowOnboarding({ profile: blank, meals: [], prefs: null }), true);
  assert.equal(shouldShowOnboarding({ profile: blank, meals: sampleOnly, prefs: null }), true);
  assert.equal(shouldShowOnboarding({ profile: blank, meals: realMeal, prefs: null }), false);
  assert.equal(shouldShowOnboarding({ profile: blank, meals: [], prefs: withGoal }), false);
  assert.equal(shouldShowOnboarding({ profile: { ...blank, onboardingDone: true }, meals: [], prefs: null }), false);

  // Existing users get a dismissible Home banner instead of forced onboarding.
  assert.equal(shouldOfferSetupBanner({ profile: blank, meals: realMeal, prefs: null }), true);
  assert.equal(shouldOfferSetupBanner({ profile: { ...blank, bannerDismissed: true }, meals: realMeal, prefs: null }), false);
  assert.equal(shouldOfferSetupBanner({ profile: { ...blank, onboardingDone: true, displayName: 'Alex' }, meals: realMeal, prefs: null }), false);
  assert.equal(shouldOfferSetupBanner({ profile: { ...blank, onboardingDone: true, displayName: null }, meals: realMeal, prefs: null }), true);
});

test('validateDisplayName trims valid names and rejects empty, overlong, or non-name inputs', () => {
  assert.deepEqual(validateDisplayName('  Mary-Jane O\'Connor  '), { value: "Mary-Jane O'Connor", error: null });
  assert.deepEqual(validateDisplayName('José'), { value: 'José', error: null });
  assert.equal(validateDisplayName('   ').value, null);
  assert.equal(validateDisplayName('a'.repeat(31)).value, null);
  assert.equal(validateDisplayName('john@example.com').value, null);
  assert.equal(validateDisplayName('09171234567').value, null);
  assert.equal(validateDisplayName('---').value, null);
});

test('SQLite v6 -> v7 migration adds display_name and saveDisplayName persists it', async () => {
  const db = openNodeDb();
  for (const [i, sql] of MIGRATIONS.slice(0, 6).entries()) {
    await db.withExclusiveTransactionAsync(async (t) => {
      await t.execAsync(sql);
      await t.execAsync(`PRAGMA user_version = ${i + 1}`);
    });
  }
  const ver = await migrate(db);
  assert.equal(ver, MIGRATIONS.length);
  const repo = createMealRepository(db);
  await repo.ensureLocalIdentity();
  assert.equal(await repo.saveDisplayName('  Sam  '), 'Sam');
  assert.equal((await repo.getProfile()).displayName, 'Sam');
  await assert.rejects(repo.saveDisplayName('bad@email.com'), TypeError);
});

test('SQLite v5 -> v6 migration adds profile table, save/get/dismiss work, and ensureLocalIdentity adopts profile', async () => {
  const db = openNodeDb();
  for (const [i, sql] of MIGRATIONS.slice(0, 5).entries()) {
    await db.withExclusiveTransactionAsync(async (t) => {
      await t.execAsync(sql);
      await t.execAsync(`PRAGMA user_version = ${i + 1}`);
    });
  }

  const ver = await migrate(db);
  assert.equal(ver, MIGRATIONS.length);
  const tables = (await db.getAllAsync("SELECT name FROM sqlite_master WHERE type = 'table'")).map((r) => r.name);
  assert.ok(tables.includes('profile'));

  const repo = createMealRepository(db);
  const initial = await repo.getProfile();
  assert.equal(initial.onboardingDone, false);

  await repo.saveProfile({
    age: 29,
    sex: 'male',
    heightCm: 178,
    weightKg: 76,
    activity: 'moderate',
    goal: 'lose',
    paceKgPerWeek: 0.5,
    targetWeightKg: 72,
    units: 'imperial',
    onboardingDone: true,
    bannerDismissed: true,
  });

  await repo.ensureLocalIdentity();
  const loaded = await repo.getProfile();
  assert.equal(loaded.age, 29);
  assert.equal(loaded.units, 'imperial');
  assert.equal(loaded.onboardingDone, true);

  await repo.dismissOnboardingBanner();
  assert.equal((await repo.getProfile()).bannerDismissed, true);
});
