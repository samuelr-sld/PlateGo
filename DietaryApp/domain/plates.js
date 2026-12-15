// Saved plates & scan area presentation helpers (pure, no React, no network).
// Plate dimensions are stored in mm by testbench (`diameter_mm`), entered by users in cm (`diameterCm`).

export const validatePlateRegistration = ({ name, diameterCm } = {}) => {
  const errors = [];
  const trimmed = String(name ?? '').trim();
  if (!trimmed) errors.push('Enter a name for this plate.');
  else if (trimmed.length > 60) errors.push('Plate name must be at most 60 characters.');

  let diameter_mm = null;
  const rawD = diameterCm == null ? '' : String(diameterCm).trim();
  if (rawD !== '') {
    const cm = Number(rawD.replace(',', '.'));
    if (!Number.isFinite(cm) || cm <= 0 || cm > 60) {
      errors.push('Diameter must be between 0 and 60 cm (or leave blank).');
    } else {
      diameter_mm = Math.round(cm * 100) / 10;
    }
  }
  return { errors, value: errors.length ? null : { name: trimmed, diameter_mm } };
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
