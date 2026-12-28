// Pure onboarding, body metrics, and target-calculation formulas (FR-01 / FR-06).
// All values are stored in metric units (cm, kg); imperial helpers convert at the UI boundary.

export const SEXES = ['male', 'female', 'prefer_not_to_say'];
export const UNITS = ['metric', 'imperial'];
export const GOALS = ['lose', 'maintain', 'gain'];

export const ACTIVITIES = [
  { key: 'sedentary', label: 'Sedentary', multiplier: 1.2, example: 'Desk job, little or no planned exercise' },
  { key: 'light', label: 'Lightly active', multiplier: 1.375, example: 'Light walks or exercise 1–3 days a week' },
  { key: 'moderate', label: 'Moderately active', multiplier: 1.55, example: 'Moderate exercise 3–5 days a week' },
  { key: 'very_active', label: 'Very active', multiplier: 1.725, example: 'Hard training 6–7 days a week' },
  { key: 'athlete', label: 'Athlete', multiplier: 1.9, example: 'Twice-daily training or heavy physical work' },
];

export const ACTIVITY_MAP = Object.fromEntries(ACTIVITIES.map((a) => [a.key, a]));
export const LOSE_PACES = [0.25, 0.5, 0.75, 1.0];
export const GAIN_PACES = [0.25, 0.5];
export const KCAL_PER_KG = 7700;
export const MIN_AGE = 18;
export const MAX_AGE = 120;
export const MIN_HEIGHT_CM = 90;
export const MAX_HEIGHT_CM = 250;
export const MIN_WEIGHT_KG = 25;
export const MAX_WEIGHT_KG = 350;

const LB_TO_KG = 0.45359237;
const INCH_TO_CM = 2.54;
const MS_PER_DAY = 86400000;

const isNum = (v) => typeof v === 'number' && Number.isFinite(v);
const round1 = (x) => Math.round((x + Number.EPSILON) * 10) / 10;
const round2 = (x) => Math.round((x + Number.EPSILON) * 100) / 100;

export const DEFAULT_PROFILE = {
  displayName: null,
  age: null,
  sex: null,
  heightCm: null,
  weightKg: null,
  activity: null,
  goal: null,
  paceKgPerWeek: null,
  targetWeightKg: null,
  units: 'metric',
  onboardingDone: false,
  bannerDismissed: false,
};

// ---- Unit conversions ----

export const lbToKg = (lb) => round1(lb * LB_TO_KG);
export const kgToLb = (kg) => round1(kg / LB_TO_KG);
export const kgPerWeekToLbPerWeek = (kg) => round2(kg / LB_TO_KG);

export const ftInToCm = (ft, inches = 0) => round1(((ft * 12) + inches) * INCH_TO_CM);

export const cmToFtIn = (cm) => {
  const totalIn = Math.round(cm / INCH_TO_CM);
  return { ft: Math.floor(totalIn / 12), inches: totalIn % 12 };
};

// ---- Energy & body formulas ----

export const calculateBmi = (weightKg, heightCm) => {
  if (!isNum(weightKg) || weightKg <= 0 || !isNum(heightCm) || heightCm <= 0) return null;
  const m = heightCm / 100;
  const value = round1(weightKg / (m * m));
  const category = value < 18.5
    ? 'Underweight'
    : value < 25
      ? 'Normal'
      : value < 30
        ? 'Overweight'
        : 'Obese';
  return {
    value,
    category,
    note: 'Estimate from height and weight; ignores muscle mass.',
  };
};

