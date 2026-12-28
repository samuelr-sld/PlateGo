import React, { useMemo, useState } from 'react';
import { ScrollView, StyleSheet, Text, View } from 'react-native';
import { addDays } from '../domain/meal';
import { periodRange } from '../domain/analytics';
import { MICRO_GROUPS, formatMicroValue, mealMicroSummary, summarizeMicronutrients } from '../domain/micronutrients';
import { Button, Chip, Icon, Press, Screen, SheetHeader, cap } from './glass';
import { MIN_TOUCH, space, type, useTheme } from './theme';

const day = (k, opts) => new Date(`${k}T00:00:00Z`).toLocaleDateString('en-US', { timeZone: 'UTC', ...opts });
const periodLabel = (period, r, today) => (
  period === 'day' ? (r.from === today ? 'Today' : day(r.from, { weekday: 'short', month: 'short', day: 'numeric' }))
    : period === 'week' ? `${day(r.from, { month: 'short', day: 'numeric' })} – ${day(r.to, { month: 'short', day: 'numeric' })}`
      : day(r.from, { month: 'long', year: 'numeric' })
);

// Dedicated "Vitamins & minerals" screen, separate from macros. Supports period view ({ meals, today, onClose })
// and single-meal view ({ meal, onClose }). Sums foods with known data and lists only nutrients present (> 0).
export default function MicronutrientsScreen({ meals, today, meal, onClose }) {
  const { colors } = useTheme();
  const isMeal = !!meal;
  const [period, setPeriod] = useState('week');
  const [anchor, setAnchor] = useState(today);
  const range = isMeal ? null : periodRange(period, anchor);
  const atLatest = isMeal ? true : range.to >= today;

  const periodSummary = useMemo(
    () => (isMeal ? null : summarizeMicronutrients(meals, range)),
    [isMeal, meals, range?.from, range?.to]
  );
  const mealSummary = useMemo(
    () => (isMeal ? mealMicroSummary(meal.items) : null),
    [isMeal, meal]
  );

  const summary = isMeal ? mealSummary : periodSummary;
  const multiDay = !isMeal && period !== 'day';
  const visibleGroups = useMemo(
    () => MICRO_GROUPS
      .map((group) => ({
        ...group,
        fields: group.fields.filter((f) => {
          const entry = summary?.nutrients?.[f.key];
          return entry?.total != null && entry.total > 0;
        }),
      }))
      .filter((group) => group.fields.length > 0),
    [summary]
  );

  return (
    <Screen edges={['top', 'bottom']}>
        <ScrollView contentContainerStyle={{ padding: space.lg, gap: space.lg }} showsVerticalScrollIndicator={false}>
          <SheetHeader title="Vitamins & minerals" closeLabel={isMeal ? 'Back' : 'Close'} onClose={onClose} />

          {isMeal ? (
            <Text style={[type.footnote, { color: colors.textSubtle, fontVariant: ['tabular-nums'] }]}>
              {cap(meal.category)} · {meal.items.length} {meal.items.length === 1 ? 'food' : 'foods'}
            </Text>
          ) : (
            <>
              <View style={s.row}>
                {['day', 'week', 'month'].map((p) => (
                  <Chip key={p} selected={period === p} label={cap(p)} onPress={() => setPeriod(p)} />
                ))}
              </View>
              <View style={[s.row, s.nav]}>
                <Press onPress={() => setAnchor(addDays(range.from, -1))} accessibilityRole="button" accessibilityLabel={`Previous ${period}`} style={s.navBtn}>
                  <Icon name="chevronLeft" color={colors.accentText} size={22} />
                </Press>
                <Press onPress={() => setAnchor(today)} accessibilityRole="button" accessibilityLabel="Jump to today" style={s.navCenter}>
                  <Text style={[type.headline, { color: colors.text, textAlign: 'center' }]}>{periodLabel(period, range, today)}</Text>
                </Press>
                <Press onPress={() => setAnchor(addDays(range.to, 1))} disabled={atLatest} accessibilityRole="button" accessibilityState={{ disabled: atLatest }} accessibilityLabel={`Next ${period}`} style={[s.navBtn, atLatest && { opacity: 0.3 }]}>
                  <Icon name="chevronRight" color={colors.accentText} size={22} />
                </Press>
              </View>
              <Text style={[type.footnote, { color: colors.textSubtle, fontVariant: ['tabular-nums'] }]}>
                {periodSummary.mealCount === 0
                  ? 'No meals logged in this period.'
                  : `${periodSummary.mealCount} ${periodSummary.mealCount === 1 ? 'meal' : 'meals'} · ${periodSummary.foodCount} ${periodSummary.foodCount === 1 ? 'food' : 'foods'}${multiDay ? ` on ${periodSummary.loggedDays} ${periodSummary.loggedDays === 1 ? 'day' : 'days'}` : ''}`}
              </Text>
            </>
          )}

          {visibleGroups.length === 0 ? (
            <Text style={[type.footnote, { color: colors.textSecondary }]}>
              No vitamins or minerals recorded {isMeal ? 'for this meal' : 'in this period'}.
            </Text>
          ) : (
            <>
              {visibleGroups.map((group) => (
                <View key={group.key} style={{ gap: space.xs }}>
                  <Text style={[type.footnote, { color: colors.textSecondary, fontWeight: '700', marginBottom: space.xs }]}>
                    {group.title}
                  </Text>
                  {group.fields.map((f, idx) => {
                    const entry = summary.nutrients[f.key];
                    const valText = formatMicroValue(entry, f.unit);
                    const isLast = idx === group.fields.length - 1;
                    return (
                      <View
                        key={f.key}
                        style={[
                          s.itemRow,
                          !isLast && { borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: colors.divider },
                        ]}
                      >
                        <Text style={[type.footnote, { color: colors.textSubtle, flex: 1 }]}>{f.label}</Text>
                        <View style={s.valCol}>
                          <Text style={[type.footnote, { color: colors.text, fontWeight: '700', fontVariant: ['tabular-nums'], textAlign: 'right' }]}>
                            {valText}
                          </Text>
                          {multiDay && entry.perLoggedDay != null && (
                            <Text style={[type.caption, { color: colors.textSecondary, fontVariant: ['tabular-nums'], textAlign: 'right' }]}>
                              {entry.perLoggedDay} {f.unit}/day
                            </Text>
                          )}
                        </View>
                      </View>
                    );
                  })}
                </View>
              ))}

              <Text style={[type.caption, { color: colors.textSubtle }]}>
                Totals sum foods with known values; missing values are not counted as zero.
              </Text>
            </>
          )}

          <Button
            variant="secondary"
            label={isMeal ? 'Back to meal' : 'Close'}
            onPress={onClose}
            style={{ marginBottom: space.lg }}
          />
        </ScrollView>
    </Screen>
  );
}

const s = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center', gap: space.sm, flexWrap: 'wrap' },
  nav: { marginVertical: space.xs },
  navBtn: { minWidth: MIN_TOUCH, minHeight: MIN_TOUCH, alignItems: 'center', justifyContent: 'center' },
  navCenter: { flex: 1, minHeight: MIN_TOUCH, justifyContent: 'center' },
  itemRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: space.md, paddingVertical: space.sm },
  valCol: { alignItems: 'flex-end', flexShrink: 1 },
});
