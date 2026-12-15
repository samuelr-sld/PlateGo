import React, { useState } from 'react';
import { StyleSheet, Text, View, ScrollView, SafeAreaView, Alert, Platform } from 'react-native';
import { mealTotals, nutrientsForServing } from '../domain/meal';
import { RevisionConflictError } from '../data/mealRepository';
import { formatPlateDiameter } from '../domain/plates';
import { MICRO_FIELDS, mealMicroSummary } from '../domain/micronutrients';
import { PlateAreaPie } from './Charts';
import { Backdrop, Button, Glass, Icon, SheetHeader, Tag } from './glass';
import { color, radius, space, tone, type } from './theme';

const fmt = (v) => (v == null ? '—' : v);
const cap = (c) => c[0].toUpperCase() + c.slice(1);
const when = (ms) => (ms == null ? 'Undated' : new Date(ms).toLocaleString());

const confirm = (title, message, onYes) => {
  // react-native-web's Alert ignores buttons, so the browser dialog is the only confirmation there.
  if (Platform.OS === 'web') {
    if (globalThis.confirm?.(`${title}\n\n${message}`)) onYes();
    return;
  }
  Alert.alert(title, message, [{ text: 'Cancel', style: 'cancel' }, { text: 'Delete', style: 'destructive', onPress: onYes }]);
};

export const syncLabel = (meal, { pending, conflict }) => {
  if (meal.source.kind === 'sample') return 'Sample demo data · on this device only, never synced';
  if (conflict) return 'Sync conflict · choose which version to keep below';
  if (meal.ownerStatus === 'pending') return 'Saved on this device';
  if (pending) return 'Saved on this device · waiting to back up';
  return 'Backed up';
};

const Version = ({ title, m }) => {
  let t = {};
  try { t = mealTotals(m.items); } catch { /* cloud copy is untrusted; show unknown rather than crash */ }
  return (
    <View style={s.version}>
      <Text style={[type.caption, { color: color.ink, fontWeight: '700', marginBottom: space.xs }]}>{title}</Text>
      {m.deletedAt != null && <Text style={[type.caption, { color: color.danger, fontWeight: '700' }]}>Deleted</Text>}
      <Text style={[type.caption, { color: color.inkMuted }]}>{cap(String(m.category || 'unknown'))} · {when(m.loggedAt)}</Text>
      {(Array.isArray(m.items) ? m.items : []).map((it, i) => <Text key={i} style={[type.caption, { color: color.ink }]}>• {String(it?.name)} {String(it?.grams)} g</Text>)}
      <Text style={[type.caption, { color: color.ink, fontVariant: ['tabular-nums'], marginTop: space.xs }]}>
        {fmt(t.calories)} kcal · P {fmt(t.protein)} · C {fmt(t.carbs)} · F {fmt(t.fat)}
      </Text>
    </View>
  );
};

