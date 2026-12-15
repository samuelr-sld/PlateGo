import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import AsyncStorage from '@react-native-async-storage/async-storage';
import {
  StyleSheet, Text, View, SectionList,
  StatusBar, Modal, AppState
} from 'react-native';
import { summarize } from './domain/analytics';
import { localDayKey } from './domain/meal';
import { DEFAULT_PREFERENCES } from './domain/preferences';
import { openMealRepository } from './data/db';
import { startAutoSync } from './data/sync';
import { createScanClient, parseScannerSettings, SCANNER_SETTINGS_KEY, startScanPolling } from './data/scanClient';
import MealForm from './ui/MealForm';
import MealDetails from './ui/MealDetails';
import NutritionDashboard from './ui/NutritionDashboard';
import PreferencesForm from './ui/PreferencesForm';
import AssistantScreen from './ui/AssistantScreen';
import PlatesScreen from './ui/PlatesScreen';
import MicronutrientsScreen from './ui/MicronutrientsScreen';
import { SafeAreaProvider, useSafeAreaInsets } from 'react-native-safe-area-context';
import { Backdrop, Banner, Button, DOCK_HEIGHT, Dock, DockButton, EmptyState, LoadingCard, StatusPill, cap } from './ui/glass';
import { MealCard, ScaleCard, TodayCard } from './ui/HomeParts';
import { color, space, type } from './ui/theme';
import { mealTag, syncPill, todayOverview } from './domain/homeView';

export default function App() {
  return <SafeAreaProvider><Home /></SafeAreaProvider>;
}

