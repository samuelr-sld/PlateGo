import React, { useMemo, useState } from 'react';
import { StyleSheet, Text, View, ScrollView, LayoutAnimation, Platform, UIManager } from 'react-native';
import { NUTRIENTS, addDays } from '../domain/meal';
import { summarize, comparePeriods, chartData, detectPatterns, periodRange, previousRange, rollingRange } from '../domain/analytics';
import { Bars, MACRO_COLOR } from './Charts';
import { Button, Card, Chip, fmt, Icon, Press, Screen, SheetHeader, useReduceMotion } from './glass';
import { MIN_TOUCH, space, type, useTheme } from './theme';

// Every number on this screen comes from domain/analytics.js over the SQLite diary; '—' = unknown.
const LABEL = { calories: 'Calories', protein: 'Protein', carbs: 'Carbs', fat: 'Fat' };
const UNIT = { calories: 'kcal', protein: 'g', carbs: 'g', fat: 'g' };
const RANGE_OPTIONS = [
  { key: 'day', label: 'Day' },
  { key: '7d', label: '7 days' },
  { key: '14d', label: '14 days' },
  { key: '28d', label: '28 days' },
];
const DAYS_OF = { '7d': 7, '14d': 14, '28d': 28 };
const cap = (c) => c[0].toUpperCase() + c.slice(1);
const plural = (n, one, many = `${one}s`) => (n === 1 ? one : many);
const day = (k, opts) => new Date(`${k}T00:00:00Z`).toLocaleDateString('en-US', { timeZone: 'UTC', ...opts });
const periodLabel = (period, r, today) => (
  period === 'day'
    ? (r.from === today ? 'Today' : day(r.from, { weekday: 'short', month: 'short', day: 'numeric' }))
    : `${day(r.from, { month: 'short', day: 'numeric' })} – ${day(r.to, { month: 'short', day: 'numeric' })}`
);
const prevLabelOf = (period) => (period === 'day' ? 'day' : `${DAYS_OF[period]} days`);
// "≥" marks a lower bound: some meals lacked this nutrient.
const val = (v, lower, unit) => (v == null ? '—' : `${lower ? '≥ ' : ''}${fmt(v)} ${unit}`);

if (Platform.OS === 'android') UIManager.setLayoutAnimationEnabledExperimental?.(true);

// collapsible: header is a 48 dp toggle and the body stays hidden until tapped (progressive disclosure).
const Section = ({ title, children, collapsible }) => {
  const { colors } = useTheme();
  const noMotion = useReduceMotion();
  const [open, setOpen] = useState(!collapsible);
  const heading = <Text style={[type.headline, { flex: 1, color: colors.text }]}>{title}</Text>;
  const toggle = () => {
    if (!noMotion) LayoutAnimation.configureNext(LayoutAnimation.Presets.easeInEaseOut);
    setOpen((o) => !o);
  };
  return (
    <Card>
      <View style={{ gap: space.sm }}>
        {collapsible ? (
          <Press onPress={toggle} accessibilityRole="button" accessibilityState={{ expanded: open }}
            style={{ flexDirection: 'row', alignItems: 'center', minHeight: MIN_TOUCH }}>
            {heading}
            <View style={{ transform: [{ rotate: open ? '180deg' : '0deg' }] }}>
              <Icon name="chevronDown" color={colors.textSubtle} size={20} />
            </View>
          </Press>
        ) : heading}
        {open && children}
      </View>
    </Card>
  );
};

