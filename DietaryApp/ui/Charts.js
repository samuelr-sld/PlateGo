import React from 'react';
import { StyleSheet, Text, View } from 'react-native';
import Svg, { Circle, Path } from 'react-native-svg';
import { normalizePlateArea } from '../domain/plates';
import { nutrition, plateSlices, space, type, useTheme } from './theme';

// Renders chartData() results from domain/analytics.js as-is: no value here is computed or invented.
// A bucket with nothing logged (value null) shows '·', never a zero-height bar.
const LABEL = { calories: 'Calories', protein: 'Protein', carbs: 'Carbs', fat: 'Fat' };
export const MACRO_COLOR = { carbs: nutrition.carbs, protein: nutrition.protein, fat: nutrition.fat };
const day = (k, opts) => new Date(`${k}T00:00:00Z`).toLocaleDateString('en-US', { timeZone: 'UTC', ...opts });

const tick = (chart, p, i) => {
  if (chart.groupBy === 'month') return day(p.key, { month: 'short' });
  if (chart.groupBy === 'week') return day(p.key, { month: 'numeric', day: 'numeric' });
  if (chart.points.length <= 10) return day(p.key, { weekday: 'narrow' });
  return i % 5 === 0 ? Number(p.key.slice(8)) : ' ';
};

// shortcut: line requests are drawn as bars (same points, same engine); add a line renderer if trends need it.
export const Bars = ({ chart, title }) => {
  const { colors } = useTheme();
  const H = 80;
  const max = Math.max(1, chart.goal ?? 0, ...chart.points.map((p) => p.value ?? 0));
  return (
    <View>
      {title && <Text style={[s.title, { color: colors.text }]}>{title}</Text>}
      <View style={[s.bars, { height: H + 16 }]}>
        {chart.goal != null && <View style={[s.goalLine, { backgroundColor: colors.textSubtle, bottom: 16 + (chart.goal / max) * H }]} />}
        {chart.points.map((p, i) => (
          <View key={p.key} style={s.barCol} accessibilityLabel={`${p.key}: ${p.value == null ? 'nothing logged' : `${p.lowerBound ? 'at least ' : ''}${p.value} ${chart.unit}`}`}>
            {p.value == null
              ? <Text style={[s.barNone, { color: colors.textSecondary }]}>·</Text>
              : <View style={[s.bar, { backgroundColor: colors.primary, height: Math.max((p.value / max) * H, 2), opacity: p.lowerBound ? 0.45 : 1 }]} />}
            <Text style={[s.barLabel, { color: colors.textSecondary }]}>{tick(chart, p, i)}</Text>
          </View>
        ))}
      </View>
      <Text style={[s.note, { color: colors.textSecondary }]}>
        {chart.valueKind === 'total' ? 'Daily totals' : `Average per day in each ${chart.groupBy}`} · '·' = nothing logged
        {chart.goal != null ? ` · line = goal ${chart.goal} ${chart.unit}` : ''}
        {chart.points.some((p) => p.lowerBound) ? ' · faded = some values unknown' : ''}
      </Text>
    </View>
  );
};

const R = 44;
const arc = (a0, a1) => {
  const pt = (a) => `${R + R * Math.cos(a)},${R + R * Math.sin(a)}`;
  return `M${R},${R} L${pt(a0)} A${R},${R} 0 ${a1 - a0 > Math.PI ? 1 : 0} 1 ${pt(a1)} Z`;
};

export const Pie = ({ chart, title }) => {
  const { colors } = useTheme();
  if (!chart.slices) return <Text style={[s.note, { color: colors.textSecondary }]}>Not enough meals with known carbs, protein and fat for an energy split.</Text>;
  const shown = chart.slices.filter((x) => x.pct > 0);
  let a = -Math.PI / 2;
  return (
    <View>
      {title && <Text style={[s.title, { color: colors.text }]}>{title}</Text>}
      <View style={s.pieRow}>
        <Svg width={R * 2} height={R * 2} accessibilityLabel={`Energy split: ${chart.slices.map((x) => `${LABEL[x.key]} ${x.pct}%`).join(', ')}`}>
          {shown.length === 1
            ? <Circle cx={R} cy={R} r={R} fill={MACRO_COLOR[shown[0].key]} />
            : shown.map((x) => {
              const a0 = a;
              a += (x.pct / 100) * 2 * Math.PI;
              return <Path key={x.key} d={arc(a0, a)} fill={MACRO_COLOR[x.key]} />;
            })}
        </Svg>
        <View style={{ marginLeft: 14, flex: 1 }}>
          {chart.slices.map((x) => (
            <Text key={x.key} style={[s.legend, { color: colors.text }]}>
              <Text style={{ color: MACRO_COLOR[x.key] }}>■ </Text>{LABEL[x.key]} {x.pct}% ({x.grams} g)
            </Text>
          ))}
        </View>
      </View>
      <Text style={[s.note, { color: colors.textSecondary }]}>
        Share of energy (4/4/9 kcal per g){chart.excludedMeals > 0 ? ` · ${chart.excludedMeals} meal(s) with unknown macros left out` : ''}
      </Text>
    </View>
  );
};

