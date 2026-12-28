import React, { useEffect, useState } from 'react';
import {
  Keyboard, KeyboardAvoidingView, Platform, ScrollView, StyleSheet, Switch, Text, TextInput, View,
} from 'react-native';
import { DuplicateScanError, MealNotFoundError, RevisionConflictError } from '../data/mealRepository';
import { emptyItem, FORM_CATEGORIES, parseDraft, toDraft } from '../domain/mealForm';
import { formatPlateDiameter, needsPlateChoice, platePickerOptions } from '../domain/plates';
import { applyCandidate, applyPlateChoice, assessScanFood, candidateConfidenceForItem, scanSnapshot, scanToDraft } from '../domain/scan';
import { PlateAreaPie } from './Charts';
import { Banner, Button, Card, Chip, Icon, Press, Screen, SheetHeader, Tag, cap, fmt } from './components';
import { MIN_TOUCH, useTheme } from './theme';

const NUTRIENT_FIELDS = [['calories', 'kcal'], ['protein', 'Protein g'], ['carbs', 'Carbs g'], ['fat', 'Fat g']];

// Create (meal = null) or edit a canonical meal. Mount with a `key` per meal so the draft resets.
// `scan` (a laptop load-cell scan) pre-fills a NEW meal for review; onScanDone('saved' | 'rejected') reports the user's decision.
export default function MealForm({ repo, meal, onClose, scan = null, scanClient = null, onScanDone }) {
  const { colors, radius, space, type } = useTheme();
  const [activeScan, setActiveScan] = useState(scan);
  const [savedPlates, setSavedPlates] = useState([]);
  const [pickingPlate, setPickingPlate] = useState(false);
  const [plateError, setPlateError] = useState(null);
  const [draft, setDraft] = useState(() => (scan ? scanToDraft(scan) : toDraft(meal)));
  const [showErrors, setShowErrors] = useState(false);
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState(null);
  const [androidKbH, setAndroidKbH] = useState(0);

  useEffect(() => {
    if (Platform.OS !== 'android') return undefined;
    const s1 = Keyboard.addListener('keyboardDidShow', (e) => setAndroidKbH(e?.endCoordinates?.height ?? 0));
    const s2 = Keyboard.addListener('keyboardDidHide', () => setAndroidKbH(0));
    return () => { s1.remove(); s2.remove(); };
  }, []);

  useEffect(() => {
    if (!scan || !scanClient) return;
    let cancelled = false;
    scanClient.listPlates().then((list) => { if (!cancelled) setSavedPlates(list); }).catch(() => {});
    return () => { cancelled = true; };
  }, [scan, scanClient]);

  const parsed = parseDraft(draft, meal);
  const unresolvedCount = activeScan
    ? draft.items.filter((it) => {
      const scanFood = activeScan.foods?.find((f) => f.region_id === it.regionId);
      return scanFood && assessScanFood(scanFood).needsChoice && !it.resolved;
    }).length
    : 0;
  const set = (patch) => setDraft((d) => ({ ...d, ...patch }));
  const setItem = (i, patch) => setDraft((d) => ({ ...d, items: d.items.map((it, j) => (j === i ? { ...it, ...patch } : it)) }));

  const inputStyle = [
    s.input,
    {
      borderColor: colors.border,
      borderRadius: radius.md,
      backgroundColor: colors.surface,
      paddingHorizontal: space.sm,
      paddingVertical: space.sm,
      ...type.footnote,
      color: colors.text,
    },
  ];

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
    <Screen padded={false} edges={['top', 'bottom', 'left', 'right']}>
      <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
        <ScrollView contentContainerStyle={{ padding: space.lg, paddingBottom: space.lg + androidKbH, gap: space.md }} keyboardShouldPersistTaps="handled">
          <SheetHeader title={meal ? 'Edit meal' : activeScan ? 'Review scanned meal' : 'New meal'} closeLabel="Cancel" onClose={onClose} />

          {activeScan && (
            <Text style={[type.footnote, { color: colors.textSecondary, fontVariant: ['tabular-nums'] }]}>
              {activeScan.status === 'error'
                ? `The scan failed (${activeScan.error?.message ?? 'unknown error'}). You can still enter the meal by hand; the scale read ${fmt(activeScan.measured_total_grams)} g.`
                : `Scale: ${fmt(activeScan.measured_total_grams)} g${activeScan.tare_g ? ` (${fmt(activeScan.net_grams)} g after the ${fmt(activeScan.tare_g)} g plate)` : ''}. Check the food${activeScan.foods.length > 1 ? ' and enter the grams of each food' : ''}, then save.`}
            </Text>
          )}
          {unresolvedCount > 0 && (
            <Banner
              tone="warn"
              title={`${unresolvedCount} ${unresolvedCount === 1 ? 'food needs' : 'foods need'} a quick choice`}
              body="Two detections look close or low-confidence. Tap the right food below before saving."
            />
          )}
          {activeScan && activeScan.status !== 'error' && activeScan.plate && (
            <Card>
              {activeScan.plate.plate && !pickingPlate ? (
                <View style={[s.row, { gap: space.sm }]}>
                  <View style={{ flex: 1 }}>
                    <Text style={[type.footnote, { color: colors.text, fontWeight: '700' }]}>
                      {activeScan.plate.status === 'user_selected' ? 'Selected plate: ' : 'Matched plate: '}
                      {activeScan.plate.plate.name}
                    </Text>
                    <Text style={[type.caption, { color: colors.textSecondary, fontVariant: ['tabular-nums'] }]}>
                      {activeScan.plate.plate.weight_g} g subtracted
                      {formatPlateDiameter(activeScan.plate.plate.diameter_mm) ? ` · ${formatPlateDiameter(activeScan.plate.plate.diameter_mm)}` : ''}
                    </Text>
                  </View>
                  {savedPlates.length > 0 && (
                    <Press
                      onPress={() => setPickingPlate(true)}
                      accessibilityRole="button"
                      style={[s.changeBtn, { paddingHorizontal: space.md, borderRadius: radius.md, backgroundColor: colors.accentSurface }]}
                    >
                      <Text style={[type.caption, { color: colors.accentText, fontWeight: '700' }]}>Change</Text>
                    </Press>
                  )}
                </View>
              ) : (needsPlateChoice(activeScan) || pickingPlate) && (
                <View style={{ gap: space.sm }}>
                  <Text style={[type.footnote, { color: colors.text, fontWeight: '700' }]}>Pick your plate</Text>
                  <Text style={[type.caption, { color: colors.textSecondary }]}>
                    {activeScan.plate.status === 'uncertain'
                      ? 'Multiple saved plates look close. Pick the one you used to subtract its exact weight:'
                      : 'No plate matched automatically. Pick a saved plate to subtract its weight:'}
                  </Text>
                  {platePickerOptions(activeScan, savedPlates).length === 0 ? (
                    <Text style={[type.caption, { color: colors.textSecondary }]}>No saved plates yet — using fallback scale tare.</Text>
                  ) : (
                    platePickerOptions(activeScan, savedPlates).map((p) => (
                      <Press
                        key={p.id}
                        onPress={() => !p.tooHeavy && pickPlate(p)}
                        disabled={p.tooHeavy}
                        accessibilityRole="button"
                        accessibilityState={{ disabled: p.tooHeavy }}
                        pressedStyle={{ opacity: 0.75 }}
                        style={[
                          s.plateOpt,
                          {
                            paddingHorizontal: space.md,
                            paddingVertical: space.sm,
                            borderRadius: radius.md,
                            backgroundColor: colors.surface,
                            borderColor: colors.border,
                          },
                          p.tooHeavy && { opacity: 0.45 },
                        ]}
                      >
                        <Text style={[type.footnote, { color: colors.text, fontWeight: '600' }]}>{p.name}</Text>
                        <Text style={[type.caption, { color: colors.textSecondary, fontVariant: ['tabular-nums'] }]}>
                          {p.weight_g} g{p.tooHeavy ? ' (heavier than scale reading)' : ''}
                        </Text>
                      </Press>
                    ))
                  )}
                  {pickingPlate && (
                    <Press onPress={() => setPickingPlate(false)} accessibilityRole="button" style={{ minHeight: MIN_TOUCH, justifyContent: 'center' }}>
                      <Text style={[type.caption, { color: colors.accentText, fontWeight: '700' }]}>Keep current plate</Text>
                    </Press>
                  )}
                  {plateError && <Text style={[type.footnote, { color: colors.status.error }]} accessibilityRole="alert">{plateError}</Text>}
                </View>
              )}
            </Card>
          )}
          {activeScan?.area && (
            <Card>
              <PlateAreaPie area={activeScan.area} />
            </Card>
          )}
          {meal?.source.kind === 'camera' && (
            <Text style={[type.footnote, { color: colors.textSecondary }]}>
              Scanned meal: the original scan result is kept unchanged; you are editing your corrected copy.
            </Text>
          )}

          <Card>
            <View style={{ gap: space.sm }}>
              <Text style={[type.headline, { color: colors.text }]}>Meal</Text>
              <View style={[s.row, { gap: space.sm, flexWrap: 'wrap' }]}>
                {FORM_CATEGORIES.map((c) => (
                  <Chip
                    key={c}
                    selected={draft.category === c}
                    label={c[0].toUpperCase() + c.slice(1)}
                    onPress={() => set({ category: c })}
                  />
                ))}
              </View>

              <View style={[s.row, { gap: space.sm, justifyContent: 'space-between', marginTop: space.xs }]}>
                <Text style={[type.headline, { color: colors.text }]}>Date and time</Text>
                <View style={[s.row, { gap: space.sm }]}>
                  <Text style={[type.footnote, { color: colors.textSecondary }]}>Undated</Text>
                  <Switch
                    value={draft.undated}
                    onValueChange={(v) => set({ undated: v })}
                    trackColor={{ false: colors.track, true: colors.primary }}
                    thumbColor={colors.elevated}
                    accessibilityLabel="Undated meal"
                  />
                </View>
              </View>
              {!draft.undated && (
                <View style={[s.row, { gap: space.sm }]}>
                  <TextInput style={[inputStyle, { flex: 1.4 }]} value={draft.date} onChangeText={(v) => set({ date: v })} placeholder="YYYY-MM-DD" placeholderTextColor={colors.textMuted} accessibilityLabel="Date" />
                  <TextInput style={[inputStyle, { flex: 1 }]} value={draft.time} onChangeText={(v) => set({ time: v })} placeholder="h:mm AM/PM" placeholderTextColor={colors.textMuted} accessibilityLabel="Time" />
                  <Press
                    style={[s.smallBtn, { paddingHorizontal: space.md, borderRadius: radius.md, backgroundColor: colors.accentSurface }]}
                    onPress={() => { const n = toDraft(null); set({ date: n.date, time: n.time }); }}
                    accessibilityRole="button"
                    accessibilityLabel="Set date and time to now"
                  >
                    <Text style={[type.footnote, { color: colors.accentText, fontWeight: '700' }]}>Now</Text>
                  </Press>
                </View>
              )}
            </View>
          </Card>

          <View style={{ gap: space.sm }}>
            <Text style={[type.headline, { color: colors.text }]}>
              Foods <Text style={[type.footnote, { color: colors.textSecondary }]}>(nutrients per 100 g; leave blank if unknown)</Text>
            </Text>
            {draft.items.map((it, i) => {
              const scanFood = activeScan?.foods?.find((f) => f.region_id === it.regionId);
              const assessment = scanFood ? assessScanFood(scanFood) : null;
              const matched = scanFood ? candidateConfidenceForItem(scanFood, it.name) : null;
              const needsChoice = Boolean(assessment?.needsChoice && !it.resolved);

              return (
                <Card key={i}>
                  <View style={{ gap: space.sm }}>
                    {scanFood && (
                      <View style={s.foodMetaRow}>
                        <Text style={[type.caption, { color: colors.textSecondary, fontWeight: '700' }]}>
                          Food {i + 1}
                        </Text>
                        {needsChoice ? (
                          <Tag
                            tone="warn"
                            label={assessment.status === 'conflict' ? 'Pick the right food' : 'Low confidence'}
                          />
                        ) : matched ? (
                          <Tag
                            tone={matched.confidencePct >= 80 ? 'ok' : 'neutral'}
                            label={`${matched.confidencePct}% match`}
                          />
                        ) : (
                          <Tag tone="neutral" label="Custom name" />
                        )}
                      </View>
                    )}

                    <View style={[s.row, { gap: space.sm }]}>
                      <TextInput
                        style={[inputStyle, { flex: 2 }]}
                        value={it.name}
                        onChangeText={(v) => setItem(i, { name: v, resolved: true })}
                        placeholder="Food name"
                        placeholderTextColor={colors.textMuted}
                        accessibilityLabel={`Food ${i + 1} name`}
                      />
                      <TextInput
                        style={[inputStyle, { flex: 1 }]}
                        value={it.grams}
                        onChangeText={(v) => setItem(i, { grams: v })}
                        placeholder="grams"
                        placeholderTextColor={colors.textMuted}
                        keyboardType="decimal-pad"
                        accessibilityLabel={`Food ${i + 1} grams`}
                      />
                    </View>

                    {needsChoice && (
                      <Text style={[type.caption, { color: colors.tone.warn.fg, fontWeight: '600' }]}>
                        {assessment.status === 'conflict' && assessment.yolo && assessment.mobilenet
                          ? `Two foods look close: ${cap(assessment.yolo.label)} (${Math.round(assessment.yolo.confidence * 100)}%) or ${cap(assessment.mobilenet.label)} (${Math.round(assessment.mobilenet.confidence * 100)}%). Tap one:`
                          : 'Not sure about this food — tap a suggestion or type the name above.'}
                      </Text>
                    )}

                    {assessment && assessment.choices.length > 0 && (
                      <View style={[s.chipsWrap, { gap: space.sm }]}>
                        {assessment.choices.map((c) => {
                          const isSelected = Boolean(
                            matched?.candidate
                            && c.label === matched.candidate.label
                            && c.taxonomy === matched.candidate.taxonomy
                            && !needsChoice
                          );
                          return (
                            <Chip
                              key={c.key}
                              selected={isSelected}
                              label={`${cap(c.label)} · ${c.confidencePct}%`}
                              onPress={() => setItem(i, applyCandidate(it, c.candidate))}
                            />
                          );
                        })}
                      </View>
                    )}

                    <View style={[s.row, { gap: space.sm }]}>
                      {NUTRIENT_FIELDS.map(([k, ph]) => (
                        <TextInput key={k} style={[inputStyle, { flex: 1 }]} value={it[k]} onChangeText={(v) => setItem(i, { [k]: v })} placeholder={ph} placeholderTextColor={colors.textMuted} keyboardType="decimal-pad" accessibilityLabel={`Food ${i + 1} ${k} per 100 grams`} />
                      ))}
                    </View>
                    {draft.items.length > 1 && (
                      <Press onPress={() => set({ items: draft.items.filter((_, j) => j !== i) })} accessibilityRole="button" hitSlop={{ top: 10, bottom: 10, left: 8, right: 8 }} style={[s.removeRow, { gap: space.xs }]}>
                        <Icon name="trash" color={colors.status.error} size={16} />
                        <Text style={[type.footnote, { color: colors.status.error, fontWeight: '600' }]}>Remove food</Text>
                      </Press>
                    )}
                  </View>
                </Card>
              );
            })}
            <Button variant="secondary" icon="plus" label="Add another food" onPress={() => set({ items: [...draft.items, emptyItem()] })} />
          </View>

          <Card>
            <Text style={[type.footnote, { color: colors.accentText, fontWeight: '700', fontVariant: ['tabular-nums'] }]}>
              Meal total: {parsed.totals ? `${fmt(parsed.totals.calories)} kcal · P ${fmt(parsed.totals.protein)} g · C ${fmt(parsed.totals.carbs)} g · F ${fmt(parsed.totals.fat)} g` : 'fix the food fields to see totals'}
            </Text>
          </Card>

          {showErrors && parsed.errors.map((e) => (
            <Text key={e} style={[type.footnote, { color: colors.status.error }]} accessibilityRole="alert">• {e}</Text>
          ))}
          {saveError && <Text style={[type.footnote, { color: colors.status.error }]} accessibilityRole="alert">{saveError}</Text>}

          <Button label={saving ? 'Saving…' : 'Save on this device'} onPress={save} disabled={saving} />
          {activeScan && (
            <Button variant="danger" label="Reject this scan" onPress={() => { onScanDone?.('rejected'); onClose(); }} style={{ marginBottom: space.lg }} />
          )}
        </ScrollView>
      </KeyboardAvoidingView>
    </Screen>
  );
}

const s = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center' },
  foodMetaRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  chipsWrap: { flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap' },
  input: { minHeight: MIN_TOUCH, borderWidth: 1, fontVariant: ['tabular-nums'] },
  smallBtn: { minHeight: MIN_TOUCH, justifyContent: 'center' },
  removeRow: { flexDirection: 'row', alignItems: 'center', minHeight: MIN_TOUCH, alignSelf: 'flex-start' },
  changeBtn: { minHeight: MIN_TOUCH, justifyContent: 'center' },
  plateOpt: { minHeight: MIN_TOUCH, justifyContent: 'center', borderWidth: 1 },
});
