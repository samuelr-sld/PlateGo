// Pure domain logic for the 17 vitamins, minerals, and other micronutrients.
// Units and field names match testbench/nutrition.py (USDA FDC). Unknown values stay null, never 0.

export const MICRO_GROUPS = [
  {
    key: 'other',
    title: 'Other nutrients',
    fields: [
      { key: 'fiber_g', label: 'Fiber', unit: 'g' },
      { key: 'sugars_g', label: 'Sugars', unit: 'g' },
      { key: 'sat_fat_g', label: 'Saturated fat', unit: 'g' },
      { key: 'cholesterol_mg', label: 'Cholesterol', unit: 'mg' },
    ],
  },
  {
    key: 'minerals',
    title: 'Minerals',
    fields: [
      { key: 'sodium_mg', label: 'Sodium', unit: 'mg' },
      { key: 'potassium_mg', label: 'Potassium', unit: 'mg' },
      { key: 'calcium_mg', label: 'Calcium', unit: 'mg' },
      { key: 'iron_mg', label: 'Iron', unit: 'mg' },
      { key: 'magnesium_mg', label: 'Magnesium', unit: 'mg' },
      { key: 'zinc_mg', label: 'Zinc', unit: 'mg' },
    ],
  },
  {
    key: 'vitamins',
    title: 'Vitamins',
    fields: [
      { key: 'vit_a_ug', label: 'Vitamin A (RAE)', unit: 'µg' },
      { key: 'vit_c_mg', label: 'Vitamin C', unit: 'mg' },
      { key: 'vit_d_ug', label: 'Vitamin D', unit: 'µg' },
      { key: 'vit_e_mg', label: 'Vitamin E', unit: 'mg' },
      { key: 'vit_k_ug', label: 'Vitamin K', unit: 'µg' },
      { key: 'vit_b12_ug', label: 'Vitamin B12', unit: 'µg' },
      { key: 'folate_ug', label: 'Folate (DFE)', unit: 'µg' },
    ],
  },
];

export const MICRO_FIELDS = MICRO_GROUPS.flatMap((g) => g.fields.map((f) => f.key));
export const MICRO_META = Object.fromEntries(
  MICRO_GROUPS.flatMap((g) => g.fields.map((f) => [f.key, { ...f, group: g.key }]))
);

const isNum = (v) => typeof v === 'number' && Number.isFinite(v);
const round1 = (x) => Math.round((x + Number.EPSILON) * 10) / 10;

// A micronutrient must be a finite number >= 0, or null/undefined (= unknown, never 0).
export const knownMicroOrNull = (v, label = 'nutrient') => {
  if (v == null) return null;
  if (!isNum(v) || v < 0) throw new RangeError(`${label} must be a finite number >= 0 or null`);
  return v;
};

// Returns a normalized 17-key object if any micronutrient field exists on `per100g`, else null.
export const extractMicros = (per100g) => {
  if (!per100g || typeof per100g !== 'object') return null;
  const hasAny = MICRO_FIELDS.some((k) => Object.prototype.hasOwnProperty.call(per100g, k) && per100g[k] !== undefined);
  if (!hasAny) return null;
  return Object.fromEntries(MICRO_FIELDS.map((k) => [k, knownMicroOrNull(per100g[k], k)]));
};

const scaleRaw = (per100g, grams) => {
  if (!isNum(grams) || grams < 0) throw new RangeError('grams must be a finite number >= 0');
  const out = {};
  for (const k of MICRO_FIELDS) {
    const v = knownMicroOrNull(per100g?.[k], k);
    out[k] = v === null ? null : (v * grams) / 100;
  }
  return out;
};

export const microsForServing = (per100g, grams) => {
  const scaled = scaleRaw(per100g, grams);
  return Object.fromEntries(MICRO_FIELDS.map((k) => [k, scaled[k] === null ? null : round1(scaled[k])]));
};

const aggregateItems = (items = []) => {
  const totalFoods = items.length;
  if (!totalFoods) {
    return {
      totalFoods: 0,
      sums: Object.fromEntries(MICRO_FIELDS.map((k) => [k, 0])),
      missing: Object.fromEntries(MICRO_FIELDS.map((k) => [k, 0])),
    };
  }
  const parts = items.map((it) => scaleRaw(it?.per100g, it?.grams));
  const sums = {};
  const missing = {};
  for (const k of MICRO_FIELDS) {
    let sum = 0;
    let miss = 0;
    for (const p of parts) {
      if (p[k] === null) miss++;
      else sum += p[k];
    }
    sums[k] = sum;
    missing[k] = miss;
  }
  return { totalFoods, sums, missing };
};

// Meal-level summary across items. Any food missing a field makes the meal's total unknown (null), never partial.
export const mealMicroSummary = (items = []) => {
  const { totalFoods, sums, missing } = aggregateItems(items);
  const nutrients = {};
  let completeCount = 0;
  for (const k of MICRO_FIELDS) {
    const missingFoods = missing[k];
    const knownFoods = totalFoods - missingFoods;
    const incomplete = totalFoods > 0 && missingFoods > 0;
    const total = totalFoods === 0 || missingFoods > 0 ? null : round1(sums[k]);
    if (total != null) completeCount++;
    nutrients[k] = { total, knownFoods, missingFoods, totalFoods, incomplete };
  }
  return { totalFoods, completeCount, nutrients };
};

// Period-level micronutrient totals across live meals within [from, to]. Strict unknown propagation across all foods.
export const summarizeMicronutrients = (meals = [], { from, to }) => {
  const inRange = meals.filter(
    (m) => m.deletedAt == null && m.dayKey != null && m.dayKey >= from && m.dayKey <= to
  );
  const loggedDays = new Set(inRange.map((m) => m.dayKey)).size;
  const allItems = inRange.flatMap((m) => m.items ?? []);
  const { totalFoods, sums, missing } = aggregateItems(allItems);

  const nutrients = {};
  for (const k of MICRO_FIELDS) {
    const missingFoods = missing[k];
    const knownFoods = totalFoods - missingFoods;
    const incomplete = totalFoods > 0 && missingFoods > 0;
    const total = totalFoods === 0 || missingFoods > 0 ? null : round1(sums[k]);
    const perLoggedDay = total == null || !loggedDays ? null : round1(sums[k] / loggedDays);
    nutrients[k] = { total, perLoggedDay, knownFoods, missingFoods, totalFoods, incomplete };
  }
  return { from, to, mealCount: inRange.length, foodCount: totalFoods, loggedDays, nutrients };
};

export const formatMicroValue = (entry, unit) => {
  if (!entry) return '—';
  if (entry.incomplete) return `incomplete: ${entry.missingFoods} ${entry.missingFoods === 1 ? 'food' : 'foods'} missing`;
  if (entry.total == null) return '—';
  return `${entry.total} ${unit}`;
};
