import React, { useEffect, useState } from 'react';
import {
  StyleSheet, Text, View, TextInput, ScrollView, Switch, SafeAreaView,
  KeyboardAvoidingView, Platform,
} from 'react-native';
import { toDraft, parseDraft, emptyItem, FORM_CATEGORIES } from '../domain/mealForm';
import { RevisionConflictError, MealNotFoundError, DuplicateScanError } from '../data/mealRepository';
import { scanToDraft, scanSnapshot, applyCandidate, applyPlateChoice } from '../domain/scan';
import { formatPlateDiameter, needsPlateChoice, platePickerOptions } from '../domain/plates';
import { PlateAreaPie } from './Charts';
import { Backdrop, Button, Chip, Glass, Icon, Press, SheetHeader } from './glass';
import { color, MIN_TOUCH, radius, space, tone, type } from './theme';

const fmt = (v) => (v == null ? '—' : v);
const NUTRIENT_FIELDS = [['calories', 'kcal'], ['protein', 'Protein g'], ['carbs', 'Carbs g'], ['fat', 'Fat g']];

// Create (meal = null) or edit a canonical meal. Mount with a `key` per meal so the draft resets.
// `scan` (a laptop load-cell scan) pre-fills a NEW meal for review; onScanDone('saved' | 'rejected') reports the user's decision.
export default function MealForm({ repo, meal, onClose, scan = null, scanClient = null, onScanDone }) {
  const [activeScan, setActiveScan] = useState(scan);
  const [savedPlates, setSavedPlates] = useState([]);
  const [pickingPlate, setPickingPlate] = useState(false);
  const [plateError, setPlateError] = useState(null);
  const [draft, setDraft] = useState(() => (scan ? scanToDraft(scan) : toDraft(meal)));
  const [showErrors, setShowErrors] = useState(false);
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState(null);

  useEffect(() => {
    if (!scan || !scanClient) return;
    let cancelled = false;
    scanClient.listPlates().then((list) => { if (!cancelled) setSavedPlates(list); }).catch(() => {});
    return () => { cancelled = true; };
  }, [scan, scanClient]);

  const parsed = parseDraft(draft, meal);
  const set = (patch) => setDraft((d) => ({ ...d, ...patch }));
  const setItem = (i, patch) => setDraft((d) => ({ ...d, items: d.items.map((it, j) => (j === i ? { ...it, ...patch } : it)) }));

  const pickPlate = (plate) => {
    try {
      const updated = applyPlateChoice(activeScan, plate);
      setActiveScan(updated);
      setPickingPlate(false);
      setPlateError(null);
      if ((updated.suggested_grams != null || !updated.foods?.length) && draft.items.length === 1) {
        setItem(0, { grams: String(updated.suggested_grams ?? updated.net_grams) });
      }
    } catch (e) {
      setPlateError(e.message);
    }
  };

  const save = async () => {
    setShowErrors(true);
    setSaveError(null);
    if (parsed.errors.length) return;
    setSaving(true);
    try {
      if (meal) await repo.updateMeal(meal.id, meal.revision.rev, parsed.patch);
      else if (activeScan) {
        // source.ref = scan_id is unique in SQLite, so confirming the same scan twice can never make a second meal.
        await repo.createMeal({ ...parsed.input, source: { kind: 'camera', ref: activeScan.scan_id }, originalScan: scanSnapshot(activeScan) })
          .catch((e) => { if (!(e instanceof DuplicateScanError)) throw e; });
        onScanDone?.('saved');
      } else await repo.createMeal({ ...parsed.input, source: { kind: 'manual' } });
      onClose();
    } catch (e) {
      setSaving(false);
      if (e instanceof RevisionConflictError) {
        setSaveError('This meal changed after you opened it (another edit or a cloud sync). Your changes were not saved. Close and reopen the meal to edit the latest version.');
      } else if (e instanceof MealNotFoundError) {
        setSaveError('This meal no longer exists on this device.');
      } else {
        setSaveError(`Could not save: ${e.message}`);
      }
    }
  };

  return (
    <Backdrop>
      <SafeAreaView style={{ flex: 1 }}>
        <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
          <ScrollView contentContainerStyle={{ padding: space.lg, gap: space.md }} keyboardShouldPersistTaps="handled">
            <SheetHeader title={meal ? 'Edit meal' : activeScan ? 'Review scanned meal' : 'New meal'} closeLabel="Cancel" onClose={onClose} />

            {activeScan && (
              <Text style={[type.footnote, { color: color.inkMuted, fontVariant: ['tabular-nums'] }]}>
                {activeScan.status === 'error'
                  ? `The scan failed (${activeScan.error?.message ?? 'unknown error'}). You can still enter the meal by hand; the scale read ${activeScan.measured_total_grams} g.`
                  : `Scale: ${activeScan.measured_total_grams} g${activeScan.tare_g ? ` (${activeScan.net_grams} g after the ${activeScan.tare_g} g plate)` : ''}. Check the food${activeScan.foods.length > 1 ? ' and enter the grams of each food' : ''}, then save.`}
              </Text>
            )}
            {activeScan && activeScan.status !== 'error' && activeScan.plate && (
              <Glass>
                {activeScan.plate.plate && !pickingPlate ? (
                  <View style={s.plateMatched}>
                    <View style={{ flex: 1 }}>
                      <Text style={[type.footnote, { color: color.ink, fontWeight: '700' }]}>
                        {activeScan.plate.status === 'user_selected' ? 'Selected plate: ' : 'Matched plate: '}
                        {activeScan.plate.plate.name}
                      </Text>
                      <Text style={[type.caption, { color: color.inkMuted, fontVariant: ['tabular-nums'] }]}>
                        {activeScan.plate.plate.weight_g} g subtracted
                        {formatPlateDiameter(activeScan.plate.plate.diameter_mm) ? ` · ${formatPlateDiameter(activeScan.plate.plate.diameter_mm)}` : ''}
                      </Text>
                    </View>
                    {savedPlates.length > 0 && (
                      <Press
                        onPress={() => setPickingPlate(true)}
                        accessibilityRole="button"
                        style={s.changeBtn}
                      >
                        <Text style={[type.caption, { color: color.emerald, fontWeight: '700' }]}>Change</Text>
                      </Press>
                    )}
                  </View>
                ) : (needsPlateChoice(activeScan) || pickingPlate) && (
                  <View style={{ gap: space.sm }}>
                    <Text style={[type.footnote, { color: color.ink, fontWeight: '700' }]}>Pick your plate</Text>
                    <Text style={[type.caption, { color: color.inkMuted }]}>
                      {activeScan.plate.status === 'uncertain'
                        ? 'Multiple saved plates look close. Pick the one you used to subtract its exact weight:'
                        : 'No plate matched automatically. Pick a saved plate to subtract its weight:'}
                    </Text>
                    {platePickerOptions(activeScan, savedPlates).length === 0 ? (
                      <Text style={[type.caption, { color: color.inkMuted }]}>No saved plates yet — using fallback scale tare.</Text>
                    ) : (
                      platePickerOptions(activeScan, savedPlates).map((p) => (
                        <Press
                          key={p.id}
                          onPress={() => !p.tooHeavy && pickPlate(p)}
                          disabled={p.tooHeavy}
                          accessibilityRole="button"
                          accessibilityState={{ disabled: p.tooHeavy }}
                          pressedStyle={{ opacity: 0.75 }}
                          style={[s.plateOpt, p.tooHeavy && { opacity: 0.45 }]}
                        >
                          <Text style={[type.footnote, { color: color.ink, fontWeight: '600' }]}>{p.name}</Text>
                          <Text style={[type.caption, { color: color.inkMuted, fontVariant: ['tabular-nums'] }]}>
                            {p.weight_g} g{p.tooHeavy ? ' (heavier than scale reading)' : ''}
                          </Text>
                        </Press>
                      ))
                    )}
                    {pickingPlate && (
                      <Press onPress={() => setPickingPlate(false)} accessibilityRole="button" style={{ minHeight: MIN_TOUCH, justifyContent: 'center' }}>
                        <Text style={[type.caption, { color: color.emerald, fontWeight: '700' }]}>Keep current plate</Text>
                      </Press>
                    )}
                    {plateError && <Text style={[type.footnote, { color: color.danger }]} accessibilityRole="alert">{plateError}</Text>}
                  </View>
                )}
              </Glass>
            )}
            {activeScan?.area && (
              <Glass>
                <PlateAreaPie area={activeScan.area} />
              </Glass>
            )}
            {meal?.source.kind === 'camera' && (
              <Text style={[type.footnote, { color: color.inkMuted }]}>Scanned meal: the original scan result is kept unchanged; you are editing your corrected copy.</Text>
            )}

            <Glass>
              <View style={{ gap: space.sm }}>
                <Text style={[type.headline, { color: color.ink }]}>Meal</Text>
                <View style={[s.row, { flexWrap: 'wrap' }]}>
                  {FORM_CATEGORIES.map((c) => (
                    <Chip
                      key={c}
                      selected={draft.category === c}
                      label={c[0].toUpperCase() + c.slice(1)}
                      onPress={() => set({ category: c })}
                    />
                  ))}
                </View>

                <View style={[s.row, { justifyContent: 'space-between', marginTop: space.xs }]}>
                  <Text style={[type.headline, { color: color.ink }]}>Date and time</Text>
                  <View style={s.row}>
                    <Text style={[type.footnote, { color: color.inkMuted }]}>Undated</Text>
                    <Switch value={draft.undated} onValueChange={(v) => set({ undated: v })} accessibilityLabel="Undated meal" />
                  </View>
                </View>
                {!draft.undated && (
                  <View style={s.row}>
                    <TextInput style={[s.input, { flex: 1.4 }]} value={draft.date} onChangeText={(v) => set({ date: v })} placeholder="YYYY-MM-DD" placeholderTextColor={color.inkFaint} accessibilityLabel="Date" />
                    <TextInput style={[s.input, { flex: 1 }]} value={draft.time} onChangeText={(v) => set({ time: v })} placeholder="h:mm AM/PM" placeholderTextColor={color.inkFaint} accessibilityLabel="Time" />
                    <Press style={s.smallBtn} onPress={() => { const n = toDraft(null); set({ date: n.date, time: n.time }); }} accessibilityRole="button" accessibilityLabel="Set date and time to now">
                      <Text style={[type.footnote, { color: color.emerald, fontWeight: '700' }]}>Now</Text>
                    </Press>
                  </View>
                )}
              </View>
            </Glass>

            <View style={{ gap: space.sm }}>
              <Text style={[type.headline, { color: color.ink }]}>
                Foods <Text style={[type.footnote, { color: color.inkMuted }]}>(nutrients per 100 g; leave blank if unknown)</Text>
              </Text>
              {draft.items.map((it, i) => (
                <Glass key={i}>
                  <View style={{ gap: space.sm }}>
                    <View style={s.row}>
                      <TextInput style={[s.input, { flex: 2 }]} value={it.name} onChangeText={(v) => setItem(i, { name: v })} placeholder="Food name" placeholderTextColor={color.inkFaint} accessibilityLabel={`Food ${i + 1} name`} />
                      <TextInput style={[s.input, { flex: 1 }]} value={it.grams} onChangeText={(v) => setItem(i, { grams: v })} placeholder="grams" placeholderTextColor={color.inkFaint} keyboardType="decimal-pad" accessibilityLabel={`Food ${i + 1} grams`} />
                    </View>
                    {activeScan?.foods.find((f) => f.region_id === it.regionId)?.candidates.map((c) => (
                      <Chip
                        key={`${c.taxonomy}:${c.label}`}
                        selected={it.name === c.label}
                        label={`${c.label} ${Math.round(c.confidence * 100)}%`}
                        onPress={() => setItem(i, applyCandidate(it, c))}
                      />
                    ))}
                    <View style={s.row}>
                      {NUTRIENT_FIELDS.map(([k, ph]) => (
                        <TextInput key={k} style={[s.input, { flex: 1 }]} value={it[k]} onChangeText={(v) => setItem(i, { [k]: v })} placeholder={ph} placeholderTextColor={color.inkFaint} keyboardType="decimal-pad" accessibilityLabel={`Food ${i + 1} ${k} per 100 grams`} />
                      ))}
                    </View>
                    {draft.items.length > 1 && (
                      <Press onPress={() => set({ items: draft.items.filter((_, j) => j !== i) })} accessibilityRole="button" hitSlop={{ top: 10, bottom: 10, left: 8, right: 8 }} style={s.removeRow}>
                        <Icon name="trash" color={color.danger} size={16} />
                        <Text style={[type.footnote, { color: color.danger, fontWeight: '600' }]}>Remove food</Text>
                      </Press>
                    )}
                  </View>
                </Glass>
              ))}
              <Button variant="secondary" icon="plus" label="Add another food" onPress={() => set({ items: [...draft.items, emptyItem()] })} />
            </View>

            <Glass>
              <Text style={[type.footnote, { color: color.emerald, fontWeight: '700', fontVariant: ['tabular-nums'] }]}>
                Meal total: {parsed.totals ? `${fmt(parsed.totals.calories)} kcal · P ${fmt(parsed.totals.protein)} g · C ${fmt(parsed.totals.carbs)} g · F ${fmt(parsed.totals.fat)} g` : 'fix the food fields to see totals'}
              </Text>
            </Glass>

            {showErrors && parsed.errors.map((e) => <Text key={e} style={[type.footnote, { color: color.danger }]} accessibilityRole="alert">• {e}</Text>)}
            {saveError && <Text style={[type.footnote, { color: color.danger }]} accessibilityRole="alert">{saveError}</Text>}

            <Button label={saving ? 'Saving…' : 'Save on this device'} onPress={save} disabled={saving} />
            {activeScan && (
              <Button variant="danger" label="Reject this scan" onPress={() => { onScanDone?.('rejected'); onClose(); }} style={{ marginBottom: space.lg }} />
            )}
          </ScrollView>
        </KeyboardAvoidingView>
      </SafeAreaView>
    </Backdrop>
  );
}

