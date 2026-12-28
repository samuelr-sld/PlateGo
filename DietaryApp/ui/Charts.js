import React from 'react';
import { StyleSheet, Text, View } from 'react-native';
import Svg, { Circle, Path } from 'react-native-svg';
import { chartTickLabels, niceAxisMax } from '../domain/analytics';
import { normalizePlateArea } from '../domain/plates';
import { fmt } from './glass';
import { nutrition, plateSlices, space, type, useTheme } from './theme';

// Renders chartData() results from domain/analytics.js as-is: no value here is computed or invented.
// A bucket with nothing logged (value null) shows '·', never a zero-height bar.
const LABEL = { calories: 'Calories', protein: 'Protein', carbs: 'Carbs', fat: 'Fat' };
export const MACRO_COLOR = { carbs: nutrition.carbs, protein: nutrition.protein, fat: nutrition.fat };
const day = (k, opts) => new Date(`${k}T00:00:00Z`).toLocaleDateString('en-US', { timeZone: 'UTC', ...opts });

// shortcut: line requests are drawn as bars (same points, same engine); add a line renderer if trends need it.
export const Bars = ({ chart, title }) => {
  const { colors } = useTheme();
  const H = 120;
  const max = niceAxisMax(chart.points.map((p) => p.value), chart.goal);
  const ticks = chartTickLabels(chart.points, chart.groupBy);
  const n = chart.points.length;
  const dense = n > 20;
  const goalBottom = chart.goal != null ? Math.min(H, Math.max(0, (chart.goal / max) * H)) : null;

  return (
    <View>
      {title && <Text style={[s.title, { color: colors.text }]}>{title}</Text>}
      <View style={s.axisRow}>
        <Text style={[s.axisText, { color: colors.textMuted }]}>{fmt(max)} {chart.unit}</Text>
        {chart.goal != null && (
          <Text style={[s.axisText, { color: colors.accentText, fontWeight: '700' }]}>
            Goal {fmt(chart.goal)} {chart.unit}
          </Text>
        )}
      </View>
      <View style={[s.plot, { height: H, borderBottomColor: colors.border }]}>
        <View pointerEvents="none" style={[s.gridLine, { top: 0, borderTopColor: colors.border }]} />
        <View pointerEvents="none" style={[s.gridLine, { top: H / 2, borderTopColor: colors.border }]} />
        {goalBottom != null && (
          <View pointerEvents="none" style={[s.goalLine, { borderTopColor: colors.accentText, bottom: goalBottom }]} />
        )}
        <View style={s.bars}>
          {chart.points.map((p) => (
            <View
              key={p.key}
              style={[s.barCol, { height: H }]}
              accessibilityLabel={`${p.key}: ${p.value == null ? 'nothing logged' : `${p.lowerBound ? 'at least ' : ''}${fmt(p.value)} ${chart.unit}`}`}
            >
              {p.value == null
                ? <Text style={[s.barNone, { color: colors.textMuted }]}>·</Text>
                : (
                  <View
                    style={[
                      s.bar,
                      {
                        width: dense ? '72%' : '62%',
                        maxWidth: dense ? 8 : 16,
                        borderRadius: dense ? 2 : 4,
                        backgroundColor: colors.primary,
                        height: Math.max((p.value / max) * H, 2),
                        opacity: p.lowerBound ? 0.45 : 1,
                      },
                    ]}
                  />
                )}
            </View>
          ))}
        </View>
      </View>
      <View style={s.xAxis}>
        {ticks.map((label, i) => {
          if (!label) return null;
          if (n > 1 && i === 0) {
            return (
              <Text key={chart.points[i].key} style={[s.tickLabel, s.tickFirst, { color: colors.textSecondary }]} numberOfLines={1}>
                {label}
              </Text>
            );
          }
          if (n > 1 && i === n - 1) {
            return (
              <Text key={chart.points[i].key} style={[s.tickLabel, s.tickLast, { color: colors.textSecondary }]} numberOfLines={1}>
                {label}
              </Text>
            );
          }
          return (
            <Text
              key={chart.points[i].key}
              style={[
                s.tickLabel,
                {
                  color: colors.textSecondary,
                  left: `${((i + 0.5) / Math.max(n, 1)) * 100}%`,
                  width: 40,
                  marginLeft: -20,
                  textAlign: 'center',
                },
              ]}
              numberOfLines={1}
            >
              {label}
            </Text>
          );
        })}
      </View>
      <Text style={[s.note, { color: colors.textSecondary }]}>
        {chart.valueKind === 'total' ? 'Daily totals' : `Average per day in each ${chart.groupBy}`} · '·' = nothing logged
        {chart.goal != null ? ` · dashed line = goal ${fmt(chart.goal)} ${chart.unit}` : ''}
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
              <Text style={{ color: MACRO_COLOR[x.key] }}>■ </Text>{LABEL[x.key]} {x.pct}% ({fmt(x.grams)} g)
            </Text>
          ))}
        </View>
      </View>
      <Text style={[s.note, { color: colors.textSecondary }]}>
        Share of energy (4/4/9 kcal per g)
        {chart.excludedMeals > 0 ? ` · ${chart.excludedMeals} ${chart.excludedMeals === 1 ? 'meal' : 'meals'} with unknown macros left out` : ''}
      </Text>
    </View>
  );
};

const range = (c) => (
  c.from === c.to
    ? day(c.from, { month: 'long', day: 'numeric' })
    : `${day(c.from, { month: 'long', day: 'numeric' })} – ${day(c.to, { month: 'long', day: 'numeric' })}`
);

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
  note: { ...type.caption, marginTop: 6, fontVariant: ['tabular-nums'] },
  axisRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'baseline', marginTop: 10, marginBottom: 4 },
  axisText: { ...type.caption, fontVariant: ['tabular-nums'] },
  plot: { position: 'relative', borderBottomWidth: StyleSheet.hairlineWidth, justifyContent: 'flex-end' },
  gridLine: { position: 'absolute', left: 0, right: 0, borderTopWidth: StyleSheet.hairlineWidth, opacity: 0.5 },
  bars: { flexDirection: 'row', alignItems: 'flex-end' },
  barCol: { flex: 1, alignItems: 'center', justifyContent: 'flex-end' },
  bar: { borderRadius: 3 },
  barNone: { fontSize: 12, lineHeight: 14 },
  xAxis: { height: 18, position: 'relative', marginTop: 4 },
  tickLabel: { ...type.caption, position: 'absolute', top: 0, fontVariant: ['tabular-nums'] },
  tickFirst: { left: 0, textAlign: 'left' },
  tickLast: { right: 0, textAlign: 'right' },
  goalLine: { position: 'absolute', left: 0, right: 0, borderTopWidth: 1.5, borderStyle: 'dashed' },
  pieRow: { flexDirection: 'row', alignItems: 'center', marginTop: 10 },
  legend: { ...type.footnote, marginVertical: 2, fontWeight: '600', fontVariant: ['tabular-nums'] },
  plateHead: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'baseline', flexWrap: 'wrap', gap: space.xs },
  plateLegend: { marginLeft: space.md, flex: 1, gap: space.xs },
  plateRow: { flexDirection: 'row', alignItems: 'center', gap: space.sm },
  plateSwatch: { width: 10, height: 10, borderRadius: 5 },
  plateItem: { flex: 1, fontVariant: ['tabular-nums'] },
});
