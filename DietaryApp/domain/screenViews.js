// Pure view-models for the redesigned screens (Dashboard, Meals, Meal details, Plates). No React, no I/O.
// Numbers come from the existing calculators (meal totals, summarizeMicronutrients); nothing is recomputed differently,
// and unknown stays null (shown as a dash or "incomplete"), never 0.
import { addDays, CATEGORIES } from './meal.js';
import { MICRO_META, summarizeMicronutrients, formatMicroValue } from './micronutrients.js';

// Header greeting from the local hour and optional preferred name.
export const greeting = (hour, name = null) => {
  const base = hour < 12 ? 'Good morning' : hour < 18 ? 'Good afternoon' : 'Good evening';
  const clean = typeof name === 'string' ? name.trim().replace(/\s+/g, ' ') : '';
  return clean ? `${base}, ${clean}` : base;
};

// Calorie ring text from todayOverview().calories. hasGoal=false -> the UI asks the user to set a goal instead.
export const calorieBalance = (row) => {
  if (row.goal == null) return { hasGoal: false, total: row.total, goal: null, remaining: null, over: null };
  if (row.total == null) return { hasGoal: true, total: null, goal: row.goal, remaining: null, over: null };
  const diff = Math.round((row.goal - row.total) * 10) / 10;
  return { hasGoal: true, total: row.total, goal: row.goal, remaining: diff >= 0 ? diff : 0, over: diff < 0 ? -diff : 0 };
};

// Fiber for one day vs the optional fiber goal (grams). Incomplete when any food lacks fiber data.
export const fiberRow = (meals, dayKey, goal = null) => {
  const f = summarizeMicronutrients(meals, { from: dayKey, to: dayKey }).nutrients.fiber_g;
  return {
    key: 'fiber', unit: 'g', total: f.total, goal,
    incomplete: f.incomplete, missingFoods: f.missingFoods,
    fraction: goal && f.total != null ? Math.min(f.total / goal, 1) : 0,
    over: goal != null && f.total != null && f.total > goal,
  };
};

// Compact preview on the Dashboard; the full list is on the Vitamins & minerals page.
export const PREVIEW_MICROS = ['sugars_g', 'sodium_mg', 'potassium_mg', 'calcium_mg', 'iron_mg', 'vit_c_mg'];

export const microPreview = (meals, dayKey, keys = PREVIEW_MICROS) => {
  const s = summarizeMicronutrients(meals, { from: dayKey, to: dayKey });
  return keys.map((k) => ({
    key: k, label: MICRO_META[k].label, unit: MICRO_META[k].unit,
    total: s.nutrients[k].total, incomplete: s.nutrients[k].incomplete,
    text: formatMicroValue(s.nutrients[k], MICRO_META[k].unit),
  }));
};

export const CATEGORY_LABELS = { breakfast: 'Breakfast', lunch: 'Lunch', dinner: 'Dinner', snack: 'Snacks', unknown: 'Other' };

// Meals screen: one section per category in a fixed order. Breakfast/lunch/dinner/snack always appear (empty ones get
// an empty state); "unknown" only when it has meals. kcal is null if any meal's calories are unknown.
export const mealSections = (meals) => CATEGORIES
  .map((c) => {
    const ms = meals.filter((m) => m.deletedAt == null && (m.category ?? 'unknown') === c)
      .sort((a, b) => (a.loggedAt ?? 0) - (b.loggedAt ?? 0));
    const kcal = ms.some((m) => m.totals?.calories == null) ? null
      : Math.round(ms.reduce((s, m) => s + m.totals.calories, 0) * 10) / 10;
    return { category: c, label: CATEGORY_LABELS[c], meals: ms, kcal: ms.length ? kcal : 0, empty: ms.length === 0 };
  })
  .filter((s) => s.category !== 'unknown' || !s.empty);

const utcDay = (k, opts) => new Date(`${k}T00:00:00Z`).toLocaleDateString('en-US', { timeZone: 'UTC', ...opts });

