// Laptop scan (testbench /api/scans) -> meal form draft -> canonical meal input. Pure (no React, no network).
// Unknown nutrition stays blank/null, never 0. The scan is only a suggestion until the user confirms the form.
import { toDraft, emptyItem } from './mealForm.js';
import { extractMicros } from './micronutrients.js';

const numStr = (v) => (v == null ? '' : String(v));
const normLabel = (s) => String(s ?? '').trim().toLowerCase().replace(/\s+/g, ' ');

// Mirrors testbench/identity.py: same-food equivalents across FoodSeg103 (YOLO) and Food-101 (MobileNet).
// Notably "rice" vs "fried rice" are NOT in SAME_FOOD, so they remain distinct and trigger a conflict choice.
export const SCAN_CONFIDENT = 0.8;
const SAME_FOOD = {
  hamburg: new Set(['hamburger']),
  cake: new Set(['chocolate cake', 'carrot cake', 'red velvet cake', 'cheesecake', 'cup cakes', 'strawberry shortcake']),
  pie: new Set(['apple pie']),
  salad: new Set(['caesar salad', 'greek salad', 'caprese salad', 'beet salad', 'seaweed salad']),
  soup: new Set(['french onion soup', 'hot and sour soup', 'miso soup']),
  pasta: new Set(['spaghetti bolognese', 'spaghetti carbonara', 'macaroni and cheese', 'ravioli']),
  noodles: new Set(['ramen', 'pad thai', 'pho']),
  'wonton dumplings': new Set(['dumplings', 'gyoza']),
  bread: new Set(['garlic bread']),
  pork: new Set(['pork chop', 'pulled pork sandwich']),
  shellfish: new Set(['mussels', 'oysters', 'scallops']),
  crab: new Set(['crab cakes']),
  egg: new Set(['deviled eggs']),
  'chicken duck': new Set(['chicken wings', 'chicken curry', 'peking duck']),
  steak: new Set(['filet mignon', 'prime rib', 'beef carpaccio']),
  'fried meat': new Set(['chicken wings']),
  pudding: new Set(['bread pudding']),
};

export const sameFood = (yoloLabel, dishLabel) => {
  const y = normLabel(yoloLabel);
  const d = normLabel(dishLabel);
  if (!y || !d) return false;
  return y === d || Boolean(SAME_FOOD[y]?.has(d));
};

const bestBySource = (candidates, source) => {
  let best = null;
  for (const c of candidates) {
    if (c?.source === source && (!best || (c.confidence ?? 0) > (best.confidence ?? 0))) best = c;
  }
  return best;
};

// Assess confidence & disagreement for one detected scan region, returning unique quick-pick candidates.
export const assessScanFood = (food) => {
  const cands = Array.isArray(food?.candidates) ? food.candidates : [];
  const yolo = bestBySource(cands, 'yolo') ?? (!cands[0]?.source ? cands[0] ?? null : null);
  const mobilenet = bestBySource(cands, 'mobilenet');

  let status = food?.decision?.status ?? null;
  if (!status) {
    if (yolo && mobilenet && sameFood(yolo.label, mobilenet.label)) {
      status = 'agreed';
    } else {
      const yOk = (yolo?.confidence ?? 0) >= SCAN_CONFIDENT;
      const mOk = (mobilenet?.confidence ?? 0) >= SCAN_CONFIDENT;
      if (yOk && mOk) status = 'conflict';
      else if (yOk) status = 'yolo_confident';
      else if (mOk) status = 'mobilenet_confident';
      else status = 'uncertain';
    }
  }

  const pick = status === 'agreed' || status === 'yolo_confident'
    ? (yolo ?? cands[0] ?? null)
    : status === 'mobilenet_confident'
      ? (mobilenet ?? cands[0] ?? null)
      : null;

  const ordered = status === 'conflict' ? [yolo, mobilenet, ...cands].filter(Boolean) : cands;
  const seen = new Set();
  const choices = [];
  for (const c of ordered) {
    const key = `${c.taxonomy ?? ''}:${normLabel(c.label)}`;
    if (!c.label || seen.has(key)) continue;
    seen.add(key);
    choices.push({
      key,
      label: c.label,
      taxonomy: c.taxonomy ?? null,
      source: c.source ?? null,
      confidence: c.confidence ?? 0,
      confidencePct: Math.round((c.confidence ?? 0) * 100),
      hasNutrition: Boolean(c.per_100g),
      candidate: c,
    });
    if (choices.length >= 5) break;
  }

  const topCandidate = pick ?? cands[0] ?? null;
  return {
    status,
    needsChoice: status === 'conflict' || status === 'uncertain',
    topCandidate,
    yolo,
    mobilenet,
    choices,
  };
};

