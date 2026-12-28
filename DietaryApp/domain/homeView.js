import { provenance } from './analytics.js';

// Pure view-models for the Home screen. Every number comes from analytics.summarize(); nothing is recomputed here,
// and unknown stays null (rendered as a dash), never 0.

const row = (sum, n) => {
  const { total, missingMeals } = sum.nutrients[n];
  const goal = sum.goals?.[n]?.goal ?? null;
  return {
    key: n,
    total,
    goal,
    fraction: goal && total != null ? Math.min(total / goal, 1) : 0,
    over: goal != null && total != null && total > goal,
    lowerBound: total != null && missingMeals > 0, // some meals lack this nutrient, so the real figure may be higher
  };
};

// `sum` = summarize(meals, { from: today, to: today, goals }).
export const todayOverview = (sum) => ({
  mealCount: sum.mealCount,
  calories: row(sum, 'calories'),
  macros: ['protein', 'carbs', 'fat'].map((n) => row(sum, n)),
});

// One short status for the header pill. Raw sync errors stay in the console; the user only sees what to expect.
export const syncPill = ({ paired, uid, conflicts = 0, unsynced = 0, status = null } = {}) => {
  const connected = paired !== undefined ? paired : Boolean(uid);
  if (!connected) return null;   // not connected: nothing to report (meals are always kept on the phone)
  if (conflicts) return { tone: 'warn', label: `${conflicts} ${conflicts === 1 ? 'meal needs' : 'meals need'} your choice` };
  if (status?.state === 'error') return { tone: 'warn', label: 'Backup paused · scanner offline' };
  if (status?.state === 'syncing') return { tone: 'info', label: 'Backing up…' };
  if (unsynced) return { tone: 'info', label: `${unsynced} waiting to back up` };
  if (status?.state === 'idle') return { tone: 'ok', label: 'Backed up' };
  return null;
};

// 'unpaired' = no scanner address/token saved; 'offline' = last poll failed; 'online' = last poll succeeded.
export const scaleIndicator = (link) => ({
  unpaired: { tone: 'neutral', title: 'Scale not set up', body: 'This app build has no scanner address. You can still log meals by hand.' },
  offline: { tone: 'warn', title: 'Scanner offline', body: 'Check that the scanner is on and Tailscale is connected. You can still log meals by hand.' },
  shutting_down: { tone: 'info', title: 'Scanner turning off', body: 'Wait 15 seconds before unplugging power. You can still log meals by hand.' },
  online: { tone: 'ok', title: 'Scale connected', body: 'Place your plate on the scale. The meal appears here to review.' },
}[link] ?? { tone: 'neutral', title: 'Looking for your scale…', body: 'Meals you log by hand are saved right away.' });

// Camera values are scan estimates until the user corrects them; typed-in values are the user's own.
export const mealTag = (m) => {
  const p = provenance(m);
  if (p.source === 'sample') return { label: 'Sample', tone: 'warn' };
  if (p.source === 'camera') return p.edited ? { label: 'Corrected', tone: 'ok' } : { label: 'Estimated', tone: 'info' };
  return null;
};

// Colour and strength of the Dashboard calorie ring for today's intake.
// 0 kcal = clear, 50% of goal = half strength green, 100% = full green. Past the goal it turns
// yellow -> orange -> red (110% / 125% / 140%+). Strength is 1 once over.
const GREEN = [34, 197, 94];
const OVER_STOPS = [[1, GREEN], [1.1, [234, 179, 8]], [1.25, [249, 115, 22]], [1.4, [239, 68, 68]]];
const rgb = (c, a = 1) => `rgba(${c.map(Math.round).join(',')},${a})`;
export const intakeTone = (total, goal) => {
  if (total == null || !(total > 0)) return { strength: 0, color: rgb(GREEN), ringColor: rgb(GREEN, 0.45), over: false };
  if (!(goal > 0)) return { strength: 0.35, color: rgb(GREEN), ringColor: rgb(GREEN, 0.6), over: false }; // no goal: a mild hint
  const ratio = total / goal;
  if (ratio <= 1) return { strength: ratio, color: rgb(GREEN), ringColor: rgb(GREEN, 0.45 + 0.55 * ratio), over: false };
  let c = OVER_STOPS[OVER_STOPS.length - 1][1];
  for (let i = 1; i < OVER_STOPS.length; i++) {
    const [r0, c0] = OVER_STOPS[i - 1], [r1, c1] = OVER_STOPS[i];
    if (ratio <= r1) { const t = (ratio - r0) / (r1 - r0); c = c0.map((v, k) => v + (c1[k] - v) * t); break; }
  }
  return { strength: 1, color: rgb(c), ringColor: rgb(c), over: true };
};
