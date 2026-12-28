import AsyncStorage from '@react-native-async-storage/async-storage';
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AppState, BackHandler, Modal, StatusBar, View } from 'react-native';
import { SafeAreaProvider, useSafeAreaInsets } from 'react-native-safe-area-context';
import { openMealRepository } from './data/db';
import { createScanClient, parseScannerSettings, SCANNER_SETTINGS_KEY, startScanPolling } from './data/scanClient';
import { startAutoSync } from './data/sync';
import { seedTodayOnce } from './data/devSeedToday';
import { summarize } from './domain/analytics';
import { mealTag, syncPill, todayOverview } from './domain/homeView';
import { localDayKey } from './domain/meal';
import { mealMicroSummary } from './domain/micronutrients';
import { DEFAULT_PREFERENCES } from './domain/preferences';
import { DEFAULT_PROFILE, shouldOfferSetupBanner, shouldShowOnboarding } from './domain/profile';
import AssistantScreen from './ui/AssistantScreen';
import DashboardScreen from './ui/DashboardScreen';
import MealDetails from './ui/MealDetails';
import MealForm from './ui/MealForm';
import MealsScreen from './ui/MealsScreen';
import MicronutrientsScreen from './ui/MicronutrientsScreen';
import NutritionDashboard from './ui/NutritionDashboard';
import OnboardingScreen from './ui/OnboardingScreen';
import PlatesScreen from './ui/PlatesScreen';
import PreferencesForm from './ui/PreferencesForm';
import { LoadingCard, TabBar, cap } from './ui/components';
import { resolveBackAction, TABS } from './ui/navLogic';
import { ThemeProvider, useTheme } from './ui/theme';

// A Modal's content turns null the moment its state clears, which paints an empty white sheet while it slides out.
// Keep rendering the last content until the dismiss animation is over.
const HoldWhileClosing = ({ children }) => {
  const last = useRef(null);
  if (children) last.current = children;
  return last.current;
};

export default function App() {
  return (
    <SafeAreaProvider>
      <ThemeProvider>
        <Home />
      </ThemeProvider>
    </SafeAreaProvider>
  );
}

const formatTimeOnly = (timestamp) => {
  const parsed = timestamp ? new Date(timestamp) : new Date();
  const date = Number.isNaN(parsed.getTime()) ? new Date() : parsed;
  return date.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit', hour12: true });
};