// Mifflin-St Jeor equation (adults 18+ only).
export const calculateBmr = ({ age, sex, heightCm, weightKg }) => {
  if (!isNum(age) || age < MIN_AGE || age > MAX_AGE) {
    throw new RangeError(`age must be between ${MIN_AGE} and ${MAX_AGE}`);
  }
  if (!SEXES.includes(sex)) throw new RangeError('invalid sex');
  if (!isNum(heightCm) || heightCm <= 0 || !isNum(weightKg) || weightKg <= 0) {
    throw new RangeError('heightCm and weightKg must be positive numbers');
  }
  const offset = sex === 'male' ? 5 : sex === 'female' ? -161 : -78;
  const raw = (10 * weightKg) + (6.25 * heightCm) - (5 * age) + offset;
  return { raw, bmr: Math.round(raw) };
};

export const calculateTdee = (bmrRaw, activity) => {
  const act = ACTIVITY_MAP[activity];
  if (!act) throw new RangeError('invalid activity level');
  if (!isNum(bmrRaw) || bmrRaw <= 0) throw new RangeError('bmrRaw must be positive');
  return Math.round(bmrRaw * act.multiplier);
};

export const calorieFloor = (sex) => (sex === 'male' ? 1500 : 1200);

export const paceDeltaKcal = (goal, paceKgPerWeek) => {
  if (goal === 'maintain') return 0;
  if (!isNum(paceKgPerWeek) || paceKgPerWeek < 0) return 0;
  const delta = Math.round((paceKgPerWeek * KCAL_PER_KG) / 7);
  return goal === 'lose' ? -delta : delta;
};

const projectDate = (weightKg, targetWeightKg, goal, paceKgPerWeek, todayMs) => {
  if (!isNum(weightKg) || !isNum(targetWeightKg) || !isNum(paceKgPerWeek) || paceKgPerWeek <= 0) return null;
  const diffKg = goal === 'lose' ? weightKg - targetWeightKg : goal === 'gain' ? targetWeightKg - weightKg : 0;
  if (diffKg <= 0) return null;
  const days = Math.ceil((diffKg / paceKgPerWeek) * 7);
  return todayMs + (days * MS_PER_DAY);
};

export const paceOptions = ({ weightKg, targetWeightKg = null, goal, tdee = null, sex = 'prefer_not_to_say', todayMs = Date.now() }) => {
  if (goal === 'maintain') return [];
  const paces = goal === 'lose' ? LOSE_PACES : goal === 'gain' ? GAIN_PACES : [];
  const floor = calorieFloor(sex);
  return paces.map((paceKgPerWeek) => {
    const deltaKcal = paceDeltaKcal(goal, paceKgPerWeek);
    const dailyCalories = isNum(tdee) ? tdee + deltaKcal : null;
    const belowFloor = goal === 'lose' && isNum(dailyCalories) && dailyCalories < floor;
    const exceedsPercentCap = isNum(weightKg) && paceKgPerWeek > (weightKg * 0.01) + 1e-9;
    const disabled = belowFloor || exceedsPercentCap;
    const reason = belowFloor && exceedsPercentCap
      ? `Below ${floor.toLocaleString('en-US')} kcal floor and over 1% of body weight/wk`
      : belowFloor
        ? `Would drop below ${floor.toLocaleString('en-US')} kcal/day minimum`
        : exceedsPercentCap
          ? 'Exceeds 1% of body weight per week'
          : null;
    return {
      paceKgPerWeek,
      deltaKcal,
      dailyCalories,
      belowFloor,
      exceedsPercentCap,
      disabled,
      reason,
      projectedDateMs: projectDate(weightKg, targetWeightKg, goal, paceKgPerWeek, todayMs),
    };
  });
};

