import React, { useState } from 'react';
import { Alert, Platform, ScrollView, StyleSheet, Text, View } from 'react-native';
import { RevisionConflictError } from '../data/mealRepository';
import { mealTotals, nutrientsForServing } from '../domain/meal';
import { MICRO_FIELDS, mealMicroSummary } from '../domain/micronutrients';
import { formatPlateDiameter } from '../domain/plates';
import { plateInfo } from '../domain/screenViews';
import { PlateAreaPie } from './Charts';
import { Button, FadeInUp, fmt, Icon, ProgressBar, Screen, SheetHeader, Tag } from './components';
import { useTheme } from './theme';

const cap = (c) => c[0].toUpperCase() + c.slice(1);
const when = (ms) => {
  if (ms == null) return 'Undated';
  const d = new Date(ms);
  return `${d.toLocaleDateString('en-US', { month: 'long', day: 'numeric', year: 'numeric' })} ${d.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit', hour12: true })}`;
};

const confirm = (title, message, onYes) => {
  if (Platform.OS === 'web') {
    if (globalThis.confirm?.(`${title}\n\n${message}`)) onYes();
    return;
  }
  Alert.alert(title, message, [{ text: 'Cancel', style: 'cancel' }, { text: 'Delete', style: 'destructive', onPress: onYes }]);
};

export const syncLabel = (_meal, { conflict } = {}) => {
  if (conflict) return 'Sync conflict · choose which version to keep below';
  return null;
};

const Version = ({ title, m }) => {
  const { colors, radius, space, type } = useTheme();
  let t = {};
  try { t = mealTotals(m.items); } catch { /* cloud copy is untrusted */ }
  return (
    <View style={[s.version, { backgroundColor: 'transparent', borderColor: colors.liquid.border, borderRadius: radius.md, padding: space.sm }]}>
      <Text style={[type.caption, { color: colors.text, fontWeight: '700', marginBottom: space.xs }]}>{title}</Text>
      {m.deletedAt != null && <Text style={[type.caption, { color: colors.status.error, fontWeight: '700' }]}>Deleted</Text>}
      <Text style={[type.caption, { color: colors.textSecondary }]}>{cap(String(m.category || 'unknown'))} · {when(m.loggedAt)}</Text>
      {(Array.isArray(m.items) ? m.items : []).map((it, i) => (
        <Text key={i} style={[type.caption, { color: colors.text }]}>• {String(it?.name)} {String(it?.grams)} g</Text>
      ))}
      <Text style={[type.caption, { color: colors.text, fontVariant: ['tabular-nums'], marginTop: space.xs }]}>
        {fmt(t.calories)} kcal · P {fmt(t.protein)} · C {fmt(t.carbs)} · F {fmt(t.fat)}
      </Text>
    </View>
  );
};