const s = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center', gap: space.sm },
  input: {
    minHeight: MIN_TOUCH,
    borderWidth: 1,
    borderColor: color.track,
    borderRadius: radius.md,
    backgroundColor: 'rgba(255,255,255,0.85)',
    paddingHorizontal: space.sm,
    paddingVertical: space.sm,
    ...type.footnote,
    color: color.ink,
    fontVariant: ['tabular-nums'],
  },
  smallBtn: { minHeight: MIN_TOUCH, paddingHorizontal: space.md, justifyContent: 'center', borderRadius: radius.md, backgroundColor: tone.ok.bg },
  removeRow: { flexDirection: 'row', alignItems: 'center', gap: space.xs, minHeight: MIN_TOUCH, alignSelf: 'flex-start' },
  plateMatched: { flexDirection: 'row', alignItems: 'center', gap: space.sm },
  changeBtn: { minHeight: MIN_TOUCH, paddingHorizontal: space.md, justifyContent: 'center', borderRadius: radius.md, backgroundColor: tone.ok.bg },
  plateOpt: { minHeight: MIN_TOUCH, justifyContent: 'center', paddingHorizontal: space.md, paddingVertical: space.sm, borderRadius: radius.md, backgroundColor: 'rgba(255,255,255,0.85)', borderWidth: 1, borderColor: color.track },
});