function Home() {
  const insets = useSafeAreaInsets();
  const [scaleLink, setScaleLink] = useState('checking'); // 'unpaired' | 'offline' | 'online': last scan poll result, display only
  const [scannerCfg, setScannerCfg] = useState(null);
  const [repo, setRepo] = useState(null);
  const [localMeals, setLocalMeals] = useState([]); // canonical meals from SQLite (the editable diary)
  const [undatedMeals, setUndatedMeals] = useState([]);
  const [conflicts, setConflicts] = useState([]);
  const [prefs, setPrefs] = useState({ ...DEFAULT_PREFERENCES, rev: 0 });
  const [prefsOpen, setPrefsOpen] = useState(false);
  const [microsOpen, setMicrosOpen] = useState(false);
  const [mealMicrosOpen, setMealMicrosOpen] = useState(false);
  const [assistantOpen, setAssistantOpen] = useState(false);
  const [platesOpen, setPlatesOpen] = useState(false);
  const [unsyncedIds, setUnsyncedIds] = useState(new Set());
  const [localLoaded, setLocalLoaded] = useState(false);
  const [boundUid, setBoundUid] = useState(null); // local owner id the repository is scoped to
  const [syncStatus, setSyncStatus] = useState(null);
  const [today, setToday] = useState(() => localDayKey(Date.now()));
  const [formMeal, setFormMeal] = useState(undefined); // undefined = closed, null = new meal, meal = edit
  const [selectedLocalId, setSelectedLocalId] = useState(null);
  const [scan, setScan] = useState(null); // { scan, client }: a load-cell scan from the scanner awaiting review
  const modalBusy = useRef(false);
  const [dbError, setDbError] = useState(null);

  const [weeklyModalVisible, setWeeklyModalVisible] = useState(false);
  const [dockHeight, setDockHeight] = useState(DOCK_HEIGHT);

  const formatTimeOnly = (timestamp) => {
    const parsed = timestamp ? new Date(timestamp) : new Date();
    const date = isNaN(parsed.getTime()) ? new Date() : parsed;
    return date.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit', hour12: true });
  };

  // Unknown nutrition renders as a dash, never as 0.
  const fmt = (v) => (v == null ? '—' : v);

  // Local SQLite repository: canonical meals, always available offline.
  useEffect(() => {
    let cancelled = false;
    openMealRepository()
      .then((r) => !cancelled && setRepo(r))
      .catch((error) => {
        console.error('Local database error:', error.message);
        if (!cancelled) setDbError(error.message);
      });
    return () => { cancelled = true; };
  }, []);

  // Load independent scanner settings (separate from AI assistant gateway settings).
  useEffect(() => {
    AsyncStorage.getItem(SCANNER_SETTINGS_KEY)
      .then((raw) => setScannerCfg(parseScannerSettings(raw)))
      .catch(() => setScannerCfg(null));
  }, []);

  // Reuse prior owner id (so existing meals stay visible) or generate a fresh local owner id once, then migrate.
  useEffect(() => {
    if (!repo) return;
    let cancelled = false;
    setBoundUid(null);
    repo.ensureLocalIdentity()
      .then((res) => !cancelled && setBoundUid(res.uid))
      .catch((error) => {
        console.error('Local identity error:', error.message);
        if (!cancelled) setDbError(error.message);
      });
    return () => { cancelled = true; };
  }, [repo]);

  useEffect(() => {
    if (!repo) return;
    let cancelled = false;
    const load = () => Promise.all([repo.listMeals(), repo.listUndated(), repo.listConflicts(), repo.listOutbox(), repo.getPreferences()])
      .then(([list, undated, open, outbox, p]) => {
        if (cancelled) return;
        setPrefs(p);
        setLocalMeals(list);
        setUndatedMeals(undated);
        setConflicts(open);
        setUnsyncedIds(new Set(outbox.map((o) => o.meal_id)));
        setLocalLoaded(true);
      })
      .catch((error) => !cancelled && setDbError(error.message));
    const unsubscribe = repo.onChange(load);
    load();
    return () => { cancelled = true; unsubscribe(); };
  }, [repo]);

  // Meal backup sync runs against the configured scanner/testbench server whenever paired.
  useEffect(() => {
    if (!repo || !boundUid || !scannerCfg?.baseUrl || !scannerCfg?.token) return undefined;
    const sync = startAutoSync({
      repo,
      baseUrl: scannerCfg.baseUrl,
      token: scannerCfg.token,
      uid: boundUid,
      onStatus: setSyncStatus,
    });
    return () => { sync.stop(); setSyncStatus(null); };
  }, [repo, boundUid, scannerCfg]);

  const getScanClient = useCallback(async () => {
    const cfg = parseScannerSettings(await AsyncStorage.getItem(SCANNER_SETTINGS_KEY));
    if (!cfg) return null;
    return createScanClient({ baseUrl: cfg.baseUrl, token: cfg.token });
  }, []);

  // Load-cell scans from the laptop: poll the pending-scan API (same Wi-Fi address and token as the AI assistant settings).
  // A scan opens the review form only when no other screen is open; saving still goes through the SQLite repository.
  modalBusy.current = formMeal !== undefined || !!selectedLocalId || !!scan || assistantOpen || prefsOpen || platesOpen;
  useEffect(() => {
    if (!repo) return;
    return startScanPolling({
      canShow: () => !modalBusy.current,
      onScan: (found, client) => setScan({ scan: found, client }),
      getClient: async () => {
        const client = await getScanClient();
        if (!client) { setScaleLink('unpaired'); return null; }
        // Only observes the poll result for the Home indicator; polling and acknowledge behave as before.
        return { ...client, latest: () => client.latest().then((r) => { setScaleLink('online'); return r; }, (e) => { setScaleLink('offline'); throw e; }) };
      },
    });
  }, [repo]);

  // Calendar-day rollover: re-key "today" at local midnight and whenever the app returns to the foreground.
  useEffect(() => {
    let timer;
    const refresh = () => {
      setToday(localDayKey(Date.now()));
      const next = new Date();
      next.setHours(24, 0, 1, 0);
      clearTimeout(timer);
      timer = setTimeout(refresh, next.getTime() - Date.now());
    };
    refresh();
    const sub = AppState.addEventListener('change', (state) => state === 'active' && refresh());
    return () => { clearTimeout(timer); sub.remove(); };
  }, []);

  // Canonical meals rendered in the existing card shape (display only; legacy docs stay separate).
  const toListItem = (m) => ({
    id: `local-${m.id}`,
    localId: m.id,
    category: m.category,
    foods: m.items.map((i) => i.name).join(', '),
    timestamp: m.loggedAt,
    totalCalories: m.totals.calories,
    totalProtein: m.totals.protein,
    totalCarbs: m.totals.carbs,
    totalFat: m.totals.fat,
  });

  const conflictByMeal = useMemo(() => new Map(conflicts.map((c) => [c.mealId, c])), [conflicts]);

  // Diary: canonical days (with daily totals), then undated meals.
  const sections = useMemo(() => {
    const byDay = new Map();
    localMeals.forEach((m) => byDay.set(m.dayKey, [...(byDay.get(m.dayKey) ?? []), m]));
    const days = [...byDay.keys()].sort().reverse().map((dayKey) => {
      const d = new Date(`${dayKey}T00:00:00`);
      const label = dayKey === today ? 'Today'
        : d.toLocaleDateString('en-US', { month: 'long', day: 'numeric', ...(d.getFullYear() !== new Date().getFullYear() && { year: 'numeric' }) });
      return { title: label, summary: summarize(byDay.get(dayKey), { from: dayKey, to: dayKey, today }), data: byDay.get(dayKey).map(toListItem) };
    });
    return [
      ...days,
      ...(undatedMeals.length ? [{ title: 'Undated meals', data: undatedMeals.map(toListItem) }] : []),
    ];
  }, [localMeals, undatedMeals, today]);

  const allLocal = useMemo(() => [...localMeals, ...undatedMeals], [localMeals, undatedMeals]);
  const selectedLocal = allLocal.find((m) => m.id === selectedLocalId) ?? null;

  const isSample = (m) => m.source.kind === 'sample';

  // Demo-only: clearly labeled on-device samples (SQLite only; source kind 'sample' never enters the outbox).
  const loadSampleMeals = async () => {
    const H = 3600000;
    const food = (name, grams, calories, protein, carbs, fat) => ({ name: `SAMPLE ${name}`, grams, per100g: { calories, protein, carbs, fat } });
    const samples = [
      ['breakfast', 0, 20, food('oatmeal', 250, 70, 2.5, 12, 1.5)],
      ['lunch', 0, 6, food('chicken rice', 350, 160, 9, 20, 4)],
      ['dinner', 1, 18, food('grilled fish & veg', 300, 110, 14, 6, 3)],
    ];
    try {
      for (const [category, daysAgo, hoursAgo, item] of samples) {
        await repo.createMeal({ loggedAt: Date.now() - (daysAgo * 24 + hoursAgo) * H, category, items: [item], source: { kind: 'sample' } });
      }
    } catch (error) {
      setDbError(error.message);
    }
  };

  const clearSampleMeals = async () => {
    try {
      for (const m of allLocal.filter(isSample)) await repo.deleteMeal(m.id, m.revision.rev);
    } catch (error) {
      setDbError(error.message);
    }
  };

  // List items: open editable details for the canonical SQLite meal.
  const openMealDetails = (item) => {
    if (item.localId) setSelectedLocalId(item.localId);
  };

  const pill = syncPill({ paired: !!(scannerCfg?.baseUrl && scannerCfg?.token), conflicts: conflicts.length, unsynced: unsyncedIds.size, status: syncStatus });
  const localById = useMemo(() => new Map(allLocal.map((m) => [m.id, m])), [allLocal]);
  // Today's totals come straight from the analytics engine over the SQLite diary (unknown stays null).
  const overview = useMemo(
    () => todayOverview(summarize(allLocal, { from: today, to: today, today, averageBasis: prefs.averageBasis, goals: prefs.goals })),
    [allLocal, today, prefs]
  );
  const dateLabel = new Date(`${today}T00:00:00`).toLocaleDateString('en-US', { weekday: 'long', month: 'long', day: 'numeric' });

  const openFirstConflict = () => {
    const m = localById.get(conflicts[0]?.mealId);
    if (m) openMealDetails(toListItem(m));
  };

  // Display model for one list item: canonical meals carry their estimate/corrected tag.
  const cardOf = (item) => ({
    ...item,
    title: cap(item.category),
    foods: item.foods,
    tag: mealTag(localById.get(item.localId)),
    sync: conflictByMeal.has(item.localId) ? 'conflict' : unsyncedIds.has(item.localId) ? 'pending' : null,
    time: item.timestamp == null ? 'Undated' : formatTimeOnly(item.timestamp),
  });

  const dockClearance = Math.max(dockHeight, DOCK_HEIGHT) + Math.max(insets.bottom, space.md) + space.xl;

  return (
    <Backdrop>
      <StatusBar barStyle="dark-content" />

      <SectionList
        sections={dbError || !localLoaded ? [] : sections}
        keyExtractor={(item) => item.id}
        stickySectionHeadersEnabled={false}
        contentInsetAdjustmentBehavior="never"
        contentContainerStyle={{ paddingTop: insets.top + space.md, paddingHorizontal: space.lg, paddingBottom: dockClearance }}
        scrollIndicatorInsets={{ bottom: dockClearance }}
        ListHeaderComponent={(
          <View>
            <View style={styles.header}>
              <View style={{ flex: 1 }}>
                <Text style={[type.title, { color: color.ink }]} accessibilityRole="header">Today</Text>
                <Text style={[type.footnote, { color: color.inkMuted }]}>{dateLabel}</Text>
              </View>
              {pill && <StatusPill tone={pill.tone} label={pill.label} onPress={conflicts.length ? openFirstConflict : undefined} />}
            </View>

            {dbError ? null : !localLoaded ? <LoadingCard /> : (
              <TodayCard overview={overview} onSetGoals={() => { setPrefsOpen(true); setWeeklyModalVisible(true); }} />
            )}
            {repo && <ScaleCard link={scaleLink} onManagePlates={() => setPlatesOpen(true)} />}
          </View>
        )}
        ListEmptyComponent={dbError ? (
          <Banner tone="danger" title="Meals can’t be opened" body="Local meal storage failed to open. Restart the app to try again." />
        ) : !localLoaded ? null : (
          <EmptyState
            title="No meals yet"
            body="Place a plate on your scale, or log a meal by hand."
            action={repo ? { label: 'Log a meal', onPress: () => setFormMeal(null) } : undefined}
            secondary={repo ? { label: 'Load sample data (this phone only)', onPress: loadSampleMeals } : undefined}
          />
        )}
        ListFooterComponent={allLocal.some(isSample) ? <Button variant="danger" label="Clear sample demo data" onPress={clearSampleMeals} /> : null}
        renderSectionHeader={({ section: { title, summary } }) => (
          <View style={styles.sectionHeader}>
            <Text style={[type.headline, { color: color.ink }]} accessibilityRole="header">{title}</Text>
            {summary && (
              <Text style={[type.caption, { color: color.inkMuted, marginTop: 2 }]}>
                {summary.completeness.incompleteMeals.length ? 'At least ' : ''}{fmt(summary.nutrients.calories.total)} kcal · P {fmt(summary.nutrients.protein.total)} g · C {fmt(summary.nutrients.carbs.total)} g · F {fmt(summary.nutrients.fat.total)} g
                {summary.completeness.incompleteMeals.length ? ' · some values unknown' : ''}
              </Text>
            )}
          </View>
        )}
        renderItem={({ item }) => <MealCard meal={cardOf(item)} onPress={() => openMealDetails(item)} />}
      />

      <Dock
        bottom={insets.bottom}
        onLayout={(e) => {
          const h = Math.ceil(e.nativeEvent.layout.height);
          if (h > 0 && h !== dockHeight) setDockHeight(h);
        }}
      >
        {repo && <DockButton label="Assistant" icon="chat" onPress={() => setAssistantOpen(true)} />}
        {repo && <DockButton primary label="Log meal" icon="plus" onPress={() => setFormMeal(null)} />}
        <DockButton label="Insights" icon="chart" onPress={() => setWeeklyModalVisible(true)} />
      </Dock>

      {/* MODAL 1: NUTRITION INSIGHTS — dashboard, goals/preferences, and vitamins & minerals share one modal (iOS cannot stack two) */}
      <Modal
        visible={weeklyModalVisible}
        animationType="slide"
        presentationStyle="pageSheet"
        onRequestClose={() => (prefsOpen ? setPrefsOpen(false) : microsOpen ? setMicrosOpen(false) : setWeeklyModalVisible(false))}
      >
        {prefsOpen && repo ? (
          <PreferencesForm key={prefs.rev} repo={repo} prefs={prefs} onClose={() => setPrefsOpen(false)} />
        ) : microsOpen ? (
          <MicronutrientsScreen meals={allLocal} today={today} onClose={() => setMicrosOpen(false)} />
        ) : (
          <NutritionDashboard
            meals={allLocal}
            prefs={prefs}
            today={today}
            onEditPreferences={() => setPrefsOpen(true)}
            onOpenMicronutrients={() => setMicrosOpen(true)}
            onClose={() => { setMicrosOpen(false); setPrefsOpen(false); setWeeklyModalVisible(false); }}
          />
        )}
      </Modal>

      {/* MODAL 3: DIARY MEAL (SQLite) */}
      <Modal
        visible={!!selectedLocal || formMeal !== undefined || !!scan}
        animationType="slide"
        presentationStyle="pageSheet"
        onRequestClose={() => (formMeal !== undefined ? setFormMeal(undefined) : scan ? setScan(null) : mealMicrosOpen ? setMealMicrosOpen(false) : setSelectedLocalId(null))}
      >
        {formMeal !== undefined && repo ? (
          <MealForm key={formMeal?.id ?? 'new'} repo={repo} meal={formMeal} onClose={() => setFormMeal(undefined)} />
        ) : scan && repo ? (
          <MealForm
            key={scan.scan.scan_id} repo={repo} meal={null} scan={scan.scan} scanClient={scan.client} onClose={() => setScan(null)}
            onScanDone={(outcome) => scan.client.acknowledge(scan.scan.scan_id, outcome).catch(() => {})}
          />
        ) : selectedLocal && mealMicrosOpen ? (
          <MicronutrientsScreen meal={selectedLocal} onClose={() => setMealMicrosOpen(false)} />
        ) : selectedLocal ? (
          <MealDetails
            repo={repo}
            meal={selectedLocal}
            conflict={conflictByMeal.get(selectedLocal.id) ?? null}
            pending={unsyncedIds.has(selectedLocal.id)}
            onEdit={() => { setMealMicrosOpen(false); setFormMeal(selectedLocal); }}
            onOpenMicronutrients={() => setMealMicrosOpen(true)}
            onClose={() => { setMealMicrosOpen(false); setSelectedLocalId(null); }}
          />
        ) : null}
      </Modal>

      {/* MODAL 4: NUTRITION ASSISTANT — keyed by identity so a sign-in switch reloads that user's conversation */}
      <Modal visible={assistantOpen && !!repo} animationType="slide" presentationStyle="pageSheet" onRequestClose={() => setAssistantOpen(false)}>
        {repo && <AssistantScreen key={boundUid ?? 'local'} repo={repo} today={today} onClose={() => setAssistantOpen(false)} />}
      </Modal>

      {/* MODAL 5: SAVED PLATES & REGISTRATION */}
      <Modal visible={platesOpen} animationType="slide" presentationStyle="pageSheet" onRequestClose={() => setPlatesOpen(false)}>
        {platesOpen && <PlatesScreen getClient={getScanClient} onSettingsChanged={setScannerCfg} onClose={() => setPlatesOpen(false)} />}
      </Modal>

    </Backdrop>
  );
}

const styles = StyleSheet.create({
  header: { flexDirection: 'row', alignItems: 'center', gap: 12, marginBottom: 16 },
  sectionHeader: { marginTop: 20, marginBottom: 12, paddingHorizontal: 4 },
});