// Details of one canonical (SQLite) meal: items, totals, sync state, edit, delete and conflict choice.
export default function MealDetails({ repo, meal, conflict, pending, onEdit, onOpenMicronutrients, onClose }) {
  const { colors, nutrition, radius, space, type } = useTheme();
  const [error, setError] = useState(null);
  const [busy, setBusy] = useState(false);
  const sample = meal.source.kind === 'sample';
  const micro = mealMicroSummary(meal.items);
  const macroSum = (meal.totals.protein ?? 0) + (meal.totals.carbs ?? 0) + (meal.totals.fat ?? 0);
  const macroBars = [
    ['Protein', meal.totals.protein, nutrition.protein],
    ['Carbs', meal.totals.carbs, nutrition.carbs],
    ['Fat', meal.totals.fat, nutrition.fat],
  ];
  const plate = plateInfo(meal);
  const syncText = syncLabel(meal, { pending, conflict });
  const boxStyle = [s.outlineBox, { borderColor: colors.liquid.border, borderRadius: radius.lg, padding: space.lg }];

  const run = async (fn) => {
    setBusy(true);
    setError(null);
    try {
      await fn();
    } catch (e) {
      setError(e instanceof RevisionConflictError
        ? 'This meal changed meanwhile (another edit or a cloud sync). Review it and try again.'
        : `Failed: ${e.message}`);
    }
    setBusy(false);
  };

  const remove = () => confirm(
    'Delete this meal?',
    sample ? 'This sample is removed from this device.' : 'It is removed from your diary here and, after syncing, on your other devices.',
    () => run(async () => {
      await repo.deleteMeal(meal.id, meal.revision.rev);
      onClose();
    })
  );

  return (
    <Screen padded={false} edges={['top', 'bottom', 'left', 'right']}>
      <ScrollView contentContainerStyle={{ padding: space.lg, paddingBottom: space.xl, gap: space.md }}>
        <SheetHeader title={cap(meal.category)} onClose={onClose} />
        {sample && <Tag label="Sample" tone="warn" />}

        <View style={{ gap: space.xs }}>
          <Text style={[type.footnote, { color: colors.textSecondary }]}>
            {meal.loggedAt == null ? 'Undated meal' : when(meal.loggedAt)}
          </Text>
          <Text style={[type.footnote, { color: colors.textSecondary }]}>
            {meal.source.kind === 'camera' ? 'From a camera scan (original scan kept unchanged)' : sample ? 'Sample demo data' : 'Entered manually'}
          </Text>
          {plate.text && (
            <Text style={[type.footnote, { color: colors.textSecondary, fontVariant: ['tabular-nums'] }]}>
              {plate.tareApplied && plate.plateName
                ? `${plate.text} (${plate.plateName}${plate.tareG != null ? `, ${plate.tareG} g` : ''}${formatPlateDiameter(meal.originalScan?.plate?.plate?.diameter_mm) ? ` · ${formatPlateDiameter(meal.originalScan.plate.plate.diameter_mm)}` : ''})`
                : plate.text}
            </Text>
          )}
          {syncText && (
            <View style={[s.syncRow, { gap: space.xs, marginTop: space.xs }]}>
              <Icon name="alert" color={colors.status.warning} size={16} />
              <Text style={[type.footnote, { color: colors.status.warning, fontWeight: '600', flex: 1 }]}>
                {syncText}
              </Text>
            </View>
          )}
        </View>

        <FadeInUp index={0}>
          <View style={boxStyle}>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.lg }}>
              <View style={{ alignItems: 'center', minWidth: 88, gap: 4 }}>
                <Icon name="flame" color={colors.primary} size={22} />
                <Text style={[type.display, { color: colors.text }]} numberOfLines={1} adjustsFontSizeToFit>
                  {fmt(meal.totals.calories)}
                </Text>
                <Text style={[type.caption, { color: colors.textSecondary }]}>Total kcal</Text>
              </View>
              <View style={{ flex: 1, gap: space.sm }}>
                {macroBars.map(([label, val, tint]) => (
                  <ProgressBar
                    key={label}
                    label={label}
                    value={val == null ? '—' : `${val} g`}
                    fraction={val != null && macroSum > 0 ? val / macroSum : 0}
                    tint={tint}
                  />
                ))}
              </View>
            </View>
            {Object.values(meal.totals).some((v) => v == null) && (
              <Text style={[type.caption, { color: colors.textSecondary, marginTop: space.sm }]}>
                — = unknown (not counted as zero)
              </Text>
            )}
          </View>
        </FadeInUp>

        <FadeInUp index={1}>
          <View style={boxStyle}>
            <View style={{ gap: space.sm }}>
              <Text style={[type.headline, { color: colors.text }]}>Foods</Text>
              {meal.items.map((it) => {
                const n = nutrientsForServing(it.per100g, it.grams);
                return (
                  <View key={it.id} style={[s.itemRow, { paddingVertical: space.xs }]}>
                    <Text style={[type.body, { color: colors.text, fontWeight: '600', fontVariant: ['tabular-nums'] }]}>
                      {it.name} · {fmt(it.grams)} g
                    </Text>
                    <Text style={[type.caption, { color: colors.textSecondary, fontVariant: ['tabular-nums'], marginTop: 2 }]}>
                      {fmt(n.calories)} kcal · P {fmt(n.protein)} g · C {fmt(n.carbs)} g · F {fmt(n.fat)} g
                    </Text>
                  </View>
                );
              })}
            </View>
          </View>
        </FadeInUp>

        {meal.originalScan?.area && (
          <FadeInUp index={2}>
            <View style={boxStyle}>
              <PlateAreaPie area={meal.originalScan.area} />
            </View>
          </FadeInUp>
        )}

        {onOpenMicronutrients && (
          <FadeInUp index={3}>
            <View style={boxStyle}>
              <View style={{ gap: space.sm }}>
                <Text style={[type.headline, { color: colors.text }]}>Vitamins & minerals</Text>
                <Text style={[type.footnote, { color: colors.textSecondary, fontVariant: ['tabular-nums'] }]}>
                  {micro.completeCount > 0
                    ? `${micro.completeCount} of ${MICRO_FIELDS.length} nutrients recorded across ${micro.totalFoods} ${micro.totalFoods === 1 ? 'food' : 'foods'}.`
                    : 'No vitamin or mineral data recorded for this meal.'}
                </Text>
                <Button variant="secondary" label="View vitamins & minerals" onPress={onOpenMicronutrients} />
              </View>
            </View>
          </FadeInUp>
        )}

        {conflict && (
          <View style={boxStyle}>
            <View style={{ gap: space.sm }}>
              <Text style={[type.headline, { color: colors.status.warning }]}>This meal was changed on another device</Text>
              <View style={{ flexDirection: 'row', gap: space.sm }}>
                <Version title="This device" m={meal} />
                {conflict.remote ? (
                  <Version title="Cloud" m={conflict.remote} />
                ) : (
                  <View style={[s.version, { backgroundColor: 'transparent', borderColor: colors.liquid.border, borderRadius: radius.md, padding: space.sm }]}>
                    <Text style={[type.caption, { color: colors.textSecondary }]}>Cloud copy missing</Text>
                  </View>
                )}
              </View>
              <Button label="Keep this device's version" disabled={busy} onPress={() => run(() => repo.resolveConflict(conflict.id, 'local'))} />
              {conflict.remote && (
                <Button variant="secondary" label="Keep cloud version" disabled={busy} onPress={() => run(() => repo.resolveConflict(conflict.id, 'cloud'))} />
              )}
              <Text style={[type.caption, { color: colors.textSecondary }]}>
                Keeping this device's version is re-checked against the cloud; if it changed again you will be asked again.
              </Text>
            </View>
          </View>
        )}

        {error && <Text style={[type.footnote, { color: colors.status.error }]} accessibilityRole="alert">{error}</Text>}

        <View style={{ flexDirection: 'row', gap: space.sm }}>
          <Button label="Edit" icon="edit" disabled={busy} onPress={onEdit} style={{ flex: 1 }} />
          <Button variant="danger" label="Delete" icon="trash" disabled={busy} onPress={remove} style={{ flex: 1 }} />
        </View>
      </ScrollView>
    </Screen>
  );
}

const s = StyleSheet.create({
  outlineBox: {
    backgroundColor: 'transparent',
    borderWidth: StyleSheet.hairlineWidth,
    borderCurve: 'continuous',
  },
  syncRow: { flexDirection: 'row', alignItems: 'center' },
  itemRow: {},
  version: { flex: 1, borderWidth: StyleSheet.hairlineWidth },
});
