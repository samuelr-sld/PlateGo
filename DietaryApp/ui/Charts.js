import React from 'react';
import { StyleSheet, Text, View } from 'react-native';
import Svg, { Circle, Path } from 'react-native-svg';
import { normalizePlateArea } from '../domain/plates';
import { color, space, type } from './theme';

// Renders chartData() results from domain/analytics.js as-is: no value here is computed or invented.
// A bucket with nothing logged (value null) shows '·', never a zero-height bar.
const LABEL = { calories: 'Calories', protein: 'Protein', carbs: 'Carbs', fat: 'Fat' };
export const MACRO_COLOR = { carbs: '#2563eb', protein: '#16a34a', fat: '#d97706' };
const day = (k, opts) => new Date(`${k}T00:00:00Z`).toLocaleDateString('en-US', { timeZone: 'UTC', ...opts });

const tick = (chart, p, i) => {
  if (chart.groupBy === 'month') return day(p.key, { month: 'short' });
  if (chart.groupBy === 'week') return day(p.key, { month: 'numeric', day: 'numeric' });
  if (chart.points.length <= 10) return day(p.key, { weekday: 'narrow' });
  return i % 5 === 0 ? Number(p.key.slice(8)) : ' ';
};

// shortcut: line requests are drawn as bars (same points, same engine); add a line renderer if trends need it.
export const Bars = ({ chart, title }) => {
  const H = 80;
  const max = Math.max(1, chart.goal ?? 0, ...chart.points.map((p) => p.value ?? 0));
  return (
    <View>
      {title && <Text style={s.title}>{title}</Text>}
      <View style={[s.bars, { height: H + 16 }]}>
        {chart.goal != null && <View style={[s.goalLine, { bottom: 16 + (chart.goal / max) * H }]} />}
        {chart.points.map((p, i) => (
          <View key={p.key} style={s.barCol} accessibilityLabel={`${p.key}: ${p.value == null ? 'nothing logged' : `${p.lowerBound ? 'at least ' : ''}${p.value} ${chart.unit}`}`}>
            {p.value == null
              ? <Text style={s.barNone}>·</Text>
              : <View style={[s.bar, { height: Math.max((p.value / max) * H, 2), opacity: p.lowerBound ? 0.45 : 1 }]} />}
            <Text style={s.barLabel}>{tick(chart, p, i)}</Text>
          </View>
        ))}
      </View>
      <Text style={s.note}>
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
  if (!chart.slices) return <Text style={s.note}>Not enough meals with known carbs, protein and fat for an energy split.</Text>;
  const shown = chart.slices.filter((x) => x.pct > 0);
  let a = -Math.PI / 2;
  return (
    <View>
      {title && <Text style={s.title}>{title}</Text>}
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
            <Text key={x.key} style={s.legend}>
              <Text style={{ color: MACRO_COLOR[x.key] }}>■ </Text>{LABEL[x.key]} {x.pct}% ({x.grams} g)
            </Text>
          ))}
        </View>
      </View>
      <Text style={s.note}>
        Share of energy (4/4/9 kcal per g){chart.excludedMeals > 0 ? ` · ${chart.excludedMeals} meal(s) with unknown macros left out` : ''}
      </Text>
    </View>
  );
};

const range = (c) => (c.from === c.to ? c.from : `${day(c.from, { month: 'short', day: 'numeric' })} – ${day(c.to, { month: 'short', day: 'numeric' })}`);

export const ChartView = ({ chart }) => (chart.type === 'pie'
  ? <Pie chart={chart} title={`Macronutrient energy split · ${range(chart)}`} />
  : <Bars chart={chart} title={`${LABEL[chart.metric]} (${chart.unit}) · ${range(chart)}`} />);

const PLATE_COLORS = ['#065F46', '#1D4ED8', '#92400E', '#6D28D9', '#0F766E', '#B45309'];
const PR = 56;
const plateArc = (a0, a1) => {
  const pt = (a) => `${PR + PR * Math.cos(a)},${PR + PR * Math.sin(a)}`;
  return `M${PR},${PR} L${pt(a0)} A${PR},${PR} 0 ${a1 - a0 > Math.PI ? 1 : 0} 1 ${pt(a1)} Z`;
};

// Plate area pie chart from /api/scans `area`: draws backend slice percentages/cm² verbatim and shows the non-weight note.
export const PlateAreaPie = ({ area, title = 'Plate coverage' }) => {
  const norm = normalizePlateArea(area);
  if (!norm) return null;
  const shown = norm.slices.filter((x) => x.platePct > 0);
  const colorOf = (x, idx) => (x.isEmpty ? color.track : PLATE_COLORS[idx % PLATE_COLORS.length]);
  const sliceName = (x) => (x.isEmpty ? 'Empty plate' : x.label);
  const sliceText = (x) => `${sliceName(x)} ${x.platePct}%${x.cm2 != null ? ` (${x.cm2} cm²)` : ''}`;
  let a = -Math.PI / 2;
  let foodColorIdx = 0;
  const colored = norm.slices.map((x) => ({ ...x, fill: x.isEmpty ? color.track : colorOf(x, foodColorIdx++) }));
  const shownColored = colored.filter((x) => x.platePct > 0);

  return (
    <View>
      <View style={s.plateHead}>
        <Text style={[type.footnote, { color: color.ink, fontWeight: '700' }]}>{title}</Text>
        {norm.plateCm2 != null && (
          <Text style={[type.caption, { color: color.inkMuted, fontVariant: ['tabular-nums'] }]}>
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
              <View style={[s.plateSwatch, { backgroundColor: x.fill, borderWidth: x.isEmpty ? 1 : 0, borderColor: color.inkMuted }]} />
              <Text style={[type.caption, s.plateItem]} numberOfLines={2}>
                {sliceName(x)} · {x.platePct}%{x.cm2 != null ? ` (${x.cm2} cm²)` : ''}
              </Text>
            </View>
          ))}
        </View>
      </View>
      <Text style={[type.caption, { color: color.inkMuted, marginTop: space.sm }]}>{norm.note}</Text>
    </View>
  );
};

const s = StyleSheet.create({
  title: { fontSize: 11, fontWeight: '800', color: '#1e293b', letterSpacing: 0.3 },
  note: { fontSize: 10, color: '#64748b', marginTop: 6, fontStyle: 'italic' },
  bars: { flexDirection: 'row', alignItems: 'flex-end', marginTop: 10 },
  barCol: { flex: 1, alignItems: 'center', justifyContent: 'flex-end' },
  bar: { width: '60%', maxWidth: 14, backgroundColor: '#10b981', borderRadius: 3 },
  barNone: { fontSize: 12, color: '#475569' },
  barLabel: { fontSize: 9, color: '#64748b', marginTop: 4, fontWeight: '600', height: 12 },
  goalLine: { position: 'absolute', left: 0, right: 0, height: 1, backgroundColor: '#dc2626' },
  pieRow: { flexDirection: 'row', alignItems: 'center', marginTop: 10 },
  legend: { fontSize: 12, color: '#1e293b', marginVertical: 2, fontWeight: '600' },
  plateHead: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'baseline', flexWrap: 'wrap', gap: space.xs },
  plateLegend: { marginLeft: space.md, flex: 1, gap: space.xs },
  plateRow: { flexDirection: 'row', alignItems: 'center', gap: space.sm },
  plateSwatch: { width: 10, height: 10, borderRadius: 5 },
  plateItem: { flex: 1, color: color.ink, fontVariant: ['tabular-nums'] },
});
