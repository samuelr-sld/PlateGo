import React, { useMemo } from 'react';
import { ScrollView, StyleSheet, Text, View } from 'react-native';
import { addDays } from '../domain/meal';
import { formatDayHeading, mealSections } from '../domain/screenViews';
import {
  Button,
  Card,
  FadeInUp,
  GlassIconButton,
  Icon,
  Press,
  Screen,
  useRefreshControl,
  SpringPress,
  fmt,
} from './components';
import { MealRow } from './HomeParts';
import { MIN_TOUCH, useTheme } from './theme';

const round1 = (n) => Math.round(n * 10) / 10;

export default function MealsScreen({
  meals = [],
  today,
  selectedDay,
  sampleActive = false,
  sampleBusy = false,
  onSelectDay,
  onAddMeal,
  onOpenMeal,
  onLoadSample,
  onClearSample,
  onRefresh,
}) {
  const { colors, radius, space, type } = useTheme();
  const refreshControl = useRefreshControl(onRefresh);
  const activeDay = selectedDay && selectedDay <= today ? selectedDay : today;
  const canStepForward = activeDay < today;

  const { dayMeals, undatedMeals, sections, dayKcalLabel } = useMemo(() => {
    const dayMs = meals.filter((m) => m.dayKey === activeDay);
    const undated = activeDay === today ? meals.filter((m) => !m.dayKey) : [];
    const secs = mealSections(dayMs);
    const known = dayMs.filter((m) => m.totalCalories != null);
    const hasUnknown = dayMs.some((m) => m.totalCalories == null);
    const caloriesSum = round1(known.reduce((sum, m) => sum + m.totalCalories, 0));
    const kcalLabel = hasUnknown
      ? (known.length ? `≥ ${fmt(caloriesSum)} kcal` : '— kcal')
      : `${fmt(caloriesSum)} kcal`;
    return {
      dayMeals: dayMs,
      undatedMeals: undated,
      sections: secs,
      dayKcalLabel: kcalLabel,
    };
  }, [meals, activeDay, today]);

  const dayTitle = formatDayHeading(activeDay, today);

  return (
    <Screen scroll={false} edges={['top', 'left', 'right']} padded tabSafe ambientGlow>
      <FadeInUp index={0}>
        <View style={[s.header, { marginBottom: space.md }]}>
          <Text style={[type.title, { color: colors.text, flex: 1 }]} accessibilityRole="header">
            Meals
          </Text>
          <Button compact label="Add" icon="plus" onPress={onAddMeal} />
        </View>
      </FadeInUp>

      <FadeInUp index={1} style={{ marginBottom: space.sm }}>
        <View style={[s.stepperRow, { marginTop: space.sm }]}>
          <GlassIconButton
            icon="chevronLeft"
            onPress={() => onSelectDay?.(addDays(activeDay, -1))}
            accessibilityLabel="Previous day"
          />
          <Press
            onPress={() => onSelectDay?.(today)}
            disabled={activeDay === today}
            accessibilityRole="button"
            accessibilityLabel={activeDay === today ? dayTitle : `${dayTitle}. Tap to return to today`}
            style={s.dateCenter}
          >
            <Text style={[type.footnote, { color: colors.text, fontWeight: '600' }]} numberOfLines={1}>
              {dayTitle}
            </Text>
            <Text style={[type.caption, { color: colors.textSecondary, fontVariant: ['tabular-nums'] }]}>
              {dayMeals.length} meal{dayMeals.length === 1 ? '' : 's'} · {dayKcalLabel}
            </Text>
          </Press>
          <GlassIconButton
            icon="chevronRight"
            onPress={() => canStepForward && onSelectDay?.(addDays(activeDay, 1))}
            disabled={!canStepForward}
            accessibilityLabel="Next day"
          />
        </View>
      </FadeInUp>

        <ScrollView style={{ flex: 1 }} contentContainerStyle={{ paddingBottom: space.lg }} keyboardShouldPersistTaps="handled" showsVerticalScrollIndicator={false} refreshControl={refreshControl}>
          {sections.map((sec, idx) => (
            <FadeInUp key={sec.category} index={2 + idx} style={{ marginTop: space.md }}>
              <View style={[s.secHeader, { marginBottom: space.xs }]}>
                <View style={s.secTitleRow}>
                  <View style={[s.secDot, { backgroundColor: sec.empty ? colors.textMuted : colors.primary }]} />
                  <Text style={[type.headline, { color: colors.text }]}>{sec.label}</Text>
                </View>
                {sec.meals.length >= 2 && (
                  <Text style={[type.footnote, { color: colors.textSecondary, fontVariant: ['tabular-nums'] }]}>
                    {sec.kcal == null ? '— kcal' : `${fmt(sec.kcal)} kcal`}
                  </Text>
                )}
              </View>

              {sec.empty ? (
                <SpringPress
                  onPress={onAddMeal}
                  accessibilityRole="button"
                  accessibilityLabel={`Nothing logged yet for ${sec.label}. Tap to log a meal`}
                >
                  <Card variant="dashed">
                    <View style={[s.emptyDashed, { gap: space.md }]}>
                      <View style={[s.plusBadge, { backgroundColor: colors.surfaceTranslucent, borderColor: colors.border, borderRadius: radius.pill }]}>
                        <Icon name="plus" color={colors.textSecondary} size={16} />
                      </View>
                      <View style={{ flex: 1 }}>
                        <Text style={[type.footnote, { color: colors.text, fontWeight: '600' }]}>Nothing logged yet</Text>
                        <Text style={[type.caption, { color: colors.textSecondary, marginTop: 1 }]}>
                          Tap + Add to log {sec.label.toLowerCase()}.
                        </Text>
                      </View>
                    </View>
                  </Card>
                </SpringPress>
              ) : (
                sec.meals.map((m) => (
                  <MealRow key={m.id} meal={m} onPress={() => onOpenMeal?.(m.id)} />
                ))
              )}
            </FadeInUp>
          ))}

          {undatedMeals.length > 0 && (
            <FadeInUp index={6} style={{ marginTop: space.md }}>
              <View style={[s.secHeader, { marginBottom: space.xs }]}>
                <View style={s.secTitleRow}>
                  <View style={[s.secDot, { backgroundColor: colors.textSecondary }]} />
                  <Text style={[type.headline, { color: colors.text }]}>Undated</Text>
                </View>
                <Text style={[type.footnote, { color: colors.textSecondary, fontVariant: ['tabular-nums'] }]}>
                  {undatedMeals.length} meal{undatedMeals.length === 1 ? '' : 's'}
                </Text>
              </View>
              {undatedMeals.map((m) => (
                <MealRow key={m.id} meal={m} onPress={() => onOpenMeal?.(m.id)} />
              ))}
            </FadeInUp>
          )}

          {meals.length === 0 && onLoadSample && (
            <Button
              variant="ghost"
              label={sampleBusy ? 'Loading sample…' : 'Load sample meals'}
              onPress={onLoadSample}
              disabled={sampleBusy}
              style={{ marginTop: space.lg }}
            />
          )}

          {sampleActive && onClearSample && (
            <Button
              variant="secondary"
              label={sampleBusy ? 'Removing sample…' : 'Remove sample meals'}
              onPress={onClearSample}
              disabled={sampleBusy}
              style={{ marginTop: space.lg }}
            />
          )}
        </ScrollView>
    </Screen>
  );
}

const s = StyleSheet.create({
  header: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  stepperRow: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  arrowBtn: {
    width: MIN_TOUCH,
    height: MIN_TOUCH,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  dateCenter: { flex: 1, minHeight: MIN_TOUCH, alignItems: 'center', justifyContent: 'center' },
  secHeader: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'baseline' },
  secTitleRow: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  secDot: { width: 8, height: 8, borderRadius: 4 },
  emptyDashed: { flexDirection: 'row', alignItems: 'center' },
  plusBadge: { width: 34, height: 34, borderWidth: 1, alignItems: 'center', justifyContent: 'center' },
});