export const calculatePlan = (profile, todayMs = Date.now()) => {
  const { age, sex, heightCm, weightKg, activity, goal, paceKgPerWeek, targetWeightKg } = profile;
  const bmi = calculateBmi(weightKg, heightCm);
  const { raw: bmrRaw, bmr } = calculateBmr({ age, sex, heightCm, weightKg });
  const tdee = calculateTdee(bmrRaw, activity);
  const floor = calorieFloor(sex);

  if (!GOALS.includes(goal)) throw new RangeError('invalid goal');

  let calories;
  let deltaKcal = 0;
  let floorBound = false;
  let percentCapBound = false;
  let effectivePaceKgPerWeek = 0;

  if (goal === 'maintain') {
    calories = Math.max(floor, tdee);
    floorBound = tdee < floor;
    deltaKcal = calories - tdee;
  } else {
    const requestedPace = isNum(paceKgPerWeek) && paceKgPerWeek > 0 ? paceKgPerWeek : (goal === 'lose' ? 0.5 : 0.25);
    const maxWeeklyKg = round2(weightKg * 0.01);
    const cappedPace = Math.min(requestedPace, maxWeeklyKg);
    percentCapBound = cappedPace < requestedPace - 1e-9;
    const rawDelta = paceDeltaKcal(goal, cappedPace);
    const rawCalories = tdee + rawDelta;
    floorBound = rawCalories < floor;
    calories = Math.max(floor, rawCalories);
    deltaKcal = calories - tdee;
    effectivePaceKgPerWeek = goal === 'lose' && floorBound
      ? Math.max(0, round2(((tdee - calories) * 7) / KCAL_PER_KG))
      : round2(cappedPace);
  }

  const protein = Math.round(weightKg * (goal === 'maintain' ? 1.2 : 1.6));
  const fat = Math.round((calories * 0.25) / 9);
  const carbs = Math.max(0, Math.round((calories - (protein * 4) - (fat * 9)) / 4));

  return {
    bmi,
    bmr,
    tdee,
    floor,
    calories,
    protein,
    carbs,
    fat,
    deltaKcal,
    floorBound,
    percentCapBound,
    effectivePaceKgPerWeek,
    projectedDateMs: projectDate(weightKg, targetWeightKg, goal, effectivePaceKgPerWeek, todayMs),
  };
};

// ---- Validation & gate logic ----