export default function NutritionDashboard({ meals, prefs, today, onEditPreferences, onOpenMicronutrients, onClose }) {
  const { colors } = useTheme();
  const s = useMemo(() => makeStyles(colors), [colors]);
  const [period, setPeriod] = useState('7d');
  const [anchor, setAnchor] = useState(today);
  const [metric, setMetric] = useState('calories');
  const range = period === 'day' ? periodRange('day', anchor) : rollingRange(DAYS_OF[period], anchor);
  const atLatest = range.to >= today;
  const stepDays = DAYS_OF[period] ?? 1;

  const { sum, cmp, chart, patterns } = useMemo(() => {
    const opts = { today, averageBasis: prefs.averageBasis };
    const current = summarize(meals, { ...range, ...opts, goals: prefs.goals });
    return {
      sum: current,
      cmp: comparePeriods(current, summarize(meals, { ...previousRange(period, range), ...opts })),
      chart: period === 'day' ? null : chartData(meals, { type: 'bar', metric, ...range, ...opts, goals: prefs.goals }),
      patterns: detectPatterns(meals, { ...range, preferences: prefs }),
    };
  }, [meals, prefs, today, period, range.from, range.to, metric]);

  const multiDay = period !== 'day';
  const basis = prefs.averageBasis === 'calendar_days' ? 'calendar day' : 'logged day';
  const c = sum.completeness;
  const ofType = (t) => patterns.filter((p) => p.type === t);

  const stepBack = () => setAnchor(addDays(anchor, -stepDays));
  const stepForward = () => {
    const next = addDays(anchor, stepDays);
    setAnchor(next > today ? today : next);
  };

  return (
    <Screen edges={['top', 'bottom', 'left', 'right']}>
        <ScrollView contentContainerStyle={{ padding: space.lg, gap: space.md }}>
          <SheetHeader title="Nutrition insights" onClose={onClose} />

          <View style={s.row}>
            {RANGE_OPTIONS.map((opt) => (
              <Chip key={opt.key} selected={period === opt.key} label={opt.label} onPress={() => setPeriod(opt.key)} />
            ))}
          </View>
          <View style={[s.row, s.nav]}>
            <Press onPress={stepBack} accessibilityRole="button" accessibilityLabel={`Previous ${prevLabelOf(period)}`} style={s.navBtn}>
              <Icon name="chevronLeft" color={colors.accentText} size={22} />
            </Press>
            <Press onPress={() => setAnchor(today)} accessibilityRole="button" accessibilityLabel="Jump to today" style={{ flex: 1, minHeight: MIN_TOUCH, justifyContent: 'center' }}>
              <Text style={[type.headline, { color: colors.text, textAlign: 'center', fontVariant: ['tabular-nums'] }]}>{periodLabel(period, range, today)}</Text>
            </Press>
            <Press onPress={stepForward} disabled={atLatest} accessibilityRole="button" accessibilityState={{ disabled: atLatest }} accessibilityLabel={`Next ${prevLabelOf(period)}`} style={[s.navBtn, atLatest && { opacity: 0.3 }]}>
              <Icon name="chevronRight" color={colors.accentText} size={22} />
            </Press>
          </View>

          <Section title={`${fmt(sum.mealCount)} ${plural(sum.mealCount, 'meal')} · ${fmt(sum.loggedDays)} ${plural(sum.loggedDays, 'day')}`}>
            <View style={s.tRow}>
              <Text style={[s.tCell, s.tHead, { flex: 1.2 }]} />
              <Text style={[s.tCell, s.tHead]}>Total</Text>
              {multiDay && <Text style={[s.tCell, s.tHead]}>Avg / {basis}</Text>}
              <Text style={[s.tCell, s.tHead]}>Goal</Text>
            </View>
            {NUTRIENTS.map((n) => {
              const lower = sum.nutrients[n].missingMeals > 0;
              const g = sum.goals?.[n];
              return (
                <View key={n} style={s.tRow}>
                  <Text style={[s.tCell, s.tName, { flex: 1.2 }]}>{LABEL[n]}</Text>
                  <Text style={s.tCell}>{val(sum.nutrients[n].total, lower, UNIT[n])}</Text>
                  {multiDay && <Text style={s.tCell}>{val(sum.averages.perDay[n], lower, UNIT[n])}</Text>}
                  <Text style={s.tCell}>{g ? `${g.pctOfGoal == null ? '—' : `${g.lowerBound ? '≥ ' : ''}${g.pctOfGoal}%`} of ${fmt(g.goal)}` : '—'}</Text>
                </View>
              );
            })}
            {Object.values(sum.nutrients).some((x) => x.missingMeals) && <Text style={s.note}>≥ = at least: some meals have unknown values (not counted as zero).</Text>}
            {multiDay && Object.values(prefs.goals).some((g) => g != null) && <Text style={s.note}>Goals compare against the average per {basis}.</Text>}
          </Section>

          {chart && (
            <Section title="Daily trend">
              <View style={s.row}>
                {NUTRIENTS.map((n) => <Chip key={n} selected={metric === n} label={LABEL[n]} onPress={() => setMetric(n)} />)}
              </View>
              <Bars chart={chart} />
            </Section>
          )}

          <Section collapsible title={`Vs previous ${prevLabelOf(period)}`}>
            {NUTRIENTS.map((n) => {
              const x = cmp.nutrients[n];
              const text = x.comparable
                ? `${fmt(Math.abs(x.change))} ${UNIT[n]}${x.changePct == null ? '' : ` (${x.changePct > 0 ? '+' : ''}${x.changePct}%)`}`
                : x.current == null || x.previous == null ? 'no data in one period' : 'not comparable: some values unknown';
              return (
                <View key={n} style={s.tRow}>
                  <Text style={[s.tCell, s.tName]}>{LABEL[n]}</Text>
                  <View style={{ flex: 2.4, flexDirection: 'row', alignItems: 'center', gap: space.xs }}>
                    {x.comparable && x.change !== 0 && (
                      <Icon name={x.change > 0 ? 'arrowUp' : 'arrowDown'} color={colors.textSubtle} size={14} />
                    )}
                    <Text style={[s.tCell, { flex: 1 }]}>{x.comparable && x.change === 0 ? `= ${text}` : text}</Text>
                  </View>
                </View>
              );
            })}
          </Section>

          <Section title="Macro split">
            {sum.macros.pct ? (
              <>
                <View style={s.macroBar}>
                  {Object.entries(sum.macros.pct).map(([k, p]) => <View key={k} style={{ flex: Math.max(p, 1), backgroundColor: MACRO_COLOR[k] }} />)}
                </View>
                <Text style={s.line}>
                  {Object.entries(sum.macros.pct).map(([k, p]) => `${LABEL[k]} ${p}% (${fmt(sum.macros.grams[k])} g)`).join(' · ')}
                </Text>
                {sum.macros.excludedMeals > 0 && <Text style={s.note}>Based on {sum.macros.basedOnMeals} of {sum.mealCount} {plural(sum.mealCount, 'meal')}; the rest lack carbs, protein or fat.</Text>}
              </>
            ) : <Text style={s.note}>Not enough meals with known carbs, protein and fat.</Text>}
          </Section>

          {sum.byMealType.length > 0 && (
            <Section collapsible title="By meal type">
              {sum.byMealType.map((b) => (
                <View key={b.category} style={s.tRow}>
                  <Text style={[s.tCell, s.tName]}>{cap(b.category)}</Text>
                  <Text style={s.tCell}>{fmt(b.mealCount)} {plural(b.mealCount, 'meal')}</Text>
                  <Text style={s.tCell}>{val(b.nutrients.calories.total, b.nutrients.calories.missingMeals > 0, 'kcal')}</Text>
                </View>
              ))}
            </Section>
          )}

          {multiDay && patterns.length > 0 && (
            <Section collapsible title="Patterns in your log">
              {ofType('exclusion_matches').map((p) => (
                <View key={p.term} style={{ flexDirection: 'row', alignItems: 'center', gap: space.xs }}>
                  <Icon name="alert" color={colors.tone.warn.fg} size={16} />
                  <Text style={[s.line, { color: colors.tone.warn.fg, flex: 1 }]}>"{p.term}" appears in {p.mealCount} {plural(p.mealCount, 'meal name')}: {p.evidence.matchedNames.join(', ')}</Text>
                </View>
              ))}
              {ofType('frequent_foods').slice(0, 5).map((p) => (
                <Text key={p.food} style={s.line}>• {p.food}: {p.mealCount} {plural(p.mealCount, 'meal')} on {p.dayCount} {plural(p.dayCount, 'day')}</Text>
              ))}
              {ofType('meal_type_logging').map((p) => (
                <Text key={p.category} style={s.line}>• {cap(p.category)} logged on {p.daysLogged} of {p.loggedDays} logged {plural(p.loggedDays, 'day')}</Text>
              ))}
              {ofType('goal_adherence').map((p) => (
                <Text key={p.nutrient} style={s.line}>
                  • {LABEL[p.nutrient]} above your goal on {p.daysAbove} of {p.daysAbove + p.daysAtOrBelow} {plural(p.daysAbove + p.daysAtOrBelow, 'day')}
                  {p.daysExcludedIncomplete ? ` (${p.daysExcludedIncomplete} ${plural(p.daysExcludedIncomplete, 'day')} with unknown values not judged)` : ''}
                </Text>
              ))}
              <Text style={s.note}>Based only on what was logged: food names, meal types and daily totals.</Text>
            </Section>
          )}

          <Section collapsible title="Data completeness">
            <Text style={s.line}>{sum.mealCount ? `${c.completeMeals} of ${sum.mealCount} ${plural(sum.mealCount, 'meal')} have complete nutrition.` : 'No meals logged in this period.'}</Text>
            {NUTRIENTS.filter((n) => sum.nutrients[n].missingMeals).map((n) => (
              <Text key={n} style={s.line}>• {LABEL[n]} unknown in {sum.nutrients[n].missingMeals} {plural(sum.nutrients[n].missingMeals, 'meal')}</Text>
            ))}
            {multiDay && c.unloggedDays.length > 0 && <Text style={s.line}>• {c.unloggedDays.length} {plural(c.unloggedDays.length, 'day')} with nothing logged</Text>}
            {sum.evidence.estimatedMealIds.length > 0 && <Text style={s.line}>• {sum.evidence.estimatedMealIds.length} scanned {plural(sum.evidence.estimatedMealIds.length, 'meal')}: values are scan estimates</Text>}
            {sum.evidence.userEditedScanMealIds.length > 0 && <Text style={s.line}>• {sum.evidence.userEditedScanMealIds.length} scanned {plural(sum.evidence.userEditedScanMealIds.length, 'meal')} edited by you</Text>}
            {sum.evidence.sampleMealIds.length > 0 && <Text style={[s.line, { color: colors.tone.warn.fg }]}>• {sum.evidence.sampleMealIds.length} SAMPLE demo {plural(sum.evidence.sampleMealIds.length, 'meal')} included</Text>}
            {c.undatedMealsExcluded > 0 && <Text style={s.line}>• {c.undatedMealsExcluded} undated {plural(c.undatedMealsExcluded, 'meal')} not included in any period</Text>}
            <Text style={s.note}>Totals use meals saved on this device.</Text>
          </Section>

          {onOpenMicronutrients && (
            <Button variant="secondary" label="Vitamins & minerals" onPress={onOpenMicronutrients} style={{ marginBottom: space.lg }} />
          )}
        </ScrollView>
    </Screen>
  );
}

const makeStyles = (colors) => StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center', gap: space.sm, flexWrap: 'wrap' },
  nav: { marginVertical: space.xs },
  navBtn: { minWidth: MIN_TOUCH, minHeight: MIN_TOUCH, alignItems: 'center', justifyContent: 'center' },
  tRow: { flexDirection: 'row', alignItems: 'center', paddingVertical: 3 },
  tCell: { flex: 1, ...type.caption, color: colors.text, fontWeight: '600', fontVariant: ['tabular-nums'] },
  tHead: { color: colors.textSubtle, fontWeight: '700' },
  tName: { color: colors.textSubtle, fontWeight: '500' },
  line: { ...type.footnote, color: colors.text, fontVariant: ['tabular-nums'] },
  note: { ...type.caption, color: colors.textSubtle, marginTop: space.xs },
  macroBar: { flexDirection: 'row', height: 10, borderRadius: 5, overflow: 'hidden', marginVertical: space.xs },
});
