import React, { useState } from 'react';
import { StyleSheet, Text, TextInput, useWindowDimensions, View } from 'react-native';
import { validateDisplayName } from '../domain/profile';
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
import { intakeTone } from '../domain/homeView';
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

// Hidden, not deleted: flip to true to bring them back.
const SHOW_SYNC_PILL = false;     // header badge: Backed up / scanner connected / offline
const SHOW_SYNC_BANNERS = false;  // "Backup paused" / "N meals waiting to back up": backend sync status, not for the user
const SHOW_DETAILS = false;       // "See details" expandable: micronutrients, saved scale, Insights/Vitamins buttons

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
  syncFailed = false,
  sampleBusy = false,
  showSetupCard = false,
  displayName = null,
  onSaveName,
  onStartSetup,
  onDismissSetup,
  onSync,
  onRetrySync,
  onRetry,
  onOpenPlates,
  onOpenGoals,
  onOpenInsights,
  onOpenMicros,
  onAddMeal,
  onOpenMeal,
  onOpenMealsTab,
  onRefresh,
  onLoadSample,
}) {
  const { colors, nutrition, radius, space, type } = useTheme();
  const [nameInput, setNameInput] = useState('');
  const [nameError, setNameError] = useState(null);
  const [nameBusy, setNameBusy] = useState(false);

  const submitName = async () => {
    const check = validateDisplayName(nameInput);
    if (check.error) { setNameError(check.error); return; }
    setNameError(null);
    setNameBusy(true);
    try {
      await onSaveName?.(check.value);
      setNameInput('');
    } catch (e) {
      setNameError(e?.message?.replace(/^Invalid name: /, '') ?? 'Could not save name.');
    } finally {
      setNameBusy(false);
    }
  };
  const c = overview?.calories ?? { total: null, goal: null, fraction: 0, over: false, lowerBound: false };
  const bal = calorieBalance(c);
  const fiber = fiberRow(meals, today, prefs?.goals?.fiber);
  const micros = microPreview(meals, today);
  const macroMap = Object.fromEntries((overview?.macros ?? []).map((m) => [m.key, m]));

  const { height: screenH } = useWindowDimensions();
  // One dashed "add a meal" card, used both when nothing is logged and below the logged meals.
  const addMealCard = (title, body) => (
    <SpringPress onPress={onAddMeal} accessibilityRole="button" accessibilityLabel={`${title}. ${body}`}>
      <Card variant="dashed">
        <View style={[s.emptyDashed, { gap: space.md }]}>
          <View style={[s.plusBadge, { backgroundColor: colors.surfaceTranslucent, borderColor: colors.border, borderRadius: radius.pill }]}>
            <Icon name="plus" color={colors.textSecondary} size={18} />
          </View>
          <View style={{ flex: 1 }}>
            <Text style={[type.headline, { color: colors.text }]}>{title}</Text>
            <Text style={[type.footnote, { color: colors.textSecondary, marginTop: 2 }]}>{body}</Text>
          </View>
        </View>
      </Card>
    </SpringPress>
  );
  const isOver = bal.hasGoal && bal.over > 0;
  const tone = intakeTone(c.total, c.goal);
  const ringValue = bal.hasGoal
    ? (bal.total == null ? fmt(null) : isOver ? `−${fmt(bal.over)}` : fmt(bal.remaining)) // over the goal reads as a negative remainder
    : fmt(bal.total);
  const ringCaption = bal.hasGoal
    ? (bal.total == null ? `of ${fmt(bal.goal)} calories` : 'Calories remaining')
    : 'Calories logged';

  return (
    <Screen scroll edges={['top', 'left', 'right']} padded tabSafe fullGlow onRefresh={onRefresh}>
      <FadeInUp index={0}>
        <View style={[s.header, { marginBottom: space.md }]}>
          <View style={{ flex: 1 }}>
            <Text style={[type.caption, { color: colors.textMuted, letterSpacing: 0.9 }]} numberOfLines={1}>
              {formatDateEyebrow(today)}
            </Text>
            <Text style={[type.title, { color: colors.text, marginTop: 2 }]} numberOfLines={1} accessibilityRole="header">
              {greeting(new Date().getHours(), displayName)}
            </Text>
          </View>
          {SHOW_SYNC_PILL && sync && (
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
          title="Could not load diary"
          body={error}
          action={onRetry ? { label: 'Retry', onPress: onRetry } : undefined}
        />
      )}

      {link === 'shutting_down' && (
        <Banner
          tone="info"
          title="Scanner is turning off"
          body="Wait 15 seconds before unplugging power. Meals logged by hand still save on this device."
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

      {SHOW_SYNC_BANNERS && syncFailed && conflicts === 0 && link !== 'shutting_down' && (
        <Banner
          tone="warn"
          title="Backup paused"
          body="Could not reach the scanner over Tailscale. Meals stay saved on this device."
          action={onRetrySync ? { label: 'Retry', onPress: onRetrySync } : undefined}
        />
      )}

      {SHOW_SYNC_BANNERS && pending > 0 && conflicts === 0 && !syncFailed && (
        <Banner
          tone="info"
          title={`${pending} meal${pending > 1 ? 's' : ''} waiting to back up`}
          body="Saved on this device until connected."
          action={onRetrySync ? { label: 'Sync now', onPress: onRetrySync } : undefined}
        />
      )}

      {showSetupCard && (
        <View
          style={[
            s.setupCard,
            {
              borderColor: colors.liquid.border,
              borderRadius: radius.lg,
              padding: space.md,
              marginBottom: space.md,
              gap: space.sm,
            },
          ]}
        >
          <View style={s.setupText}>
            <Text style={[type.headline, { color: colors.text }]}>
              {!displayName ? 'What should we call you?' : 'Personalize your targets'}
            </Text>
            <Text style={[type.footnote, { color: colors.textSecondary, marginTop: 2 }]}>
              {!displayName
                ? 'Add a preferred name for your greeting and assistant, or finish full target setup.'
                : 'Set your height, weight, and goal to calculate daily calorie and macro targets.'}
            </Text>
          </View>
          {!displayName && onSaveName && (
            <View style={{ gap: space.xs }}>
              <View style={[s.nameRow, { gap: space.sm }]}>
                <TextInput
                  style={[
                    s.nameInput,
                    {
                      borderColor: colors.liquid.border,
                      backgroundColor: colors.surfaceTranslucent,
                      color: colors.text,
                      borderRadius: radius.md,
                    },
                  ]}
                  value={nameInput}
                  onChangeText={setNameInput}
                  maxLength={30}
                  autoCapitalize="words"
                  placeholder="Preferred name"
                  placeholderTextColor={colors.textMuted}
                  accessibilityLabel="Preferred name"
                />
                <Button compact label={nameBusy ? 'Saving…' : 'Save'} onPress={submitName} disabled={nameBusy} />
              </View>
              {nameError && (
                <Text style={[type.caption, { color: colors.status.error }]} accessibilityRole="alert">{nameError}</Text>
              )}
            </View>
          )}
          <View style={[s.setupActions, { gap: space.sm }]}>
            <Button compact variant={!displayName ? 'secondary' : 'primary'} label="Set up" onPress={onStartSetup} />
            <Press
              onPress={onDismissSetup}
              hitSlop={8}
              accessibilityRole="button"
              accessibilityLabel="Dismiss setup reminder"
              style={s.dismissBtn}
            >
              <Text style={[type.footnote, { color: colors.textSecondary, fontWeight: '600' }]}>Dismiss</Text>
            </Press>
          </View>
        </View>
      )}

      <FadeInUp index={1}>
        {loading ? (
          <LoadingCard />
        ) : (
          <View>
            <View style={[s.heroCenter, { marginTop: Math.round(screenH * 0.1) }]}>
              <Ring fraction={c.fraction} over={isOver} tint={tone.ringColor} size={210} stroke={16} glow={false}>
                <Text style={[type.display, s.ringNum, { color: colors.text }]} numberOfLines={1} adjustsFontSizeToFit>
                  {c.lowerBound && !bal.hasGoal ? '≥ ' : ''}{ringValue}
                </Text>
                <Text style={[type.caption, { color: isOver ? colors.status.warning : colors.textSecondary }]}>
                  {ringCaption}
                </Text>
              </Ring>
              {bal.hasGoal && (
                <Text style={[type.footnote, { color: colors.textSubtle, marginTop: space.sm }]}>
                  Goal {fmt(bal.goal)} kcal
                </Text>
              )}
            </View>

            <View style={[s.macroGrid, { gap: space.xs, marginTop: space.xl }]}>
              {MACRO_META.map(({ key, label }) => {
                const m = macroMap[key] ?? { total: null, goal: null, fraction: 0, over: false, lowerBound: false };
                const val = m.total == null ? '—' : `${m.lowerBound ? '≥ ' : ''}${fmt(m.total)}g`;
                const tgt = m.goal != null ? `${fmt(m.goal)}g` : undefined;
                return (
                  <StatTile
                    key={key}
                    plain
                    label={label}
                    value={val}
                    target={tgt}
                    tint={nutrition[key]}
                    style={{ flex: 0, width: 100 }}
                  />
                );
              })}
            </View>
          </View>
        )}
      </FadeInUp>

      <FadeInUp index={2}>
        <View style={[s.sectionHeader, { marginTop: space.xxl + space.sm, marginBottom: space.sm }]}>
          <Text style={[type.headline, { color: colors.text }]}>Today’s meals</Text>
          <View style={s.headerActions}>
            {recentMeals.length > 4 && onOpenMealsTab && (
              <Press onPress={onOpenMealsTab} hitSlop={{ top: 14, bottom: 14, left: 12, right: 12 }} accessibilityRole="button">
                <Text style={[type.footnote, { color: colors.accentText, fontWeight: '700' }]}>See all</Text>
              </Press>
            )}
          </View>
        </View>

        {loading ? (
          <LoadingCard />
        ) : recentMeals.length === 0 ? (
          <View style={{ gap: space.xs }}>
            {addMealCard('Nothing logged yet', 'Tap to log today’s first meal or weigh on your plate.')}
            {meals.length === 0 && onLoadSample && (
              <Button
                variant="ghost"
                label={sampleBusy ? 'Loading sample…' : 'Load sample meals'}
                onPress={onLoadSample}
              />
            )}
          </View>
        ) : (
          <>
            {recentMeals.slice(0, 4).map((m) => (
              <MealRow key={m.id} meal={m} onPress={() => onOpenMeal?.(m.id)} />
            ))}
            {addMealCard('Add another meal', 'Tap to log what you ate.')}
          </>
        )}
      </FadeInUp>

      {SHOW_DETAILS && (<FadeInUp index={3} style={{ marginTop: space.md }}>
        <Expandable title="See details" subtitle="Vitamins, insights & saved scale">
          <View style={{ gap: space.sm }}>
            <View style={s.cardHeader}>
              <Text style={[type.footnote, { color: colors.textSecondary, fontWeight: '700' }]}>
                MICRONUTRIENT SNAPSHOT
              </Text>
              {onOpenMicros && (
                <Press onPress={onOpenMicros} hitSlop={{ top: 14, bottom: 14, left: 12, right: 12 }} accessibilityRole="button">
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
      </FadeInUp>)}
    </Screen>
  );
}

const s = StyleSheet.create({
  header: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  heroRow: { flexDirection: 'row', alignItems: 'center' },
  heroCenter: { alignItems: 'center' },
  ringNum: { fontSize: 46, lineHeight: 50, maxWidth: 150, textAlign: 'center' },
  heroStatRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'baseline' },
  macroGrid: { flexDirection: 'row', justifyContent: 'center' },
  sectionHeader: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  headerActions: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  emptyDashed: { flexDirection: 'row', alignItems: 'center' },
  plusBadge: { width: 40, height: 40, borderWidth: 1, alignItems: 'center', justifyContent: 'center' },
  cardHeader: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  microGrid: { flexDirection: 'row', flexWrap: 'wrap' },
  microItem: { width: '48%', flexGrow: 1, borderWidth: 1, borderRadius: 10, paddingHorizontal: 10, paddingVertical: 8 },
  detailBtns: { flexDirection: 'row' },
  setupCard: { backgroundColor: 'transparent', borderWidth: StyleSheet.hairlineWidth, borderCurve: 'continuous' },
  setupText: {},
  setupActions: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  nameRow: { flexDirection: 'row', alignItems: 'center' },
  nameInput: { flex: 1, minHeight: 48, borderWidth: 1, paddingHorizontal: 12, paddingVertical: 8, fontSize: 16 },
  dismissBtn: { minHeight: 44, paddingHorizontal: 12, justifyContent: 'center' },
});