const range = (c) => (c.from === c.to ? c.from : `${day(c.from, { month: 'short', day: 'numeric' })} – ${day(c.to, { month: 'short', day: 'numeric' })}`);

export const ChartView = ({ chart }) => (chart.type === 'pie'
  ? <Pie chart={chart} title={`Macronutrient energy split · ${range(chart)}`} />
  : <Bars chart={chart} title={`${LABEL[chart.metric]} (${chart.unit}) · ${range(chart)}`} />);

const PR = 56;
const plateArc = (a0, a1) => {
  const pt = (a) => `${PR + PR * Math.cos(a)},${PR + PR * Math.sin(a)}`;
  return `M${PR},${PR} L${pt(a0)} A${PR},${PR} 0 ${a1 - a0 > Math.PI ? 1 : 0} 1 ${pt(a1)} Z`;
};

// Plate area pie chart from /api/scans `area`: draws backend slice percentages/cm² verbatim and shows the non-weight note.
export const PlateAreaPie = ({ area, title = 'Plate coverage' }) => {
  const { colors } = useTheme();
  const norm = normalizePlateArea(area);
  if (!norm) return null;
  const shown = norm.slices.filter((x) => x.platePct > 0);
  const colorOf = (x, idx) => (x.isEmpty ? colors.track : plateSlices[idx % plateSlices.length]);
  const sliceName = (x) => (x.isEmpty ? 'Empty plate' : x.label);
  const sliceText = (x) => `${sliceName(x)} ${x.platePct}%${x.cm2 != null ? ` (${x.cm2} cm²)` : ''}`;
  let a = -Math.PI / 2;
  let foodColorIdx = 0;
  const colored = norm.slices.map((x) => ({ ...x, fill: x.isEmpty ? colors.track : colorOf(x, foodColorIdx++) }));
  const shownColored = colored.filter((x) => x.platePct > 0);

  return (
    <View>
      <View style={s.plateHead}>
        <Text style={[type.footnote, { color: colors.text, fontWeight: '700' }]}>{title}</Text>
        {norm.plateCm2 != null && (
          <Text style={[type.caption, { color: colors.textSecondary, fontVariant: ['tabular-nums'] }]}>
            {norm.foodPct}% of {norm.plateCm2} cm² plate
          </Text>
        )}
      </View>
      <View style={s.pieRow}>
        <Svg width={PR * 2} height={PR * 2} accessibilityLabel={`${title}: ${colored.map(sliceText).join(', ')}`}>
          {shown.length === 1
            ? <Circle cx={PR} cy={PR} r={PR} fill={shownColored[0].fill} />
            : shownColored.map((x) => {
              const a0 = a;
              a += (x.platePct / 100) * 2 * Math.PI;
              return <Path key={x.key} d={plateArc(a0, a)} fill={x.fill} />;
            })}
        </Svg>
        <View style={s.plateLegend}>
          {colored.map((x) => (
            <View key={x.key} style={s.plateRow}>
              <View style={[s.plateSwatch, { backgroundColor: x.fill, borderWidth: x.isEmpty ? 1 : 0, borderColor: colors.textSecondary }]} />
              <Text style={[type.caption, s.plateItem, { color: colors.text }]} numberOfLines={2}>
                {sliceName(x)} · {x.platePct}%{x.cm2 != null ? ` (${x.cm2} cm²)` : ''}
              </Text>
            </View>
          ))}
        </View>
      </View>
      <Text style={[type.caption, { color: colors.textSecondary, marginTop: space.sm }]}>{norm.note}</Text>
    </View>
  );
};

const s = StyleSheet.create({
  title: { ...type.footnote, fontWeight: '700' },
  note: { ...type.caption, marginTop: 6 },
  bars: { flexDirection: 'row', alignItems: 'flex-end', marginTop: 10 },
  barCol: { flex: 1, alignItems: 'center', justifyContent: 'flex-end' },
  bar: { width: '60%', maxWidth: 14, borderRadius: 3 },
  barNone: { fontSize: 12 },
  barLabel: { ...type.caption, marginTop: 4, height: 16 },
  goalLine: { position: 'absolute', left: 0, right: 0, height: 1 },
  pieRow: { flexDirection: 'row', alignItems: 'center', marginTop: 10 },
  legend: { ...type.footnote, marginVertical: 2, fontWeight: '600' },
  plateHead: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'baseline', flexWrap: 'wrap', gap: space.xs },
  plateLegend: { marginLeft: space.md, flex: 1, gap: space.xs },
  plateRow: { flexDirection: 'row', alignItems: 'center', gap: space.sm },
  plateSwatch: { width: 10, height: 10, borderRadius: 5 },
  plateItem: { flex: 1, fontVariant: ['tabular-nums'] },
});
