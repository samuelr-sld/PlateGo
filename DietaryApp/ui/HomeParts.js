import React from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { scaleIndicator } from '../domain/homeView';
import { Card, Icon, Press, ProgressBar, Ring, SpringPress, Tag, fmt } from './components';
import { MIN_TOUCH, useTheme } from './theme';

const MACRO_LABEL = { protein: 'Protein', carbs: 'Carbs', fat: 'Fat' };
const lead = (r) => (r.lowerBound ? '≥ ' : '');

const spoken = ({ calories: c, macros }) => [
  c.total == null
    ? 'Today: no calories logged yet'
    : `Today: ${c.lowerBound ? 'at least ' : ''}${c.total} kilocalories${c.goal ? ` of ${c.goal}` : ''}`,
  ...macros.map((m) => `${MACRO_LABEL[m.key]} ${m.total == null ? 'unknown' : `${m.total} grams`}${m.goal ? ` of ${m.goal}` : ''}`),
].join('. ');

export const TodayCard = ({ overview, onSetGoals }) => {
  const { colors, nutrition, space, type } = useTheme();
  const { calories: c, macros } = overview;
  const hasGoals = c.goal != null || macros.some((m) => m.goal != null);
  return (
    <Card variant="hero">
      <View style={[s.heroRow, { gap: space.lg }]} accessible accessibilityLabel={spoken(overview)}>
        <Ring fraction={c.fraction} over={c.over} size={132} stroke={11}>
          <Text style={[type.display, s.big, { color: colors.text }]} numberOfLines={1} adjustsFontSizeToFit>
            {lead(c)}{fmt(c.total)}
          </Text>
          <Text style={[type.caption, { color: colors.textSecondary }]}>
            {c.goal ? `of ${fmt(c.goal)} kcal` : 'kcal'}
          </Text>
        </Ring>
        <View style={[s.macros, { gap: space.md }]}>
          {macros.map((m) => (
            <View key={m.key} style={s.macro}>
              <View style={s.macroTop}>
                <View style={s.macroName}>
                  <View style={[s.swatch, { backgroundColor: nutrition[m.key] }]} />
                  <Text style={[type.footnote, { color: colors.textSecondary }]}>{MACRO_LABEL[m.key]}</Text>
                </View>
                <Text style={[type.number, { color: colors.text }]}>
                  {lead(m)}{fmt(m.total)}{m.total != null && ' g'}
                </Text>
              </View>
              {m.goal != null && <ProgressBar fraction={m.fraction} tint={nutrition[m.key]} over={m.over} />}
            </View>
          ))}
        </View>
      </View>
      {overview.mealCount === 0 && (
        <Text style={[type.footnote, s.hint, { color: colors.textSecondary, marginTop: space.md }]}>
          Nothing logged today yet.
        </Text>
      )}
      {!hasGoals && onSetGoals && (
        <Press onPress={onSetGoals} accessibilityRole="button" style={[s.goalsLink, { marginTop: space.xs }]}>
          <Text style={[type.footnote, { color: colors.accentText, fontWeight: '700' }]}>
            Set daily goals to see your progress
          </Text>
        </Press>
      )}
    </Card>
  );
};

// Truthful link state of the automatic scale scan (see homeView.scaleIndicator).
export const ScaleCard = ({ link, onManagePlates, style }) => {
  const { colors, radius, space, type } = useTheme();
  const i = scaleIndicator(link);
  const badgeTone = colors.tone[i.tone] || colors.tone.neutral;
  return (
    <Card variant="translucent" style={style}>
      <View style={[s.scaleRow, { gap: space.md }]}>
        <View accessible accessibilityLabel={`${i.title}. ${i.body}`} style={[s.scaleRow, { flex: 1, gap: space.md }]}>
          <View style={[s.scaleDot, { backgroundColor: badgeTone.bg }]}>
            <View style={[s.scaleCore, { backgroundColor: badgeTone.fg }]} />
          </View>
          <View style={{ flex: 1 }}>
            <Text style={[type.headline, { color: colors.text }]}>{i.title}</Text>
            <Text style={[type.footnote, { color: colors.textSecondary, marginTop: 2 }]}>{i.body}</Text>
          </View>
        </View>
        {onManagePlates && (
          <Press
            onPress={onManagePlates}
            hitSlop={8}
            accessibilityRole="button"
            accessibilityLabel="Manage saved plates"
            style={[
              s.platesBtn,
              {
                paddingHorizontal: space.md,
                paddingVertical: space.xs,
                borderRadius: radius.md,
                backgroundColor: colors.accentSurface,
              },
            ]}
          >
            <Icon name="scale" color={colors.accentText} size={18} />
            <Text style={[type.caption, { color: colors.accentText, fontWeight: '700' }]}>Plates</Text>
          </Press>
        )}
      </View>
    </Card>
  );
};

