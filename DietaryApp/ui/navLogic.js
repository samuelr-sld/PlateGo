/**
 * Pure navigation & Android hardware-back helpers for the 5-tab shell.
 * Kept free of React Native imports so Node tests can verify it directly.
 */

export const TABS = [
  { key: 'dashboard', label: 'Dashboard', icon: 'home' },
  { key: 'meals', label: 'Meals', icon: 'utensils' },
  { key: 'plates', label: 'Plates', icon: 'scale' },
  { key: 'assistant', label: 'Assistant', icon: 'chat' },
  { key: 'profile', label: 'Profile', icon: 'user' },
];

export const TAB_KEYS = TABS.map((t) => t.key);

/**
 * Resolves Android hardware back behavior:
 *  1. Close topmost open modal/sheet first (detail/form/scan -> micros -> insights).
 *  2. Otherwise, if not on dashboard, switch to dashboard.
 *  3. Otherwise, stay on dashboard (returns 'stay', never exits app).
 */
export function resolveBackAction({
  activeTab = 'dashboard',
  detailOpen = false,
  formOpen = false,
  scanOpen = false,
  mealMicrosOpen = false,
  microsOpen = false,
  insightsOpen = false,
} = {}) {
  if (scanOpen) return 'close_scan';
  if (formOpen) return 'close_form';
  if (mealMicrosOpen) return 'close_meal_micros';
  if (detailOpen) return 'close_detail';
  if (microsOpen) return 'close_micros';
  if (insightsOpen) return 'close_insights';
  if (activeTab !== 'dashboard') return 'go_dashboard';
  return 'stay';
}

/** Clamps a horizontal tab-pill translation offset within [0, (tabCount - 1) * tabWidth]. */
export function clampTabOffset(rawX, tabWidth, tabCount) {
  if (!Number.isFinite(rawX) || !Number.isFinite(tabWidth) || tabWidth <= 0 || tabCount <= 1) {
    return 0;
  }
  const maxOffset = (tabCount - 1) * tabWidth;
  return Math.max(0, Math.min(maxOffset, rawX));
}

/** Resolves the nearest valid tab index for a dragged horizontal pill offset. */
export function resolveDraggedTabIndex(offsetX, tabWidth, tabCount) {
  if (!Number.isFinite(offsetX) || !Number.isFinite(tabWidth) || tabWidth <= 0 || tabCount <= 1) {
    return 0;
  }
  const clamped = clampTabOffset(offsetX, tabWidth, tabCount);
  return Math.max(0, Math.min(tabCount - 1, Math.round(clamped / tabWidth)));
}

const FLICK_UP_PX_PER_MS = -1.2;   // only an aggressive pull up reveals the bar; slow scrolling up keeps it hidden
const HIDE_AFTER_PX = 48;
// Pure decision, unit-tested: next hidden state from the previous scroll sample and the new one.
export const nextTabBarHidden = (hidden, prev, y, t) => {
  if (y <= HIDE_AFTER_PX) return false;
  const dy = y - prev.y;
  const v = dy / Math.max(t - prev.t, 1);
  if (v <= FLICK_UP_PX_PER_MS) return false;
  if (dy > 6) return true;
  return hidden;
};

// Swipe-based variant (Assistant tab, where a short chat cannot scroll): dy = finger movement in px (down > 0), dt in ms.
// A quick downward pull reveals the bar; a deliberate upward swipe hides it; taps change nothing.
export const swipeTabBarHidden = (hidden, dy, dt) => {
  if (dy >= 40 && dy / Math.max(dt, 1) >= 0.5) return false;
  if (dy <= -24) return true;
  return hidden;
};