// Details of one canonical (SQLite) meal: items, totals, sync state, edit, delete and conflict choice.
export default function MealDetails({ repo, meal, conflict, pending, onEdit, onOpenMicronutrients, onClose }) {
  const [error, setError] = useState(null);
  const [busy, setBusy] = useState(false);
  const sample = meal.source.kind === 'sample';
  const micro = mealMicroSummary(meal.items);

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
    <Backdrop>
      <SafeAreaView style={{ flex: 1 }}>
        <ScrollView contentContainerStyle={{ padding: space.lg, gap: space.md }}>
          <SheetHeader title={cap(meal.category)} onClose={onClose} />
          {sample && <Tag label="Sample" tone="warn" />}

          <View style={{ gap: space.xs }}>
            <Text style={[type.footnote, { color: color.inkMuted }]}>{meal.loggedAt == null ? 'Undated meal' : `Eaten at ${when(meal.loggedAt)}`}</Text>
            <Text style={[type.footnote, { color: color.inkMuted }]}>
              {meal.source.kind === 'camera' ? 'From a camera scan (original scan kept unchanged)' : sample ? 'Sample demo data' : 'Entered manually'}
            </Text>
            {meal.originalScan?.plate?.plate && (
              <Text style={[type.footnote, { color: color.inkMuted, fontVariant: ['tabular-nums'] }]}>
                Plate: {meal.originalScan.plate.plate.name} ({meal.originalScan.plate.plate.weight_g} g
                {formatPlateDiameter(meal.originalScan.plate.plate.diameter_mm) ? ` · ${formatPlateDiameter(meal.originalScan.plate.plate.diameter_mm)}` : ''})
              </Text>
            )}
            <View style={s.syncRow}>
              {conflict && <Icon name="alert" color={color.warn} size={16} />}
              <Text style={[type.footnote, { color: conflict ? color.warn : color.ok, fontWeight: '600', flex: 1 }]}>{syncLabel(meal, { pending, conflict })}</Text>
            </View>
          </View>

          <Glass>
            <View style={{ gap: space.sm }}>
              <Text style={[type.headline, { color: color.ink }]}>Foods</Text>
              {meal.items.map((it) => {
                const n = nutrientsForServing(it.per100g, it.grams);
                return (
                  <View key={it.id} style={s.itemRow}>
                    <Text style={[type.body, { color: color.ink, fontWeight: '600', fontVariant: ['tabular-nums'] }]}>{it.name} · {it.grams} g</Text>
                    <Text style={[type.caption, { color: color.inkMuted, fontVariant: ['tabular-nums'], marginTop: 2 }]}>
                      {fmt(n.calories)} kcal · P {fmt(n.protein)} · C {fmt(n.carbs)} · F {fmt(n.fat)}
                    </Text>
                  </View>
                );
              })}
              <View style={s.totals}>
                <Text style={[type.footnote, { color: color.emerald, fontWeight: '700', fontVariant: ['tabular-nums'] }]}>
                  Total {fmt(meal.totals.calories)} kcal · Protein {fmt(meal.totals.protein)} g · Carbs {fmt(meal.totals.carbs)} g · Fat {fmt(meal.totals.fat)} g
                </Text>
                {Object.values(meal.totals).some((v) => v == null) && (
                  <Text style={[type.caption, { color: color.inkMuted, marginTop: space.xs }]}>— = unknown (not counted as zero)</Text>
                )}
              </View>
            </View>
          </Glass>

          {meal.originalScan?.area && (
            <Glass>
              <PlateAreaPie area={meal.originalScan.area} />
            </Glass>
          )}

          {onOpenMicronutrients && (
            <Glass>
              <View style={{ gap: space.sm }}>
                <Text style={[type.headline, { color: color.ink }]}>Vitamins & minerals</Text>
                <Text style={[type.footnote, { color: color.inkMuted, fontVariant: ['tabular-nums'] }]}>
                  {micro.completeCount > 0
                    ? `${micro.completeCount} of ${MICRO_FIELDS.length} nutrients complete across ${micro.totalFoods} ${micro.totalFoods === 1 ? 'food' : 'foods'}.`
                    : 'No vitamin or mineral data recorded for this meal.'}
                </Text>
                <Button variant="secondary" label="View vitamins & minerals" onPress={onOpenMicronutrients} />
              </View>
            </Glass>
          )}

          {conflict && (
            <Glass>
              <View style={{ gap: space.sm }}>
                <Text style={[type.headline, { color: color.warn }]}>This meal was changed on another device</Text>
                <View style={{ flexDirection: 'row', gap: space.sm }}>
                  <Version title="This device" m={meal} />
                  {conflict.remote ? <Version title="Cloud" m={conflict.remote} /> : <View style={s.version}><Text style={[type.caption, { color: color.inkMuted }]}>Cloud copy missing</Text></View>}
                </View>
                <Button label="Keep this device's version" disabled={busy} onPress={() => run(() => repo.resolveConflict(conflict.id, 'local'))} />
                {conflict.remote && (
                  <Button variant="secondary" label="Keep cloud version" disabled={busy} onPress={() => run(() => repo.resolveConflict(conflict.id, 'cloud'))} />
                )}
                <Text style={[type.caption, { color: color.inkMuted }]}>
                  Keeping this device's version is re-checked against the cloud; if it changed again you will be asked again.
                </Text>
              </View>
            </Glass>
          )}

          {error && <Text style={[type.footnote, { color: color.danger }]} accessibilityRole="alert">{error}</Text>}

          <View style={{ flexDirection: 'row', gap: space.sm }}>
            <Button label="Edit" icon="edit" disabled={busy} onPress={onEdit} style={{ flex: 1 }} />
            <Button variant="danger" label="Delete" icon="trash" disabled={busy} onPress={remove} style={{ flex: 1 }} />
          </View>

          <Button variant="secondary" label="Done" onPress={onClose} style={{ marginBottom: space.lg }} />
        </ScrollView>
      </SafeAreaView>
    </Backdrop>
  );
}

const s = StyleSheet.create({
  syncRow: { flexDirection: 'row', alignItems: 'center', gap: space.xs, marginTop: space.xs },
  itemRow: { paddingVertical: space.xs },
  totals: { backgroundColor: tone.ok.bg, borderRadius: radius.md, padding: space.md, marginTop: space.xs },
  version: { flex: 1, backgroundColor: 'rgba(255,255,255,0.75)', borderRadius: radius.md, padding: space.sm, borderWidth: 1, borderColor: color.track },
});