// Compact meal row matching docs/design/reference_ui.png: food summary, colored macro mini-text, tabular kcal.
export const MealRow = React.memo(({ meal, onPress, style }) => {
  const { colors, radius, space, type } = useTheme();
  const estimate = meal.tag?.label === 'Estimated';
  const kcal = `${estimate && meal.totalCalories != null ? '~' : ''}${fmt(meal.totalCalories)}`;
  const syncText = meal.sync === 'conflict' ? ' · Needs your choice' : meal.sync === 'pending' ? ' · Not synced' : '';
  const a11y = [
    meal.foods || meal.title,
    meal.time,
    `${kcal} kilocalories`,
    `Protein ${fmt(meal.totalProtein)} grams`,
    `Carbs ${fmt(meal.totalCarbs)} grams`,
    `Fat ${fmt(meal.totalFat)} grams`,
    meal.totalFiber != null ? `Fiber ${meal.totalFiber} grams` : null,
    meal.tag?.label,
  ].filter(Boolean).join(', ');

  return (
    <SpringPress
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={a11y}
      accessibilityHint="Opens meal details"
      style={[{ marginBottom: space.sm }, style]}
    >
      <View
        style={[
          s.mealRowBox,
          {
            borderColor: colors.liquid.border,
            borderRadius: radius.lg,
            paddingHorizontal: space.md,
            paddingVertical: space.md,
          },
        ]}
      >
        <View style={[s.rowWrap, { gap: space.md }]}>
          <View style={{ flex: 1 }}>
            <View style={[s.titleRow, { gap: space.xs }]}>
              <Text style={[type.headline, { color: colors.text, flexShrink: 1 }]} numberOfLines={1}>
                {meal.foods || meal.title}
              </Text>
              {meal.tag && <Tag label={meal.tag.label} tone={meal.tag.tone} />}
            </View>
            <Text style={[type.caption, { color: colors.textSecondary, marginTop: 2 }]} numberOfLines={1}>
              {meal.title} · {meal.time}{syncText}
            </Text>
            <View style={[s.miniMacros, { gap: space.sm, marginTop: 6 }]}>
              <Text style={[type.caption, s.miniMacro, { color: colors.nutritionText.protein }]}>
                {fmt(meal.totalProtein)}P
              </Text>
              <Text style={[type.caption, s.miniMacro, { color: colors.nutritionText.carbs }]}>
                {fmt(meal.totalCarbs)}C
              </Text>
              <Text style={[type.caption, s.miniMacro, { color: colors.nutritionText.fat }]}>
                {fmt(meal.totalFat)}F
              </Text>
              {meal.totalFiber != null && (
                <Text style={[type.caption, s.miniMacro, { color: colors.nutritionText.fiber }]}>
                  {fmt(meal.totalFiber)}g fiber
                </Text>
              )}
            </View>
          </View>
          <View style={s.kcalBox}>
            <Text style={[type.number, { color: colors.text, fontSize: 19, lineHeight: 24, textAlign: 'center' }]} numberOfLines={1} adjustsFontSizeToFit>
              {kcal}
            </Text>
            <Text style={[type.caption, { color: colors.textMuted, textAlign: 'center' }]}>kcal</Text>
          </View>
        </View>
      </View>
    </SpringPress>
  );
});

export const MealCard = MealRow;

const s = StyleSheet.create({
  heroRow: { flexDirection: 'row', alignItems: 'center' },
  big: { fontSize: 28, lineHeight: 32, maxWidth: 96, textAlign: 'center' },
  macros: { flex: 1 },
  macro: { gap: 6 },
  macroTop: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'baseline' },
  macroName: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  swatch: { width: 8, height: 8, borderRadius: 4 },
  hint: { textAlign: 'center' },
  goalsLink: { minHeight: MIN_TOUCH, justifyContent: 'center', alignItems: 'center' },
  scaleRow: { flexDirection: 'row', alignItems: 'center' },
  scaleDot: { width: 36, height: 36, borderRadius: 18, alignItems: 'center', justifyContent: 'center' },
  scaleCore: { width: 12, height: 12, borderRadius: 6 },
  platesBtn: { minWidth: 56, minHeight: 48, alignItems: 'center', justifyContent: 'center', gap: 2 },
  rowWrap: { flexDirection: 'row', alignItems: 'center' },
  titleRow: { flexDirection: 'row', alignItems: 'center' },
  miniMacros: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center' },
  miniMacro: { fontWeight: '700', fontVariant: ['tabular-nums'] },
  mealRowBox: {
    minHeight: MIN_TOUCH,
    backgroundColor: 'transparent',
    borderWidth: StyleSheet.hairlineWidth,
    borderCurve: 'continuous',
  },
  kcalBox: { alignItems: 'center', minWidth: 52 },
});
