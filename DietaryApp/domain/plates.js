// Saved plates & scan area presentation helpers (pure, no React, no network).
// Plate dimensions are stored in mm by testbench (`diameter_mm`) and measured automatically.

export const validatePlateRegistration = ({ name } = {}) => {
  const errors = [];
  const trimmed = String(name ?? '').trim();
  if (!trimmed) errors.push('Enter a name for this plate.');
  else if (trimmed.length > 60) errors.push('Plate name must be at most 60 characters.');
  return { errors, value: errors.length ? null : { name: trimmed } };
};

export const needsPlateChoice = (scan) =>
  scan?.plate?.status === 'uncertain' || scan?.plate?.status === 'none';

export const platePickerOptions = (scan, allPlates = []) => {
  const cands = Array.isArray(scan?.plate?.candidates) ? scan.plate.candidates : [];
  const seen = new Set(cands.map((p) => p.id));
  const merged = [
    ...cands.map((p) => ({ ...p, isCandidate: true })),
    ...(allPlates ?? []).filter((p) => p && !seen.has(p.id)).map((p) => ({ ...p, isCandidate: false })),
  ];
  const gross = scan?.measured_total_grams;
  return merged.map((p) => ({
    ...p,
    tooHeavy: !(typeof gross === 'number' && gross - p.weight_g > 0),
  }));
};

export const formatPlateDiameter = (diameterMm) =>
  diameterMm == null ? null : `${Math.round(diameterMm) / 10} cm`;

// Preserves backend area numbers verbatim without recomputing percentages or cm².
export const normalizePlateArea = (area) => {
  if (!area || !Array.isArray(area.slices) || !area.slices.length) return null;
  return {
    plateCm2: area.plate_cm2 ?? null,
    foodPct: area.food_pct ?? null,
    note: area.note || 'Area is not weight.',
    slices: area.slices.map((s, i) => ({
      key: s.region_id != null ? String(s.region_id) : `empty-${i}`,
      regionId: s.region_id ?? null,
      label: s.label,
      platePct: s.plate_pct,
      cm2: s.cm2 ?? null,
      isEmpty: s.region_id == null && s.label === 'empty',
    })),
  };
};

export const SHUTDOWN_CONFIRM = {
  title: 'Turn off the scanner?',
  message: 'To turn it on again you must unplug its power and plug it back in.',
  cancelLabel: 'Cancel',
  confirmLabel: 'Turn off',
};

export const SHUTDOWN_MESSAGES = {
  shuttingDown: 'Scanner is turning off. Wait 20 seconds before unplugging it.',
  unsupported: "This scanner can't be turned off from the app.",
  offline: "Can't reach the scanner. Check that it is on and Tailscale is connected.",
};

export const describeShutdownError = (err) => {
  if (err?.status === 404 || err?.status === 405) return SHUTDOWN_MESSAGES.unsupported;
  if (err?.status === 401) return err.message || 'Scanner rejected authorization.';
  if (err?.status) return err.message || `Scanner returned HTTP ${err.status}.`;
  return SHUTDOWN_MESSAGES.offline;
};

export const requestScannerShutdown = async ({ confirm, shutdown }) => {
  const approved = await confirm(SHUTDOWN_CONFIRM);
  if (!approved) return { status: 'cancelled' };
  try {
    await shutdown();
    return { status: 'shutting_down', message: SHUTDOWN_MESSAGES.shuttingDown };
  } catch (err) {
    return { status: 'error', message: describeShutdownError(err) };
  }
};