// Look up model confidence for the currently entered food name on a scanned region.
export const candidateConfidenceForItem = (food, itemName) => {
  const target = normLabel(itemName);
  if (!target) return null;
  const cands = Array.isArray(food?.candidates) ? food.candidates : [];
  let match = null;
  for (const c of cands) {
    if (normLabel(c.label) === target && (!match || (c.confidence ?? 0) > (match.confidence ?? 0))) match = c;
  }
  if (!match) return null;
  return {
    confidencePct: Math.round((match.confidence ?? 0) * 100),
    source: match.source ?? null,
    hasNutrition: Boolean(match.per_100g),
    candidate: match,
  };
};

// USDA per-100g fields (testbench names) -> the app's nutrient names. Missing stays blank.
export const candidateNutrients = (cand) => ({
  calories: numStr(cand?.per_100g?.energy_kcal),
  protein: numStr(cand?.per_100g?.protein_g),
  carbs: numStr(cand?.per_100g?.carbs_g),
  fat: numStr(cand?.per_100g?.fat_g),
  micros: cand?.per_100g ? extractMicros(cand.per_100g) : null,
});

export const applyCandidate = (item, cand) => ({ ...item, name: cand.label, resolved: true, ...candidateNutrients(cand) });

// One item per detected food using its assessed candidate. Grams are prefilled only when the plate holds exactly one food:
// with several, the user must allocate the portions (blank grams fails validation until they do).
export const scanToDraft = (scan, nowMs = Date.now()) => {
  const items = (scan.foods ?? []).map((f) => {
    const assessment = assessScanFood(f);
    const chosen = assessment.topCandidate ?? f.candidates?.[0];
    const base = { ...emptyItem(), regionId: f.region_id, grams: scan.foods.length === 1 ? numStr(scan.suggested_grams ?? scan.net_grams) : '' };
    const next = chosen ? applyCandidate(base, chosen) : base;
    return { ...next, resolved: !assessment.needsChoice };
  });
  return { ...toDraft(null, nowMs), items: items.length ? items : [{ ...emptyItem(), grams: numStr(scan.net_grams) }] };
};

// Stored unchanged in meals.original_scan_json as provenance (candidates, USDA record ids, measured weight).
export const scanSnapshot = (scan) => ({
  scanId: scan.scan_id, resultId: scan.result_id, scannedAt: scan.timestamp, measuredTotalGrams: scan.measured_total_grams,
  tareG: scan.tare_g, netGrams: scan.net_grams, foods: scan.foods, plate: scan.plate ?? null, area: scan.area ?? null,
});

// The user picked a saved plate for an "uncertain" (or unmatched) scan: subtract THAT plate's weight. Never guess one.
export const applyPlateChoice = (scan, plate) => {
  const net = Math.round((scan.measured_total_grams - plate.weight_g) * 10) / 10;
  if (!(net > 0)) throw new Error('That plate weighs more than what is on the scale');
  return { ...scan, tare_g: plate.weight_g, net_grams: net, suggested_grams: scan.foods?.length === 1 ? net : null,
    plate: { ...scan.plate, status: 'user_selected', plate } };
};