function Home() {
  const insets = useSafeAreaInsets();
  const { colors, isDark } = useTheme();

  const [activeTab, setActiveTab] = useState('dashboard');
  const [today, setToday] = useState(() => localDayKey(Date.now()));
  const [selectedDay, setSelectedDay] = useState(() => localDayKey(Date.now()));

  const [scaleLink, setScaleLink] = useState('checking');
  const [scannerCfg, setScannerCfg] = useState(null);
  const [repo, setRepo] = useState(null);
  const [localMeals, setLocalMeals] = useState([]);
  const [undatedMeals, setUndatedMeals] = useState([]);
  const [conflicts, setConflicts] = useState([]);
  const [prefs, setPrefs] = useState({ ...DEFAULT_PREFERENCES, rev: 0 });
  const [profile, setProfile] = useState(DEFAULT_PROFILE);
  const [manualOnboarding, setManualOnboarding] = useState(false);
  const [unsyncedIds, setUnsyncedIds] = useState(new Set());
  const [localLoaded, setLocalLoaded] = useState(false);
  const [boundUid, setBoundUid] = useState(null);
  const [syncStatus, setSyncStatus] = useState(null);
  const [dbError, setDbError] = useState(null);
  const [reloadTick, setReloadTick] = useState(0);
  const [sampleBusy, setSampleBusy] = useState(false);

  const [weeklyModalVisible, setWeeklyModalVisible] = useState(false);
  const [microsOpen, setMicrosOpen] = useState(false);
  const [mealMicrosOpen, setMealMicrosOpen] = useState(false);
  const [formMeal, setFormMeal] = useState(undefined);
  const [selectedLocalId, setSelectedLocalId] = useState(null);
  const [scan, setScan] = useState(null);
  const modalBusy = useRef(false);
  const syncRef = useRef(null);

  // Open local SQLite diary repository.
  useEffect(() => {
    let cancelled = false;
    openMealRepository()
      .then((r) => {
        if (!cancelled) {
          setDbError(null);
          setRepo(r);
        }
      })
      .catch((error) => {
        console.error('Local database error:', error.message);
        if (!cancelled) setDbError(error.message);
      });
    return () => { cancelled = true; };
  }, [reloadTick]);

  // TEMPORARY: log today's 75% test meals once (see data/devSeedToday.js).
  useEffect(() => { if (repo) seedTodayOnce(repo).catch((e) => console.warn('seedToday failed', e?.message)); }, [repo]);

  // Load independent scanner settings (separate from AI assistant gateway settings).
  useEffect(() => {
    AsyncStorage.getItem(SCANNER_SETTINGS_KEY)
      .then((raw) => setScannerCfg(parseScannerSettings(raw)))
      .catch(() => setScannerCfg(null));
  }, []);

  // Ensure persistent local owner identity and run one-time owner migration if needed.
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

  // Subscribe to SQLite diary changes.
  useEffect(() => {
    if (!repo) return;
    let cancelled = false;
    const load = () => Promise.all([
      repo.listMeals(),
      repo.listUndated(),
      repo.listConflicts(),
      repo.listOutbox(),
      repo.getPreferences(),
      repo.getProfile(),
    ])
      .then(([list, undated, open, outbox, p, prof]) => {
        if (cancelled) return;
        setDbError(null);
        setPrefs(p);
        setProfile(prof);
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
  }, [repo, reloadTick]);

  // Meal backup sync against the configured scanner/testbench server whenever paired.
  useEffect(() => {
    if (!repo || !boundUid || !scannerCfg?.baseUrl || !scannerCfg?.token) return undefined;
    const sync = startAutoSync({
      repo,
      baseUrl: scannerCfg.baseUrl,
      token: scannerCfg.token,
      uid: boundUid,
      onStatus: setSyncStatus,
    });
    syncRef.current = sync;
    return () => { syncRef.current = null; sync.stop(); setSyncStatus(null); };
  }, [repo, boundUid, scannerCfg]);

  const getScanClient = useCallback(async () => {
    const cfg = parseScannerSettings(await AsyncStorage.getItem(SCANNER_SETTINGS_KEY));
    if (!cfg) return null;
    return createScanClient({ baseUrl: cfg.baseUrl, token: cfg.token });
  }, []);

  const allLocal = useMemo(() => [...localMeals, ...undatedMeals], [localMeals, undatedMeals]);
  const selectedLocal = allLocal.find((m) => m.id === selectedLocalId) ?? null;
  const conflictByMeal = useMemo(() => new Map(conflicts.map((c) => [c.mealId, c])), [conflicts]);
  const autoOnboarding = localLoaded && shouldShowOnboarding({ profile, meals: allLocal, prefs });
  const onboardingOpen = autoOnboarding || manualOnboarding;
  const showSetupCard = localLoaded && !onboardingOpen && shouldOfferSetupBanner({ profile, meals: allLocal, prefs });

  // Poll pending scale scans when no overlay or Plates tab is active.
  modalBusy.current = onboardingOpen || formMeal !== undefined || !!selectedLocalId || !!scan || weeklyModalVisible || activeTab === 'plates';
  useEffect(() => {
    if (!repo) return undefined;
    return startScanPolling({
      canShow: () => !modalBusy.current,
      onScan: (found, client) => setScan({ scan: found, client }),
      getClient: async () => {
        const client = await getScanClient();
        if (!client) { setScaleLink('unpaired'); return null; }
        return {
          ...client,
          latest: () => client.latest().then(
            (r) => { setScaleLink('online'); return r; },
            (e) => { setScaleLink((prev) => (prev === 'shutting_down' ? 'shutting_down' : 'offline')); throw e; }
          ),
        };
      },
    });
  }, [repo, getScanClient]);

  // Calendar-day rollover at local midnight and foreground resume.
  useEffect(() => {
    let timer;
    const refresh = () => {
      const k = localDayKey(Date.now());
      setToday(k);
      setSelectedDay((prev) => (prev > k ? k : prev));
      const next = new Date();
      next.setHours(24, 0, 1, 0);
      clearTimeout(timer);
      timer = setTimeout(refresh, next.getTime() - Date.now());
    };
    refresh();
    const sub = AppState.addEventListener('change', (state) => state === 'active' && refresh());
    return () => { clearTimeout(timer); sub.remove(); };
  }, []);

  // Android hardware back: close topmost modal first -> else go to Dashboard -> never exit app.
  useEffect(() => {
    const sub = BackHandler.addEventListener('hardwareBackPress', () => {
      if (onboardingOpen) return false;
      const action = resolveBackAction({
        activeTab,
        detailOpen: !!selectedLocalId,
        formOpen: formMeal !== undefined,
        scanOpen: !!scan,
        mealMicrosOpen,
        microsOpen,
        insightsOpen: weeklyModalVisible,
      });
      if (action === 'close_scan') setScan(null);
      else if (action === 'close_form') setFormMeal(undefined);
      else if (action === 'close_meal_micros') setMealMicrosOpen(false);
      else if (action === 'close_detail') setSelectedLocalId(null);
      else if (action === 'close_micros') setMicrosOpen(false);
      else if (action === 'close_insights') setWeeklyModalVisible(false);
      else if (action === 'go_dashboard') setActiveTab('dashboard');
      return true;
    });
    return () => sub.remove();
  }, [onboardingOpen, activeTab, selectedLocalId, formMeal, scan, mealMicrosOpen, microsOpen, weeklyModalVisible]);

  const isSample = (m) => m.source.kind === 'sample';

  const loadSampleMeals = async () => {
    if (!repo || sampleBusy) return;
    setSampleBusy(true);
    const H = 3600000;
    const food = (name, grams, calories, protein, carbs, fat) => ({ name: `SAMPLE ${name}`, grams, per100g: { calories, protein, carbs, fat } });
    // 14 days x 3 meals, cycling through a few foods per category so the charts and the assistant have data.
    const pool = {
      breakfast: [food('oatmeal', 250, 70, 2.5, 12, 1.5), food('scrambled eggs & toast', 200, 190, 11, 15, 10), food('banana pancakes', 220, 210, 6, 32, 6)],
      lunch: [food('chicken rice', 350, 160, 9, 20, 4), food('spaghetti bolognese', 380, 150, 7, 20, 5), food('tuna salad', 300, 120, 12, 6, 6)],
      dinner: [food('grilled fish & veg', 300, 110, 14, 6, 3), food('beef stir fry & rice', 400, 170, 10, 22, 6), food('lentil curry', 350, 130, 7, 18, 4)],
    };
    const hourOf = { breakfast: 8, lunch: 13, dinner: 19 };
    const samples = [];
    for (let day = 0; day < 14; day++) {
      for (const category of Object.keys(pool)) {
        const hoursAgo = new Date().getHours() - hourOf[category];
        if (day === 0 && hoursAgo < 0) continue; // today's later meals haven't happened yet
        samples.push([category, day, hoursAgo, pool[category][(day + category.length) % 3]]);
      }
    }
    try {
      for (const [category, daysAgo, hoursAgo, item] of samples) {
        await repo.createMeal({ loggedAt: Date.now() - (daysAgo * 24 + hoursAgo) * H, category, items: [item], source: { kind: 'sample' } });
      }
    } catch (error) {
      setDbError(error.message);
    } finally {
      setSampleBusy(false);
    }
  };

  const clearSampleMeals = async () => {
    if (!repo || sampleBusy) return;
    setSampleBusy(true);
    try {
      for (const m of allLocal.filter(isSample)) await repo.deleteMeal(m.id, m.revision.rev);
    } catch (error) {
      setDbError(error.message);
    } finally {
      setSampleBusy(false);
    }
  };

  const cardItems = useMemo(() => allLocal.map((m) => {
    const fiberTotal = mealMicroSummary(m.items).nutrients?.fiber_g?.total ?? null;
    return {
      id: m.id,
      dayKey: m.dayKey ?? null,
      loggedAt: m.loggedAt,
      deletedAt: m.deletedAt ?? null,
      category: m.category,
      title: cap(m.category),
      foods: m.items.map((i) => i.name).join(', '),
      timestamp: m.loggedAt,
      time: m.loggedAt == null ? 'Undated' : formatTimeOnly(m.loggedAt),
      tag: mealTag(m),
      sync: conflictByMeal.has(m.id) ? 'conflict' : unsyncedIds.has(m.id) ? 'pending' : null,
      totals: m.totals,
      totalCalories: m.totals.calories,
      totalProtein: m.totals.protein,
      totalCarbs: m.totals.carbs,
      totalFat: m.totals.fat,
      totalFiber: fiberTotal,
    };
  }), [allLocal, conflictByMeal, unsyncedIds]);

  const todayCardItems = useMemo(() => cardItems.filter((m) => m.dayKey === today), [cardItems, today]);

  const overview = useMemo(
    () => todayOverview(summarize(allLocal, { from: today, to: today, today, averageBasis: prefs.averageBasis, goals: prefs.goals })),
    [allLocal, today, prefs]
  );

  const pill = syncPill({
    paired: !!(scannerCfg?.baseUrl && scannerCfg?.token),
    conflicts: conflicts.length,
    unsynced: unsyncedIds.size,
    status: syncStatus,
  });

  // Pull-down on Home/Meals: sync with the scanner now (push local edits, pull new meals). Local data is already live.
  const refreshAll = useCallback(async () => {
    await Promise.all([syncRef.current?.syncNow(), new Promise((r) => setTimeout(r, 600))]);
  }, []);

  const handleSyncPress = () => {
    if (conflicts.length > 0 && conflicts[0]?.mealId) {
      setSelectedLocalId(conflicts[0].mealId);
    } else if (!scannerCfg?.baseUrl) {
      setActiveTab('plates');
    } else {
      syncRef.current?.syncNow();
    }
  };

  if (onboardingOpen && repo) {
    return (
      <OnboardingScreen
        repo={repo}
        profile={profile}
        prefs={prefs}
        canCancel={manualOnboarding && !autoOnboarding}
        onCancel={() => setManualOnboarding(false)}
        onComplete={() => {
          setManualOnboarding(false);
          AsyncStorage.getItem(SCANNER_SETTINGS_KEY)
            .then((raw) => setScannerCfg(parseScannerSettings(raw)))
            .catch(() => {});
        }}
      />
    );
  }

  return (
    <View style={{ flex: 1, backgroundColor: colors.background }}>
      <StatusBar barStyle={isDark ? 'light-content' : 'dark-content'} backgroundColor={colors.background} />

      <View style={{ flex: 1 }}>
        {activeTab === 'dashboard' && (
          <DashboardScreen
            overview={overview}
            meals={allLocal}
            today={today}
            prefs={prefs}
            link={scaleLink}
            sync={pill}
            recentMeals={todayCardItems}
            conflicts={conflicts.length}
            pending={unsyncedIds.size}
            loading={!localLoaded && !dbError}
            error={dbError}
            syncing={syncStatus?.state === 'syncing'}
            syncFailed={syncStatus?.state === 'error'}
            sampleBusy={sampleBusy}
            showSetupCard={showSetupCard}
            displayName={profile?.displayName ?? null}
            onSaveName={(name) => repo?.saveDisplayName(name)}
            onStartSetup={() => setManualOnboarding(true)}
            onDismissSetup={() => repo?.dismissOnboardingBanner().catch(() => {})}
            onSync={handleSyncPress}
            onRetrySync={() => syncRef.current?.syncNow()}
            onRefresh={refreshAll}
            onRetry={() => { setDbError(null); setReloadTick((t) => t + 1); }}
            onOpenPlates={() => setActiveTab('plates')}
            onOpenGoals={() => setActiveTab('profile')}
            onOpenInsights={() => { setMicrosOpen(false); setWeeklyModalVisible(true); }}
            onOpenMicros={() => { setMicrosOpen(true); setWeeklyModalVisible(true); }}
            onAddMeal={() => repo && setFormMeal(null)}
            onOpenMeal={(id) => setSelectedLocalId(id)}
            onOpenMealsTab={() => setActiveTab('meals')}
            onLoadSample={loadSampleMeals}
          />
        )}

        {activeTab === 'meals' && (
          <MealsScreen
            meals={cardItems}
            today={today}
            selectedDay={selectedDay}
            sampleActive={allLocal.some(isSample)}
            sampleBusy={sampleBusy}
            onSelectDay={setSelectedDay}
            onAddMeal={() => repo && setFormMeal(null)}
            onOpenMeal={(id) => setSelectedLocalId(id)}
            onLoadSample={loadSampleMeals}
            onClearSample={clearSampleMeals}
            onRefresh={refreshAll}
          />
        )}

        {activeTab === 'plates' && (
          <PlatesScreen
            getClient={getScanClient}
            onScannerShutdown={() => setScaleLink('shutting_down')}
          />
        )}

        {activeTab === 'assistant' && (
          repo ? (
            <AssistantScreen
              key={boundUid ?? 'local'}
              repo={repo}
              today={today}
              displayName={profile?.displayName ?? null}
              embedded
              onClose={() => setActiveTab('dashboard')}
            />
          ) : (
            <View style={{ flex: 1, justifyContent: 'center', padding: 16 }}>
              <LoadingCard />
            </View>
          )
        )}

        {activeTab === 'profile' && (
          repo ? (
            <PreferencesForm
              key={`${prefs.rev}-${profile?.updatedAt ?? 0}`}
              repo={repo}
              prefs={prefs}
              profile={profile}
              onStartSetup={() => setManualOnboarding(true)}
            />
          ) : (
            <View style={{ flex: 1, justifyContent: 'center', padding: 16 }}>
              <LoadingCard />
            </View>
          )
        )}
      </View>

      <TabBar
        tabs={TABS}
        active={activeTab}
        onSelect={setActiveTab}
        bottom={insets.bottom}
      />

      {/* MODAL 1: INSIGHTS & MICRONUTRIENTS */}
      <Modal
        visible={weeklyModalVisible}
        animationType="slide"
        presentationStyle="pageSheet"
        onRequestClose={() => (microsOpen ? setMicrosOpen(false) : setWeeklyModalVisible(false))}
      >
        {microsOpen ? (
          <MicronutrientsScreen meals={allLocal} today={today} onClose={() => setMicrosOpen(false)} />
        ) : (
          <NutritionDashboard
            meals={allLocal}
            prefs={prefs}
            today={today}
            onEditPreferences={() => { setWeeklyModalVisible(false); setActiveTab('profile'); }}
            onOpenMicronutrients={() => setMicrosOpen(true)}
            onClose={() => { setMicrosOpen(false); setWeeklyModalVisible(false); }}
          />
        )}
      </Modal>

      {/* MODAL 2: MEAL DETAILS, FORM, SCAN REVIEW & MEAL MICRONUTRIENTS */}
      <Modal
        visible={!!selectedLocal || formMeal !== undefined || !!scan}
        animationType="slide"
        presentationStyle="pageSheet"
        onRequestClose={() => (
          formMeal !== undefined ? setFormMeal(undefined)
            : scan ? setScan(null)
              : mealMicrosOpen ? setMealMicrosOpen(false)
                : setSelectedLocalId(null)
        )}
      >
        <HoldWhileClosing>{formMeal !== undefined && repo ? (
          <MealForm key={formMeal?.id ?? 'new'} repo={repo} meal={formMeal} onClose={() => setFormMeal(undefined)} />
        ) : scan && repo ? (
          <MealForm
            key={scan.scan.scan_id}
            repo={repo}
            meal={null}
            scan={scan.scan}
            scanClient={scan.client}
            onClose={() => setScan(null)}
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
        ) : null}</HoldWhileClosing>
      </Modal>
    </View>
  );
}