export const validateDisplayName = (raw) => {
  const value = String(raw ?? '').trim().replace(/\s+/g, ' ');
  if (!value) return { value: null, error: 'Enter a preferred name.' };
  if (value.length > 30) return { value: null, error: 'Preferred name must be 30 characters or less.' };
  if (!/^[A-Za-zÀ-ÖØ-öø-ÿ\s'-]+$/.test(value) || !/[A-Za-zÀ-ÖØ-öø-ÿ]/.test(value)) {
    return { value: null, error: 'Use letters, spaces, hyphens, or apostrophes only.' };
  }
  return { value, error: null };
};

export const validateAboutYou = ({ age, sex, heightCm, weightKg }) => {
  const errors = [];
  const underAge = isNum(age) && age < MIN_AGE;
  if (!Number.isInteger(age) || age < MIN_AGE || age > MAX_AGE) {
    errors.push(underAge
      ? `PlateGo is for adults (${MIN_AGE}+).`
      : `Age must be a whole number from ${MIN_AGE} to ${MAX_AGE}.`);
  }
  if (!SEXES.includes(sex)) errors.push('Select male, female, or prefer not to say.');
  if (!isNum(heightCm) || heightCm < MIN_HEIGHT_CM || heightCm > MAX_HEIGHT_CM) {
    errors.push(`Height must be between ${MIN_HEIGHT_CM} and ${MAX_HEIGHT_CM} cm.`);
  }
  if (!isNum(weightKg) || weightKg < MIN_WEIGHT_KG || weightKg > MAX_WEIGHT_KG) {
    errors.push(`Weight must be between ${MIN_WEIGHT_KG} and ${MAX_WEIGHT_KG} kg.`);
  }
  return { errors, underAge };
};

export const normalizeProfile = (p) => {
  const errors = [];
  if (!p || typeof p !== 'object') return { errors: ['profile must be an object'], value: null };
  const extra = Object.keys(p).filter((k) => !(k in DEFAULT_PROFILE));
  if (extra.length) errors.push(`unknown profile field: ${extra.join(', ')}`);

  let displayName = null;
  if (p.displayName != null && String(p.displayName).trim() !== '') {
    const check = validateDisplayName(p.displayName);
    if (check.error) errors.push(check.error);
    else displayName = check.value;
  }

  const age = p.age ?? null;
  if (age !== null && (!Number.isInteger(age) || age < MIN_AGE || age > MAX_AGE)) {
    errors.push(`age must be an integer between ${MIN_AGE} and ${MAX_AGE}`);
  }
  const sex = p.sex ?? null;
  if (sex !== null && !SEXES.includes(sex)) errors.push(`sex must be ${SEXES.join(', ')}`);

  const heightCm = p.heightCm ?? null;
  if (heightCm !== null && (!isNum(heightCm) || heightCm < MIN_HEIGHT_CM || heightCm > MAX_HEIGHT_CM)) {
    errors.push(`heightCm must be between ${MIN_HEIGHT_CM} and ${MAX_HEIGHT_CM}`);
  }
  const weightKg = p.weightKg ?? null;
  if (weightKg !== null && (!isNum(weightKg) || weightKg < MIN_WEIGHT_KG || weightKg > MAX_WEIGHT_KG)) {
    errors.push(`weightKg must be between ${MIN_WEIGHT_KG} and ${MAX_WEIGHT_KG}`);
  }
  const activity = p.activity ?? null;
  if (activity !== null && !(activity in ACTIVITY_MAP)) {
    errors.push(`activity must be ${ACTIVITIES.map((a) => a.key).join(', ')}`);
  }
  const goal = p.goal ?? null;
  if (goal !== null && !GOALS.includes(goal)) errors.push(`goal must be ${GOALS.join(', ')}`);

  const paceKgPerWeek = p.paceKgPerWeek ?? null;
  if (paceKgPerWeek !== null && (!isNum(paceKgPerWeek) || paceKgPerWeek < 0 || paceKgPerWeek > 2)) {
    errors.push('paceKgPerWeek must be between 0 and 2');
  }
  const targetWeightKg = p.targetWeightKg ?? null;
  if (targetWeightKg !== null && (!isNum(targetWeightKg) || targetWeightKg < MIN_WEIGHT_KG || targetWeightKg > MAX_WEIGHT_KG)) {
    errors.push(`targetWeightKg must be between ${MIN_WEIGHT_KG} and ${MAX_WEIGHT_KG}`);
  }
  const units = p.units ?? DEFAULT_PROFILE.units;
  if (!UNITS.includes(units)) errors.push(`units must be ${UNITS.join(' or ')}`);

  const onboardingDone = Boolean(p.onboardingDone);
  const bannerDismissed = Boolean(p.bannerDismissed);

  return {
    errors,
    value: errors.length ? null : {
      displayName,
      age,
      sex,
      heightCm: heightCm == null ? null : round1(heightCm),
      weightKg: weightKg == null ? null : round1(weightKg),
      activity,
      goal,
      paceKgPerWeek: goal === 'maintain' ? 0 : paceKgPerWeek == null ? null : round2(paceKgPerWeek),
      targetWeightKg: targetWeightKg == null ? null : round1(targetWeightKg),
      units,
      onboardingDone,
      bannerDismissed,
    },
  };
};

export const hasPriorData = ({ meals = [], prefs = null } = {}) => {
  const hasRealMeals = meals.some((m) => m && m.deletedAt == null && m.source?.kind !== 'sample');
  const hasGoals = Object.values(prefs?.goals ?? {}).some((v) => v != null);
  return hasRealMeals || hasGoals;
};

export const shouldShowOnboarding = ({ profile, meals = [], prefs = null } = {}) =>
  !profile?.onboardingDone && !hasPriorData({ meals, prefs });

export const shouldOfferSetupBanner = ({ profile, meals = [], prefs = null } = {}) =>
  !profile?.bannerDismissed && hasPriorData({ meals, prefs }) && (!profile?.onboardingDone || !profile?.displayName);
