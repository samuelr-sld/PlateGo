import React from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { addDays } from '../domain/meal';
import { mealSections } from '../domain/screenViews';
import {
  Button,
  Card,
  FadeInUp,
  GlassIconButton,
  Icon,
  Screen,
  SegmentedControl,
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
}) {
  const { colors, radius, space, type } = useTheme();
  const activeDay = selectedDay && selectedDay <= today ? selectedDay : today;
  const yesterday = addDays(today, -1);
  const canStepForward = activeDay < today;

  const dayMeals = meals.filter((m) => m.dayKey === activeDay);
  const undatedMeals = activeDay === today ? meals.filter((m) => !m.dayKey) : [];
  const sections = mealSections(dayMeals);
  const dayKnown = dayMeals.filter((m) => m.totalCalories != null);
  const dayHasUnknown = dayMeals.some((m) => m.totalCalories == null);
  const dayCaloriesSum = round1(dayKnown.reduce((sum, m) => sum + m.totalCalories, 0));
  const dayKcalLabel = dayHasUnknown
    ? (dayKnown.length ? `≥ ${fmt(dayCaloriesSum)} kcal` : '— kcal')
    : `${fmt(dayCaloriesSum)} kcal`;

  const dayTitle = activeDay === today
    ? `Today · ${activeDay}`
    : activeDay === yesterday
      ? `Yesterday · ${activeDay}`
      : activeDay;

  return (
    <Screen scroll edges={['top', 'left', 'right']} padded tabSafe ambientGlow>
      <FadeInUp index={0}>
        <View style={[s.header, { marginBottom: space.md }]}>
          <Text style={[type.title, { color: colors.text, flex: 1 }]} accessibilityRole="header">
            {activeDay === today ? 'Today’s meals' : 'Meals'}
          </Text>
          <Button compact label="Add" icon="plus" onPress={onAddMeal} />
        </View>
      </FadeInUp>

      <FadeInUp index={1} style={{ marginBottom: space.md }}>
        <SegmentedControl
          options={[
            { key: yesterday, label: 'Yesterday' },
            { key: today, label: 'Today' },
          ]}
          value={activeDay}
          onChange={onSelectDay}
        />

        <View style={[s.stepperRow, { marginTop: space.sm }]}>
          <GlassIconButton
            icon="chevronLeft"
            onPress={() => onSelectDay?.(addDays(activeDay, -1))}
            accessibilityLabel="Previous day"
          />
          <View style={s.dateCenter}>
            <Text style={[type.footnote, { color: colors.text, fontWeight: '600' }]} numberOfLines={1}>
              {dayTitle}
            </Text>
            <Text style={[type.caption, { color: colors.textSecondary }]}>
              {dayMeals.length} meal{dayMeals.length === 1 ? '' : 's'} · {dayKcalLabel}
            </Text>
          </View>
          <GlassIconButton
            icon="chevronRight"
            onPress={() => canStepForward && onSelectDay?.(addDays(activeDay, 1))}
            disabled={!canStepForward}
            accessibilityLabel="Next day"
          />
        </View>
      </FadeInUp>

      {sections.map((sec, idx) => (
        <FadeInUp key={sec.category} index={2 + idx} style={{ marginTop: space.md }}>
          <View style={[s.secHeader, { marginBottom: space.xs }]}>
            <View style={s.secTitleRow}>
              <View style={[s.secDot, { backgroundColor: sec.empty ? colors.textMuted : colors.primary }]} />
              <Text style={[type.headline, { color: colors.text }]}>{sec.label}</Text>
            </View>
            <Text style={[type.footnote, { color: colors.textSecondary, fontVariant: ['tabular-nums'] }]}>
              {sec.empty ? '0 kcal' : sec.kcal == null ? '— kcal' : `${fmt(sec.kcal)} kcal`}
            </Text>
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
            <Text style={[type.footnote, { color: colors.textSecondary }]}>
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
          label={sampleBusy ? 'Loading sample…' : 'Load 3-day sample'}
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
  dateCenter: { flex: 1, alignItems: 'center' },
  secHeader: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'baseline' },
  secTitleRow: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  secDot: { width: 8, height: 8, borderRadius: 4 },
  emptyDashed: { flexDirection: 'row', alignItems: 'center' },
  plusBadge: { width: 34, height: 34, borderWidth: 1, alignItems: 'center', justifyContent: 'center' },
});
