import React from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { calorieBalance, fiberRow, greeting, microPreview } from '../domain/screenViews';
import {
  Banner,
  Button,
  Card,
  Expandable,
  FadeInUp,
  Icon,
  LoadingCard,
  Press,
  Ring,
  Screen,
  SpringPress,
  StatTile,
  StatusPill,
  fmt,
} from './components';
import { MealRow, ScaleCard } from './HomeParts';
import { useTheme } from './theme';

const MACRO_META = [
  { key: 'protein', label: 'Protein' },
  { key: 'carbs', label: 'Carbs' },
  { key: 'fat', label: 'Fat' },
];

const formatDateEyebrow = (dayKey) => {
  if (!dayKey) return '';
  const d = new Date(`${dayKey}T00:00:00`);
  if (Number.isNaN(d.getTime())) return dayKey;
  return d.toLocaleDateString('en-US', { weekday: 'long', day: 'numeric', month: 'long' }).toUpperCase();
};

export default function DashboardScreen({
  overview,
  meals = [],
  today,
  prefs,
  link,
  sync,
  recentMeals = [],
  conflicts = 0,
  pending = 0,
  loading = false,
  error = null,
  syncing = false,
  sampleBusy = false,
  onSync,
  onRetry,
  onOpenPlates,
  onOpenGoals,
  onOpenInsights,
  onOpenMicros,
  onAddMeal,
  onOpenMeal,
  onOpenMealsTab,
  onLoadSample,
}) {
  const { colors, nutrition, radius, space, type } = useTheme();
  const c = overview?.calories ?? { total: null, goal: null, fraction: 0, over: false, lowerBound: false };
  const bal = calorieBalance(c);
  const fiber = fiberRow(meals, today, prefs?.goals?.fiber);
  const micros = microPreview(meals, today);
  const macroMap = Object.fromEntries((overview?.macros ?? []).map((m) => [m.key, m]));

  const isOver = bal.hasGoal && bal.over > 0;
  const ringValue = bal.hasGoal
    ? (bal.total == null ? fmt(null) : fmt(isOver ? bal.over : bal.remaining))
    : fmt(bal.total);
  const ringCaption = bal.hasGoal
    ? (bal.total == null ? `OF ${fmt(bal.goal)} KCAL` : isOver ? 'KCAL OVER' : 'KCAL LEFT')
    : 'KCAL LOGGED';
  const fiberLead = fiber.incomplete && fiber.total != null ? '≥ ' : '';
  const fiberText = fiber.total == null ? '—' : `${fiberLead}${fmt(fiber.total)} g`;

  return (
    <Screen scroll edges={['top', 'left', 'right']} padded tabSafe ambientGlow>
      <FadeInUp index={0}>
        <View style={[s.header, { marginBottom: space.md }]}>
          <View style={{ flex: 1 }}>
            <Text style={[type.caption, { color: colors.textMuted, letterSpacing: 0.9 }]} numberOfLines={1}>
              {formatDateEyebrow(today)}
            </Text>
            <Text style={[type.title, { color: colors.text, marginTop: 2 }]} numberOfLines={1} accessibilityRole="header">
              {greeting(new Date().getHours())}
            </Text>
          </View>
          {sync && (
            <StatusPill
              tone={sync.tone}
              label={syncing ? 'Syncing…' : sync.label}
              onPress={onSync}
            />
          )}
        </View>
      </FadeInUp>

      {!!error && (
        <Banner
          tone="danger"
          title="Could not refresh everything"
          body={error}
          action={onRetry ? { label: 'Retry', onPress: onRetry } : undefined}
        />
      )}

      {conflicts > 0 && (
        <Banner
          tone="danger"
          title={`${conflicts} meal${conflicts > 1 ? 's have' : ' has'} a sync conflict`}
          body="Open Meals to choose which version to keep."
          action={onOpenMealsTab ? { label: 'Review', onPress: onOpenMealsTab } : undefined}
        />
      )}

      {pending > 0 && conflicts === 0 && (
        <Banner
          tone="warn"
          title={`${pending} meal${pending > 1 ? 's' : ''} waiting to sync`}
          body="Changes stay saved on this device until synced."
        />
      )}

      <FadeInUp index={1}>
        {loading ? (
          <LoadingCard />
        ) : (
          <Card variant="hero">
            <View style={[s.heroRow, { gap: space.lg }]}>
              <Ring fraction={c.fraction} over={isOver} size={146} stroke={13} glow>
                <Text style={[type.display, s.ringNum, { color: colors.text }]} numberOfLines={1} adjustsFontSizeToFit>
                  {c.lowerBound && !bal.hasGoal ? '≥ ' : ''}{ringValue}
                </Text>
                <Text style={[type.caption, { color: isOver ? colors.status.warning : colors.textSecondary, letterSpacing: 0.7 }]}>
                  {ringCaption}
                </Text>
              </Ring>

              <View style={{ flex: 1, gap: space.md }}>
                <View style={s.heroStatRow}>
                  <Text style={[type.footnote, { color: colors.textSecondary }]}>Eaten</Text>
                  <Text style={[type.number, { color: colors.text }]}>
                    {c.lowerBound ? '≥ ' : ''}{fmt(bal.total)}
                  </Text>
                </View>
                <View style={s.heroStatRow}>
                  <Text style={[type.footnote, { color: colors.textSecondary }]}>Fiber</Text>
                  <Text style={[type.number, { color: nutrition.fiber }]}>
                    {fiberText}
                  </Text>
                </View>
                {bal.hasGoal && (
                  <View style={s.heroStatRow}>
                    <Text style={[type.footnote, { color: colors.textSecondary }]}>Goal</Text>
                    <Text style={[type.number, { color: colors.textSubtle }]}>
                      {fmt(bal.goal)}
                    </Text>
                  </View>
                )}
              </View>
            </View>

            <View style={[s.macroGrid, { gap: space.sm, marginTop: space.lg }]}>
              {MACRO_META.map(({ key, label }) => {
                const m = macroMap[key] ?? { total: null, goal: null, fraction: 0, over: false, lowerBound: false };
                const val = m.total == null ? '—' : `${m.lowerBound ? '≥ ' : ''}${fmt(m.total)}g`;
                const tgt = m.goal != null ? `${fmt(m.goal)}g` : undefined;
                return (
                  <StatTile
                    key={key}
                    translucent
                    label={label}
                    value={val}
                    target={tgt}
                    tint={nutrition[key]}
                    fraction={m.goal != null ? m.fraction : undefined}
                    over={m.over}
                    style={{ flex: 1 }}
                  />
                );
              })}
            </View>
          </Card>
        )}
      </FadeInUp>

      <FadeInUp index={2}>
        <View style={[s.sectionHeader, { marginTop: space.lg, marginBottom: space.sm }]}>
          <Text style={[type.headline, { color: colors.text }]}>Today’s meals</Text>
          <View style={s.headerActions}>
            {recentMeals.length > 4 && onOpenMealsTab && (
              <Press onPress={onOpenMealsTab} hitSlop={8} accessibilityRole="button">
                <Text style={[type.footnote, { color: colors.accentText, fontWeight: '700' }]}>See all</Text>
              </Press>
            )}
            {onAddMeal && <Button compact label="Add" icon="plus" onPress={onAddMeal} />}
          </View>
        </View>

        {recentMeals.length === 0 ? (
          <View style={{ gap: space.xs }}>
            <SpringPress onPress={onAddMeal} accessibilityRole="button" accessibilityLabel="Nothing logged yet. Tap to log a meal">
              <Card variant="dashed">
                <View style={[s.emptyDashed, { gap: space.md }]}>
                  <View style={[s.plusBadge, { backgroundColor: colors.surfaceTranslucent, borderColor: colors.border, borderRadius: radius.pill }]}>
                    <Icon name="plus" color={colors.textSecondary} size={18} />
                  </View>
                  <View style={{ flex: 1 }}>
                    <Text style={[type.headline, { color: colors.text }]}>Nothing logged yet</Text>
                    <Text style={[type.footnote, { color: colors.textSecondary, marginTop: 2 }]}>
                      Tap to log today’s first meal or weigh on your plate.
                    </Text>
                  </View>
                </View>
              </Card>
            </SpringPress>
            {meals.length === 0 && onLoadSample && (
              <Button
                variant="ghost"
                label={sampleBusy ? 'Loading sample…' : 'Load 3-day sample'}
                onPress={onLoadSample}
              />
            )}
          </View>
        ) : (
          recentMeals.slice(0, 4).map((m) => (
            <MealRow key={m.id} meal={m} onPress={() => onOpenMeal?.(m.id)} />
          ))
        )}
      </FadeInUp>

      <FadeInUp index={3} style={{ marginTop: space.md }}>
        <Expandable title="See details" subtitle="Vitamins, insights & saved scale">
          <View style={{ gap: space.sm }}>
            <View style={s.cardHeader}>
              <Text style={[type.footnote, { color: colors.textSecondary, fontWeight: '700' }]}>
                MICRONUTRIENT SNAPSHOT
              </Text>
              {onOpenMicros && (
                <Press onPress={onOpenMicros} hitSlop={8} accessibilityRole="button">
                  <Text style={[type.footnote, { color: colors.accentText, fontWeight: '700' }]}>All 17</Text>
                </Press>
              )}
            </View>
            <View style={[s.microGrid, { gap: space.sm }]}>
              {micros.map((m) => (
                <View key={m.key} style={[s.microItem, { backgroundColor: colors.surfaceTranslucent, borderColor: colors.border }]}>
                  <Text style={[type.caption, { color: colors.textSecondary }]} numberOfLines={1}>
                    {m.label}
                  </Text>
                  <Text style={[type.number, { color: colors.text, marginTop: 2 }]} numberOfLines={1}>
                    {m.text}
                  </Text>
                </View>
              ))}
            </View>
          </View>

          <ScaleCard link={link} onManagePlates={onOpenPlates} />

          <View style={[s.detailBtns, { gap: space.sm }]}>
            {onOpenInsights && (
              <Button variant="secondary" label="Insights" icon="chart" onPress={onOpenInsights} style={{ flex: 1 }} />
            )}
            {onOpenMicros && (
              <Button variant="secondary" label="Vitamins" onPress={onOpenMicros} style={{ flex: 1 }} />
            )}
          </View>
        </Expandable>
      </FadeInUp>
    </Screen>
  );
}

const s = StyleSheet.create({
  header: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  heroRow: { flexDirection: 'row', alignItems: 'center' },
  ringNum: { fontSize: 32, lineHeight: 36, maxWidth: 104, textAlign: 'center' },
  heroStatRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'baseline' },
  macroGrid: { flexDirection: 'row' },
  sectionHeader: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  headerActions: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  emptyDashed: { flexDirection: 'row', alignItems: 'center' },
  plusBadge: { width: 40, height: 40, borderWidth: 1, alignItems: 'center', justifyContent: 'center' },
  cardHeader: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  microGrid: { flexDirection: 'row', flexWrap: 'wrap' },
  microItem: { width: '48%', flexGrow: 1, borderWidth: 1, borderRadius: 10, paddingHorizontal: 10, paddingVertical: 8 },
  detailBtns: { flexDirection: 'row' },
});