export const formatDayHeading = (dayKey, today) => {
  if (!dayKey) return 'Undated';
  const includeYear = Boolean(today && dayKey.slice(0, 4) !== today.slice(0, 4));
  const short = utcDay(dayKey, includeYear
    ? { weekday: 'short', month: 'short', day: 'numeric', year: 'numeric' }
    : { weekday: 'short', month: 'short', day: 'numeric' });
  if (today && dayKey === today) return `Today · ${short}`;
  if (today && dayKey === addDays(today, -1)) return `Yesterday · ${short}`;
  return short;
};

// Meals screen (28-day list): single O(N) grouping by local dayKey, descending from today.
export const groupMealsByDay = (meals = [], today, days = 28) => {
  if (!today) return [];
  const byDay = new Map();
  for (const m of meals) {
    if (!m || m.deletedAt != null || !m.dayKey) continue;
    let bucket = byDay.get(m.dayKey);
    if (!bucket) {
      bucket = [];
      byDay.set(m.dayKey, bucket);
    }
    bucket.push(m);
  }
  const oldest = addDays(today, -(Math.max(1, days) - 1));
  const keys = new Set();
  for (let i = 0; i < days; i++) keys.add(addDays(today, -i));
  for (const k of byDay.keys()) if (k < oldest || k > today) keys.add(k);

  return [...keys]
    .sort((a, b) => (a > b ? -1 : a < b ? 1 : 0))
    .map((dayKey) => {
      const list = (byDay.get(dayKey) ?? []).slice().sort((a, b) => (a.loggedAt ?? 0) - (b.loggedAt ?? 0));
      const hasUnknownCalories = list.some((m) => (m.totals?.calories ?? m.totalCalories) == null);
      const totalCalories = Math.round(list.reduce((sum, m) => sum + ((m.totals?.calories ?? m.totalCalories) ?? 0), 0) * 10) / 10;
      return {
        key: dayKey,
        dayKey,
        heading: formatDayHeading(dayKey, today),
        isToday: dayKey === today,
        isYesterday: dayKey === addDays(today, -1),
        mealCount: list.length,
        totalCalories: list.length ? totalCalories : 0,
        hasUnknownCalories,
        empty: list.length === 0,
        data: list.length ? list : [{ id: `empty-${dayKey}`, __empty: true, dayKey }],
      };
    });
};

const PLATE_TEXT = {
  matched: 'Plate recognised: its weight was subtracted.',
  user_selected: 'You picked this plate: its weight was subtracted.',
  uncertain: 'Plate not certain: no plate weight was subtracted automatically.',
  none: 'No saved plate recognised: no plate weight was subtracted automatically.',
  not_scanned: 'Logged by hand: no plate information.',
};

// Meal details: what the scanner said about the plate. Never implies a tare was applied unless it was.
export const plateInfo = (meal) => {
  const scan = meal?.originalScan;
  if (!scan) return { status: 'not_scanned', tareApplied: false, text: PLATE_TEXT.not_scanned, plateName: null, tareG: null, netG: null, measuredG: null };
  const p = scan.plate ?? null;
  const status = p?.status && PLATE_TEXT[p.status] ? p.status : 'none';
  const tareApplied = status === 'matched' || status === 'user_selected';
  return {
    status, tareApplied, text: PLATE_TEXT[status],
    plateName: tareApplied ? p.plate?.name ?? null : null,
    tareG: tareApplied ? scan.tareG ?? p.plate?.weight_g ?? null : null,
    netG: scan.netGrams ?? null,
    measuredG: scan.measuredTotalGrams ?? null,
  };
};

export const REGISTRATION_TIMEOUT_S = 120; // matches testbench REGISTRATION_TIMEOUT_S

// Seconds left in a plate registration that started at startedAtMs (the server expires it at 120 s).
export const registrationCountdown = (startedAtMs, nowMs, limitS = REGISTRATION_TIMEOUT_S) => {
  const left = Math.max(0, limitS - Math.floor((nowMs - startedAtMs) / 1000));
  return { secondsLeft: left, expired: left === 0, text: left === 0 ? 'Expired' : `${Math.floor(left / 60)}:${String(left % 60).padStart(2, '0')} left` };
};
