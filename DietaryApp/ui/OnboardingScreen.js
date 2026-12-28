import AsyncStorage from '@react-native-async-storage/async-storage';
import React, { useEffect, useMemo, useState } from 'react';
import {
  BackHandler,
  Keyboard,
  KeyboardAvoidingView,
  Platform,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { normalizeBaseUrl } from '../ai/providers';
import {
  AI_SETTINGS_KEY,
  parseAiSettings,
  parseScannerSettings,
  SCANNER_SETTINGS_KEY,
} from '../data/scanClient';
import { DEFAULT_PREFERENCES, DIETS, normalizePreferences } from '../domain/preferences';
import {
  ACTIVITIES,
  calculateBmi,
  calculateBmr,
  calculatePlan,
  calculateTdee,
  calorieFloor,
  cmToFtIn,
  ftInToCm,
  kgPerWeekToLbPerWeek,
  kgToLb,
  lbToKg,
  MIN_AGE,
  paceOptions,
  validateAboutYou,
  validateDisplayName,
} from '../domain/profile';
import {
  Button,
  Chip,
  FadeInUp,
  Icon,
  OnboardingGlow,
  Press,
  SegmentedControl,
  SpringPress,
  fmt,
  useMotionReduced,
} from './components';
import { MIN_TOUCH, radius, space, type, useTheme } from './theme';

const TOTAL_STEPS = 8;
const SEX_OPTIONS = [
  ['male', 'Male'],
  ['female', 'Female'],
  ['prefer_not_to_say', 'Prefer not to say'],
];
const GOAL_OPTIONS = [
  ['lose', 'Lose weight', 'Steady calorie deficit toward a lower weight'],
  ['maintain', 'Maintain weight', 'Fuel daily life and hold your current weight'],
  ['gain', 'Gain weight', 'Controlled surplus to build weight steadily'],
];

const dietLabel = (d) => d.replace('_', '-').replace(/^./, (c) => c.toUpperCase());
const parseNum = (s) => {
  const t = String(s ?? '').trim().replace(',', '.');
  if (!t) return null;
  const n = Number(t);
  return Number.isFinite(n) ? n : NaN;
};
const formatProjectedDate = (ms) => {
  if (!ms) return null;
  return new Date(ms).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' });
};

function useCountUp(target, active, reduced) {
  const [val, setVal] = useState(target ?? 0);
  useEffect(() => {
    if (target == null) { setVal(0); return undefined; }
    if (!active || reduced) { setVal(target); return undefined; }
    let raf;
    const start = Date.now();
    const dur = 520;
    const tick = () => {
      const p = Math.min(1, (Date.now() - start) / dur);
      const eased = 1 - Math.pow(1 - p, 3);
      setVal(Math.round(target * eased));
      if (p < 1) raf = requestAnimationFrame(tick);
    };
    setVal(0);
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [target, active, reduced]);
  return val;
}

export default function OnboardingScreen({
  repo,
  profile,
  prefs,
  canCancel = false,
  onCancel,
  onComplete,
}) {
  const { colors, onboarding, space: sp, type: ty } = useTheme();
  const insets = useSafeAreaInsets();
  const reduced = useMotionReduced();

  const [step, setStep] = useState(0);
  const [androidKbH, setAndroidKbH] = useState(0);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState(null);
  const [nameText, setNameText] = useState(profile?.displayName ?? '');

  const initUnits = profile?.units === 'imperial' ? 'imperial' : 'metric';
  const [units, setUnits] = useState(initUnits);
  const [ageText, setAgeText] = useState(profile?.age != null ? String(profile.age) : '');
  const [sex, setSex] = useState(profile?.sex ?? null);

  const initFtIn = profile?.heightCm != null ? cmToFtIn(profile.heightCm) : { ft: '', inches: '' };
  const [heightCmText, setHeightCmText] = useState(profile?.heightCm != null ? String(profile.heightCm) : '');
  const [heightFtText, setHeightFtText] = useState(profile?.heightCm != null ? String(initFtIn.ft) : '');
  const [heightInText, setHeightInText] = useState(profile?.heightCm != null ? String(initFtIn.inches) : '');

  const [weightText, setWeightText] = useState(() => {
    if (profile?.weightKg == null) return '';
    return String(initUnits === 'imperial' ? kgToLb(profile.weightKg) : profile.weightKg);
  });

  const [goal, setGoal] = useState(profile?.goal ?? null);
  const [targetWeightText, setTargetWeightText] = useState(() => {
    if (profile?.targetWeightKg == null) return '';
    return String(initUnits === 'imperial' ? kgToLb(profile.targetWeightKg) : profile.targetWeightKg);
  });
  const [paceKgPerWeek, setPaceKgPerWeek] = useState(profile?.paceKgPerWeek ?? null);
  const [floorOverride, setFloorOverride] = useState(false);
  const [activity, setActivity] = useState(profile?.activity ?? null);

  const [diets, setDiets] = useState(prefs?.diets ?? []);
  const [exclusionsText, setExclusionsText] = useState((prefs?.exclusions ?? []).join(', '));

  const [goalInputs, setGoalInputs] = useState({ calories: '', protein: '', carbs: '', fat: '' });
  const [targetsEdited, setTargetsEdited] = useState(false);

  // Step 6: optional scanner + AI gateway connection fields.
  const [scannerUrl, setScannerUrl] = useState('');
  const [scannerToken, setScannerToken] = useState('');
  const [scannerLater, setScannerLater] = useState(false);
  const [showScannerToken, setShowScannerToken] = useState(false);

  const [aiUrl, setAiUrl] = useState('');
  const [aiToken, setAiToken] = useState('');
  const [aiLater, setAiLater] = useState(false);
  const [showAiToken, setShowAiToken] = useState(false);

  useEffect(() => {
    if (Platform.OS !== 'android') return undefined;
    const s1 = Keyboard.addListener('keyboardDidShow', (e) => setAndroidKbH(e?.endCoordinates?.height ?? 0));
    const s2 = Keyboard.addListener('keyboardDidHide', () => setAndroidKbH(0));
    return () => { s1.remove(); s2.remove(); };
  }, []);

  useEffect(() => {
    const sub = BackHandler.addEventListener('hardwareBackPress', () => {
      if (step > 0) {
        setError(null);
        setStep((s) => Math.max(0, s - 1));
        return true;
      }
      if (canCancel && onCancel) {
        onCancel();
        return true;
      }
      return true;
    });
    return () => sub.remove();
  }, [step, canCancel, onCancel]);

  useEffect(() => {
    let cancelled = false;
    Promise.all([
      AsyncStorage.getItem(SCANNER_SETTINGS_KEY).catch(() => null),
      AsyncStorage.getItem(AI_SETTINGS_KEY).catch(() => null),
    ]).then(([rawScan, rawAi]) => {
      if (cancelled) return;
      const sc = parseScannerSettings(rawScan);
      if (sc) { setScannerUrl(sc.baseUrl); setScannerToken(sc.token); }
      const ai = parseAiSettings(rawAi);
      if (ai) { setAiUrl(ai.baseUrl); setAiToken(ai.token); }
    });
    return () => { cancelled = true; };
  }, []);

  // Derive metric values from current inputs.
  const ageNum = useMemo(() => {
    const n = parseNum(ageText);
    return n != null && Number.isInteger(n) ? n : n;
  }, [ageText]);

  const heightCm = useMemo(() => {
    if (units === 'metric') return parseNum(heightCmText);
    const ft = parseNum(heightFtText);
    const inc = parseNum(heightInText) ?? 0;
    if (ft == null || !Number.isFinite(ft) || !Number.isFinite(inc) || ft < 0 || inc < 0 || inc >= 12) return NaN;
    return ftInToCm(ft, inc);
  }, [units, heightCmText, heightFtText, heightInText]);

  const weightKg = useMemo(() => {
    const raw = parseNum(weightText);
    if (raw == null || !Number.isFinite(raw)) return raw;
    return units === 'imperial' ? lbToKg(raw) : raw;
  }, [units, weightText]);

  const targetWeightKg = useMemo(() => {
    const raw = parseNum(targetWeightText);
    if (raw == null) return null;
    if (!Number.isFinite(raw)) return NaN;
    return units === 'imperial' ? lbToKg(raw) : raw;
  }, [units, targetWeightText]);

  const switchUnits = (next) => {
    if (next === units) return;
    if (next === 'imperial') {
      if (heightCm != null && Number.isFinite(heightCm) && heightCm > 0) {
        const { ft, inches } = cmToFtIn(heightCm);
        setHeightFtText(String(ft));
        setHeightInText(String(inches));
      }
      if (weightKg != null && Number.isFinite(weightKg) && weightKg > 0) setWeightText(String(kgToLb(weightKg)));
      if (targetWeightKg != null && Number.isFinite(targetWeightKg) && targetWeightKg > 0) {
        setTargetWeightText(String(kgToLb(targetWeightKg)));
      }
    } else {
      if (heightCm != null && Number.isFinite(heightCm) && heightCm > 0) setHeightCmText(String(heightCm));
      if (weightKg != null && Number.isFinite(weightKg) && weightKg > 0) setWeightText(String(weightKg));
      if (targetWeightKg != null && Number.isFinite(targetWeightKg) && targetWeightKg > 0) {
        setTargetWeightText(String(targetWeightKg));
      }
    }
    setUnits(next);
  };

  const aboutValidation = useMemo(
    () => validateAboutYou({ age: ageNum, sex, heightCm, weightKg }),
    [ageNum, sex, heightCm, weightKg]
  );
  const bmi = useMemo(() => calculateBmi(weightKg, heightCm), [weightKg, heightCm]);

  const currentTdee = useMemo(() => {
    if (!aboutValidation.errors.length && activity) {
      const { raw } = calculateBmr({ age: ageNum, sex, heightCm, weightKg });
      return calculateTdee(raw, activity);
    }
    return null;
  }, [aboutValidation.errors.length, activity, ageNum, sex, heightCm, weightKg]);

  const paces = useMemo(
    () => (goal && goal !== 'maintain'
      ? paceOptions({
        weightKg,
        targetWeightKg: Number.isFinite(targetWeightKg) ? targetWeightKg : null,
        goal,
        tdee: currentTdee,
        sex: sex ?? 'prefer_not_to_say',
      })
      : []),
    [goal, weightKg, targetWeightKg, currentTdee, sex]
  );

  const effectivePaceForPlan = useMemo(() => {
    if (goal === 'maintain') return 0;
    if (floorOverride && currentTdee != null) {
      const floor = calorieFloor(sex ?? 'prefer_not_to_say');
      return Math.max(0, Math.round(((currentTdee - floor) * 7) / 7700 * 100) / 100);
    }
    return paceKgPerWeek;
  }, [goal, floorOverride, currentTdee, sex, paceKgPerWeek]);

  const plan = useMemo(() => {
    if (aboutValidation.errors.length || !activity || !goal) return null;
    if (goal !== 'maintain' && (effectivePaceForPlan == null || effectivePaceForPlan <= 0) && !floorOverride) return null;
    try {
      return calculatePlan({
        age: ageNum,
        sex,
        heightCm,
        weightKg,
        activity,
        goal,
        paceKgPerWeek: effectivePaceForPlan ?? 0.25,
        targetWeightKg: Number.isFinite(targetWeightKg) ? targetWeightKg : null,
      });
    } catch {
      return null;
    }
  }, [aboutValidation.errors.length, activity, goal, effectivePaceForPlan, floorOverride, ageNum, sex, heightCm, weightKg, targetWeightKg]);

  // Populate editable targets whenever entering Step 6 unless user has manually edited them.
  useEffect(() => {
    if (step === 6 && plan && !targetsEdited) {
      setGoalInputs({
        calories: String(plan.calories),
        protein: String(plan.protein),
        carbs: String(plan.carbs),
        fat: String(plan.fat),
      });
    }
  }, [step, plan, targetsEdited]);

  const revealCalories = useCountUp(plan?.calories, step === 6, reduced);
  const revealProtein = useCountUp(plan?.protein, step === 6, reduced);
  const revealCarbs = useCountUp(plan?.carbs, step === 6, reduced);
  const revealFat = useCountUp(plan?.fat, step === 6, reduced);

  const resetTargets = () => {
    if (!plan) return;
    setTargetsEdited(false);
    setGoalInputs({
      calories: String(plan.calories),
      protein: String(plan.protein),
      carbs: String(plan.carbs),
      fat: String(plan.fat),
    });
  };

  const goBack = () => {
    setError(null);
    if (step > 0) setStep((s) => s - 1);
    else if (canCancel) onCancel?.();
  };

  const goNext = () => {
    setError(null);
    if (step === 1) {
      const check = validateDisplayName(nameText);
      if (check.error) { setError(check.error); return; }
      setNameText(check.value);
    }
    if (step === 2) {
      if (aboutValidation.errors.length) {
        setError(aboutValidation.errors[0]);
        return;
      }
    }
    if (step === 3) {
      if (!goal) { setError('Choose a weight goal to continue.'); return; }
      if (goal !== 'maintain') {
        if (targetWeightText.trim() !== '') {
          if (!Number.isFinite(targetWeightKg) || targetWeightKg < 25 || targetWeightKg > 350) {
            setError(`Enter a target weight between ${units === 'imperial' ? '55 and 770 lb' : '25 and 350 kg'}.`);
            return;
          }
          if (goal === 'lose' && targetWeightKg >= weightKg) {
            setError('Target weight should be below your current weight to lose weight.');
            return;
          }
          if (goal === 'gain' && targetWeightKg <= weightKg) {
            setError('Target weight should be above your current weight to gain weight.');
            return;
          }
        }
        if (!floorOverride && paceKgPerWeek == null) {
          setError('Choose a weekly pace to continue.');
          return;
        }
      }
    }
    if (step === 4 && !activity) {
      setError('Choose your typical daily activity level.');
      return;
    }
    if (step === 6) {
      const candidateGoals = {
        calories: parseNum(goalInputs.calories),
        protein: parseNum(goalInputs.protein),
        carbs: parseNum(goalInputs.carbs),
        fat: parseNum(goalInputs.fat),
        fiber: prefs?.goals?.fiber ?? null,
      };
      const check = normalizePreferences({
        goals: candidateGoals,
        diets,
        exclusions: exclusionsText.split(','),
        averageBasis: prefs?.averageBasis ?? DEFAULT_PREFERENCES.averageBasis,
      });
      if (check.errors.length) {
        setError(check.errors[0]);
        return;
      }
    }
    setStep((s) => Math.min(TOTAL_STEPS - 1, s + 1));
  };

  const skipStep = () => {
    setError(null);
    if (step === 5) setStep(6);
    else if (step === 7) finishSetup(true);
  };

  const finishSetup = async (skipConnect = false) => {
    setSaving(true);
    setError(null);
    try {
      if (!skipConnect) {
        if (!scannerLater && (scannerUrl.trim() || scannerToken.trim())) {
          if (!normalizeBaseUrl(scannerUrl) || !scannerToken.trim()) {
            setSaving(false);
            setError('Enter a valid scanner address (e.g. http://100.x.x.x:8000) and token, or tap Set up later.');
            return;
          }
          await AsyncStorage.setItem(SCANNER_SETTINGS_KEY, JSON.stringify({
            baseUrl: normalizeBaseUrl(scannerUrl),
            token: scannerToken.trim(),
          }));
        }
        if (!aiLater && (aiUrl.trim() || aiToken.trim())) {
          if (!normalizeBaseUrl(aiUrl) || !aiToken.trim()) {
            setSaving(false);
            setError('Enter a valid AI address (e.g. http://100.x.x.x:8100) and token, or tap Set up later.');
            return;
          }
          await AsyncStorage.setItem(AI_SETTINGS_KEY, JSON.stringify({
            baseUrl: normalizeBaseUrl(aiUrl),
            token: aiToken.trim(),
          }));
        }
      }

      const finalGoals = {
        calories: parseNum(goalInputs.calories) ?? plan?.calories ?? null,
        protein: parseNum(goalInputs.protein) ?? plan?.protein ?? null,
        carbs: parseNum(goalInputs.carbs) ?? plan?.carbs ?? null,
        fat: parseNum(goalInputs.fat) ?? plan?.fat ?? null,
        fiber: prefs?.goals?.fiber ?? null,
      };

      const savedPrefs = await repo.savePreferences(prefs?.rev ?? 0, {
        goals: finalGoals,
        diets,
        exclusions: exclusionsText.split(','),
        averageBasis: prefs?.averageBasis ?? DEFAULT_PREFERENCES.averageBasis,
      });

      const nameCheck = validateDisplayName(nameText);
      const savedProfile = await repo.saveProfile({
        displayName: nameCheck.value ?? null,
        age: ageNum,
        sex,
        heightCm,
        weightKg,
        activity,
        goal,
        paceKgPerWeek: goal === 'maintain' ? 0 : (effectivePaceForPlan ?? paceKgPerWeek ?? 0.25),
        targetWeightKg: goal === 'maintain' || targetWeightText.trim() === '' ? null : targetWeightKg,
        units,
        onboardingDone: true,
        bannerDismissed: true,
      });

      onComplete?.({ profile: savedProfile, prefs: savedPrefs });
    } catch (e) {
      setSaving(false);
      setError(e?.message?.replace(/^Invalid (?:profile|preferences): /, '') ?? 'Could not save setup.');
    }
  };

  const stepHue = onboarding?.stepHues?.[step] ?? colors.primary;
  const inputStyle = [
    s.input,
    {
      borderColor: colors.liquid.border,
      backgroundColor: colors.surfaceTranslucent,
      color: colors.text,
      borderRadius: radius.md,
    },
  ];
  const outlineCard = [
    s.outlineBox,
    {
      borderColor: colors.liquid.border,
      borderRadius: radius.lg,
      padding: sp.lg,
    },
  ];

  const allPacesDisabled = goal === 'lose' && paces.length > 0 && paces.every((p) => p.disabled);
  const floorVal = calorieFloor(sex ?? 'prefer_not_to_say');

  return (
    <View style={[s.root, { backgroundColor: colors.background, paddingTop: insets.top, paddingBottom: insets.bottom }]}>
      <OnboardingGlow color={stepHue} opacity={onboarding?.glowOpacity} />

      <KeyboardAvoidingView style={s.flex} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
        {/* Top chrome */}
        <View style={[s.topBar, { paddingHorizontal: sp.lg }]}>
          <View style={s.topSide}>
            {(step > 0 || canCancel) && (
              <Press
                onPress={goBack}
                hitSlop={8}
                accessibilityRole="button"
                accessibilityLabel={step === 0 ? 'Close setup' : 'Back'}
                style={s.iconBtn}
              >
                <Icon name={step === 0 ? 'close' : 'chevronLeft'} color={colors.text} size={22} />
              </Press>
            )}
          </View>

          <View style={s.dots} accessible accessibilityLabel={`Step ${step + 1} of ${TOTAL_STEPS}`}>
            {Array.from({ length: TOTAL_STEPS }).map((_, i) => (
              <View
                key={i}
                style={[
                  s.dot,
                  {
                    width: i === step ? 20 : 6,
                    backgroundColor: i === step ? colors.primary : i < step ? colors.accentText : colors.border,
                  },
                ]}
              />
            ))}
          </View>

          <View style={[s.topSide, { alignItems: 'flex-end' }]}>
            {(step === 5 || step === 7) && (
              <Press
                onPress={skipStep}
                hitSlop={8}
                accessibilityRole="button"
                accessibilityLabel="Skip this step"
                style={s.skipBtn}
              >
                <Text style={[ty.footnote, { color: colors.textSecondary, fontWeight: '700' }]}>Skip</Text>
              </Press>
            )}
          </View>
        </View>

        <ScrollView
          style={s.flex}
          contentContainerStyle={[
            s.scrollContent,
            (step === 0 || step === 1) && s.welcomeScroll,
            { paddingHorizontal: sp.lg, paddingBottom: sp.xl + androidKbH },
          ]}
          keyboardShouldPersistTaps="handled"
          showsVerticalScrollIndicator={false}
        >
          {step === 0 && (
            <FadeInUp index={0} style={s.welcomeWrap}>
              <View style={[s.logoBadge, { backgroundColor: colors.accentSurface, borderColor: colors.liquid.border }]}>
                <Icon name="flame" color={colors.accentText} size={28} />
              </View>
              <Text style={[ty.hero, { color: colors.text, textAlign: 'center', marginTop: sp.xl }]}>
                Welcome to PlateGo,{'\n'}tracking calories was never this easy
              </Text>
              <Text style={[ty.body, { color: colors.textSecondary, textAlign: 'center', marginTop: sp.md }]}>
                A quick setup personalizes your daily calorie and macro targets on this device. No account needed.
              </Text>
            </FadeInUp>
          )}

          {step === 1 && (
            <FadeInUp index={0} style={{ gap: sp.lg }}>
              <View style={{ gap: sp.xs }}>
                <Text style={[ty.title, { color: colors.text }]} accessibilityRole="header">
                  What should we call you?
                </Text>
                <Text style={[ty.footnote, { color: colors.textSecondary }]}>
                  Used only for your greeting and assistant on this device. Not an account.
                </Text>
              </View>
              <View style={{ gap: sp.xs }}>
                <Text style={[ty.footnote, { color: colors.text, fontWeight: '600' }]}>Preferred name</Text>
                <TextInput
                  style={inputStyle}
                  value={nameText}
                  onChangeText={setNameText}
                  autoCapitalize="words"
                  autoCorrect={false}
                  maxLength={30}
                  placeholder="e.g. Alex"
                  placeholderTextColor={colors.textMuted}
                  accessibilityLabel="Preferred name"
                />
              </View>
            </FadeInUp>
          )}

          {step === 2 && (
            <FadeInUp index={0} style={{ gap: sp.lg }}>
              <View style={{ gap: sp.xs }}>
                <Text style={[ty.title, { color: colors.text }]} accessibilityRole="header">About you</Text>
                <Text style={[ty.footnote, { color: colors.textSecondary }]}>
                  Used locally in the adult energy equation to estimate your baseline burn.
                </Text>
              </View>

              <SegmentedControl
                options={[{ key: 'metric', label: 'Metric (cm / kg)' }, { key: 'imperial', label: 'Imperial (ft-in / lb)' }]}
                value={units}
                onChange={switchUnits}
              />

              <View style={{ gap: sp.xs }}>
                <Text style={[ty.footnote, { color: colors.text, fontWeight: '600' }]}>Age (years)</Text>
                <TextInput
                  style={inputStyle}
                  value={ageText}
                  onChangeText={setAgeText}
                  keyboardType="number-pad"
                  placeholder="e.g. 24"
                  placeholderTextColor={colors.textMuted}
                  accessibilityLabel="Age in years"
                />
              </View>

              {aboutValidation.underAge && (
                <View style={[outlineCard, { borderColor: colors.status.warning }]} accessibilityRole="alert">
                  <View style={s.rowGap}>
                    <Icon name="alert" color={colors.status.warning} size={20} />
                    <Text style={[ty.headline, { color: colors.text }]}>PlateGo is for adults</Text>
                  </View>
                  <Text style={[ty.footnote, { color: colors.textSecondary, marginTop: sp.xs }]}>
                    Calorie and BMI equations in PlateGo are built for adults {MIN_AGE}+ and cannot be applied safely to minors.
                  </Text>
                </View>
              )}

              <View style={{ gap: sp.xs }}>
                <Text style={[ty.footnote, { color: colors.text, fontWeight: '600' }]}>Sex for energy equation</Text>
                <View style={s.chipRow}>
                  {SEX_OPTIONS.map(([key, label]) => (
                    <Chip key={key} label={label} selected={sex === key} onPress={() => setSex(key)} />
                  ))}
                </View>
                <Text style={[ty.caption, { color: colors.textSecondary }]}>
                  &ldquo;Prefer not to say&rdquo; uses the midpoint between the standard equations.
                </Text>
              </View>

              {units === 'metric' ? (
                <View style={{ gap: sp.xs }}>
                  <Text style={[ty.footnote, { color: colors.text, fontWeight: '600' }]}>Height (cm)</Text>
                  <TextInput
                    style={inputStyle}
                    value={heightCmText}
                    onChangeText={setHeightCmText}
                    keyboardType="decimal-pad"
                    placeholder="e.g. 172"
                    placeholderTextColor={colors.textMuted}
                    accessibilityLabel="Height in centimeters"
                  />
                </View>
              ) : (
                <View style={{ gap: sp.xs }}>
                  <Text style={[ty.footnote, { color: colors.text, fontWeight: '600' }]}>Height (ft / in)</Text>
                  <View style={s.twoCol}>
                    <TextInput
                      style={[inputStyle, s.flex]}
                      value={heightFtText}
                      onChangeText={setHeightFtText}
                      keyboardType="number-pad"
                      placeholder="ft (e.g. 5)"
                      placeholderTextColor={colors.textMuted}
                      accessibilityLabel="Height feet"
                    />
                    <TextInput
                      style={[inputStyle, s.flex]}
                      value={heightInText}
                      onChangeText={setHeightInText}
                      keyboardType="number-pad"
                      placeholder="in (0–11)"
                      placeholderTextColor={colors.textMuted}
                      accessibilityLabel="Height inches"
                    />
                  </View>
                </View>
              )}

              <View style={{ gap: sp.xs }}>
                <Text style={[ty.footnote, { color: colors.text, fontWeight: '600' }]}>
                  Weight ({units === 'imperial' ? 'lb' : 'kg'})
                </Text>
                <TextInput
                  style={inputStyle}
                  value={weightText}
                  onChangeText={setWeightText}
                  keyboardType="decimal-pad"
                  placeholder={units === 'imperial' ? 'e.g. 155' : 'e.g. 70'}
                  placeholderTextColor={colors.textMuted}
                  accessibilityLabel={`Weight in ${units === 'imperial' ? 'pounds' : 'kilograms'}`}
                />
              </View>

              {bmi && (
                <View style={[outlineCard, { padding: sp.md }]}>
                  <View style={s.spaceBetween}>
                    <Text style={[ty.footnote, { color: colors.textSecondary }]}>Live BMI estimate</Text>
                    <Text style={[ty.headline, { color: colors.accentText, fontVariant: ['tabular-nums'] }]}>
                      {bmi.value} · {bmi.category}
                    </Text>
                  </View>
                  <Text style={[ty.caption, { color: colors.textMuted, marginTop: 4 }]}>{bmi.note}</Text>
                </View>
              )}
            </FadeInUp>
          )}

          {step === 3 && (
            <FadeInUp index={0} style={{ gap: sp.lg }}>
              <View style={{ gap: sp.xs }}>
                <Text style={[ty.title, { color: colors.text }]} accessibilityRole="header">Your goal</Text>
                <Text style={[ty.footnote, { color: colors.textSecondary }]}>
                  Pick a direction and a realistic weekly pace.
                </Text>
              </View>

              <View style={{ gap: sp.sm }}>
                {GOAL_OPTIONS.map(([key, title, desc]) => {
                  const selected = goal === key;
                  return (
                    <SpringPress
                      key={key}
                      onPress={() => {
                        setGoal(key);
                        setFloorOverride(false);
                        if (key === 'maintain') setPaceKgPerWeek(0);
                        else if (!paceKgPerWeek) setPaceKgPerWeek(key === 'lose' ? 0.5 : 0.25);
                      }}
                      accessibilityRole="radio"
                      accessibilityState={{ selected }}
                      accessibilityLabel={`${title}. ${desc}`}
                    >
                      <View
                        style={[
                          outlineCard,
                          {
                            padding: sp.md,
                            borderColor: selected ? colors.primary : colors.liquid.border,
                            backgroundColor: selected ? colors.accentSurface : 'transparent',
                          },
                        ]}
                      >
                        <View style={s.spaceBetween}>
                          <Text style={[ty.headline, { color: colors.text }]}>{title}</Text>
                          {selected && <Icon name="check" color={colors.accentText} size={18} />}
                        </View>
                        <Text style={[ty.footnote, { color: colors.textSecondary, marginTop: 2 }]}>{desc}</Text>
                      </View>
                    </SpringPress>
                  );
                })}
              </View>

              {goal && goal !== 'maintain' && (
                <>
                  <View style={{ gap: sp.xs }}>
                    <Text style={[ty.footnote, { color: colors.text, fontWeight: '600' }]}>
                      Target weight ({units === 'imperial' ? 'lb' : 'kg'}, optional)
                    </Text>
                    <TextInput
                      style={inputStyle}
                      value={targetWeightText}
                      onChangeText={setTargetWeightText}
                      keyboardType="decimal-pad"
                      placeholder={units === 'imperial' ? 'e.g. 145' : 'e.g. 65'}
                      placeholderTextColor={colors.textMuted}
                      accessibilityLabel={`Target weight in ${units === 'imperial' ? 'pounds' : 'kilograms'}`}
                    />
                  </View>

                  <View style={{ gap: sp.sm }}>
                    <Text style={[ty.footnote, { color: colors.text, fontWeight: '600' }]}>Weekly pace</Text>
                    {paces.map((opt) => {
                      const selected = !floorOverride && paceKgPerWeek === opt.paceKgPerWeek;
                      const paceText = units === 'imperial'
                        ? `${kgPerWeekToLbPerWeek(opt.paceKgPerWeek)} lb/wk (${opt.paceKgPerWeek} kg/wk)`
                        : `${opt.paceKgPerWeek} kg/wk`;
                      const deltaStr = `${opt.deltaKcal > 0 ? '+' : ''}${fmt(opt.deltaKcal)} kcal/day`;
                      const proj = formatProjectedDate(opt.projectedDateMs);
                      return (
                        <SpringPress
                          key={opt.paceKgPerWeek}
                          disabled={opt.disabled}
                          onPress={() => { setFloorOverride(false); setPaceKgPerWeek(opt.paceKgPerWeek); }}
                          accessibilityRole="radio"
                          accessibilityState={{ selected, disabled: opt.disabled }}
                          accessibilityLabel={`${paceText}, ${deltaStr}${opt.disabled ? `, unavailable: ${opt.reason}` : ''}`}
                          style={opt.disabled && { opacity: 0.48 }}
                        >
                          <View
                            style={[
                              outlineCard,
                              {
                                padding: sp.md,
                                borderColor: selected ? colors.primary : colors.liquid.border,
                                backgroundColor: selected ? colors.accentSurface : 'transparent',
                              },
                            ]}
                          >
                            <View style={s.spaceBetween}>
                              <Text style={[ty.headline, { color: colors.text, fontVariant: ['tabular-nums'] }]}>{paceText}</Text>
                              <Text style={[ty.footnote, { color: selected ? colors.accentText : colors.textSecondary, fontWeight: '700', fontVariant: ['tabular-nums'] }]}>
                                {deltaStr}
                              </Text>
                            </View>
                            {opt.disabled ? (
                              <Text style={[ty.caption, { color: colors.status.warning, marginTop: 4 }]}>{opt.reason}</Text>
                            ) : proj ? (
                              <Text style={[ty.caption, { color: colors.textSecondary, marginTop: 4 }]}>
                                Estimated target date: {proj}
                              </Text>
                            ) : null}
                          </View>
                        </SpringPress>
                      );
                    })}

                    {allPacesDisabled && currentTdee != null && currentTdee > floorVal && (
                      <SpringPress
                        onPress={() => setFloorOverride(true)}
                        accessibilityRole="radio"
                        accessibilityState={{ selected: floorOverride }}
                      >
                        <View
                          style={[
                            outlineCard,
                            {
                              padding: sp.md,
                              borderColor: floorOverride ? colors.primary : colors.liquid.border,
                              backgroundColor: floorOverride ? colors.accentSurface : 'transparent',
                            },
                          ]}
                        >
                          <Text style={[ty.headline, { color: colors.text }]}>Gentle deficit at safe floor</Text>
                          <Text style={[ty.footnote, { color: colors.textSecondary, marginTop: 2, fontVariant: ['tabular-nums'] }]}>
                            {fmt(floorVal)} kcal/day ({fmt(floorVal - currentTdee)} kcal/day)
                          </Text>
                        </View>
                      </SpringPress>
                    )}
                  </View>
                </>
              )}
            </FadeInUp>
          )}

          {step === 4 && (
            <FadeInUp index={0} style={{ gap: sp.lg }}>
              <View style={{ gap: sp.xs }}>
                <Text style={[ty.title, { color: colors.text }]} accessibilityRole="header">Activity level</Text>
                <Text style={[ty.footnote, { color: colors.textSecondary }]}>
                  Choose the option closest to your typical week.
                </Text>
              </View>

              <View style={{ gap: sp.sm }}>
                {ACTIVITIES.map((act) => {
                  const selected = activity === act.key;
                  return (
                    <SpringPress
                      key={act.key}
                      onPress={() => { setActivity(act.key); setFloorOverride(false); }}
                      accessibilityRole="radio"
                      accessibilityState={{ selected }}
                      accessibilityLabel={`${act.label}, ${act.multiplier} times BMR. ${act.example}`}
                    >
                      <View
                        style={[
                          outlineCard,
                          {
                            padding: sp.md,
                            borderColor: selected ? colors.primary : colors.liquid.border,
                            backgroundColor: selected ? colors.accentSurface : 'transparent',
                          },
                        ]}
                      >
                        <View style={s.spaceBetween}>
                          <Text style={[ty.headline, { color: colors.text }]}>{act.label}</Text>
                          <Text style={[ty.footnote, { color: selected ? colors.accentText : colors.textSecondary, fontWeight: '700', fontVariant: ['tabular-nums'] }]}>
                            {act.multiplier}×
                          </Text>
                        </View>
                        <Text style={[ty.footnote, { color: colors.textSecondary, marginTop: 2 }]}>{act.example}</Text>
                      </View>
                    </SpringPress>
                  );
                })}
              </View>
            </FadeInUp>
          )}

          {step === 5 && (
            <FadeInUp index={0} style={{ gap: sp.lg }}>
              <View style={{ gap: sp.xs }}>
                <Text style={[ty.title, { color: colors.text }]} accessibilityRole="header">Food preferences</Text>
                <Text style={[ty.footnote, { color: colors.textSecondary }]}>
                  Optional. Helps Insights and the assistant tailor notes to your diet.
                </Text>
              </View>

              <View style={{ gap: sp.xs }}>
                <Text style={[ty.footnote, { color: colors.text, fontWeight: '600' }]}>Dietary style</Text>
                <View style={s.chipRow}>
                  {DIETS.map((d) => (
                    <Chip
                      key={d}
                      label={dietLabel(d)}
                      selected={diets.includes(d)}
                      onPress={() => setDiets((prev) => (prev.includes(d) ? prev.filter((x) => x !== d) : [...prev, d]))}
                    />
                  ))}
                </View>
              </View>

              <View style={{ gap: sp.xs }}>
                <Text style={[ty.footnote, { color: colors.text, fontWeight: '600' }]}>
                  Foods to flag (comma-separated)
                </Text>
                <TextInput
                  style={inputStyle}
                  value={exclusionsText}
                  onChangeText={setExclusionsText}
                  placeholder="e.g. peanut, shrimp"
                  placeholderTextColor={colors.textMuted}
                  autoCapitalize="none"
                  accessibilityLabel="Foods to flag, comma separated"
                />
              </View>
            </FadeInUp>
          )}

          {step === 6 && plan && (
            <FadeInUp index={0} style={{ gap: sp.lg }}>
              <View style={{ gap: sp.xs }}>
                <Text style={[ty.title, { color: colors.text }]} accessibilityRole="header">Your daily plan</Text>
                <Text style={[ty.footnote, { color: colors.textSecondary }]}>
                  Calculated from your stats. Tap any target below to adjust it.
                </Text>
              </View>

              <View style={[outlineCard, { alignItems: 'center', gap: sp.xs }]}>
                <Text style={[ty.caption, { color: colors.textSecondary }]}>DAILY CALORIE TARGET</Text>
                <Text style={[ty.hero, { color: colors.accentText, fontVariant: ['tabular-nums'] }]}>
                  {fmt(targetsEdited ? parseNum(goalInputs.calories) : revealCalories)} kcal
                </Text>
                <View style={[s.twoCol, { marginTop: sp.sm, width: '100%' }]}>
                  <View style={s.statCell}>
                    <Text style={[ty.caption, { color: colors.nutritionText.protein, fontWeight: '700' }]}>PROTEIN</Text>
                    <Text style={[ty.headline, { color: colors.text, fontVariant: ['tabular-nums'] }]}>
                      {fmt(targetsEdited ? parseNum(goalInputs.protein) : revealProtein)} g
                    </Text>
                  </View>
                  <View style={s.statCell}>
                    <Text style={[ty.caption, { color: colors.nutritionText.carbs, fontWeight: '700' }]}>CARBS</Text>
                    <Text style={[ty.headline, { color: colors.text, fontVariant: ['tabular-nums'] }]}>
                      {fmt(targetsEdited ? parseNum(goalInputs.carbs) : revealCarbs)} g
                    </Text>
                  </View>
                  <View style={s.statCell}>
                    <Text style={[ty.caption, { color: colors.nutritionText.fat, fontWeight: '700' }]}>FAT</Text>
                    <Text style={[ty.headline, { color: colors.text, fontVariant: ['tabular-nums'] }]}>
                      {fmt(targetsEdited ? parseNum(goalInputs.fat) : revealFat)} g
                    </Text>
                  </View>
                </View>
              </View>

              <View style={[outlineCard, { padding: sp.md, gap: sp.xs }]}>
                <View style={s.spaceBetween}>
                  <Text style={[ty.footnote, { color: colors.textSecondary }]}>BMI estimate</Text>
                  <Text style={[ty.footnote, { color: colors.text, fontWeight: '700', fontVariant: ['tabular-nums'] }]}>
                    {plan.bmi.value} ({plan.bmi.category})
                  </Text>
                </View>
                <View style={s.spaceBetween}>
                  <Text style={[ty.footnote, { color: colors.textSecondary }]}>BMR (resting burn)</Text>
                  <Text style={[ty.footnote, { color: colors.text, fontWeight: '700', fontVariant: ['tabular-nums'] }]}>
                    {fmt(plan.bmr)} kcal/day
                  </Text>
                </View>
                <View style={s.spaceBetween}>
                  <Text style={[ty.footnote, { color: colors.textSecondary }]}>TDEE (with activity)</Text>
                  <Text style={[ty.footnote, { color: colors.text, fontWeight: '700', fontVariant: ['tabular-nums'] }]}>
                    {fmt(plan.tdee)} kcal/day
                  </Text>
                </View>
                {plan.projectedDateMs && (
                  <View style={s.spaceBetween}>
                    <Text style={[ty.footnote, { color: colors.textSecondary }]}>Estimated target date</Text>
                    <Text style={[ty.footnote, { color: colors.accentText, fontWeight: '700' }]}>
                      {formatProjectedDate(plan.projectedDateMs)}
                    </Text>
                  </View>
                )}
              </View>

              {(plan.floorBound || plan.percentCapBound) && (
                <View style={[outlineCard, { padding: sp.md, borderColor: colors.status.warning }]}>
                  <Text style={[ty.footnote, { color: colors.text }]}>
                    {plan.floorBound
                      ? `Target was raised to the ${fmt(plan.floor)} kcal/day safety floor.`
                      : 'Weekly pace was capped at 1% of your body weight per week.'}
                  </Text>
                </View>
              )}

              <View style={{ gap: sp.sm }}>
                <View style={s.spaceBetween}>
                  <Text style={[ty.footnote, { color: colors.text, fontWeight: '700' }]}>Fine-tune targets</Text>
                  {targetsEdited && (
                    <Press onPress={resetTargets} hitSlop={8} accessibilityRole="button">
                      <Text style={[ty.footnote, { color: colors.accentText, fontWeight: '700' }]}>Reset to calculated</Text>
                    </Press>
                  )}
                </View>
                {[
                  ['calories', 'Calories (kcal)'],
                  ['protein', 'Protein (g)'],
                  ['carbs', 'Carbs (g)'],
                  ['fat', 'Fat (g)'],
                ].map(([key, label]) => (
                  <View key={key} style={s.editRow}>
                    <Text style={[ty.footnote, { flex: 1, color: colors.text }]}>{label}</Text>
                    <TextInput
                      style={[inputStyle, { flex: 1 }]}
                      value={goalInputs[key]}
                      onChangeText={(v) => { setTargetsEdited(true); setGoalInputs((g) => ({ ...g, [key]: v })); }}
                      keyboardType="decimal-pad"
                      accessibilityLabel={label}
                    />
                  </View>
                ))}
              </View>

              <Text style={[ty.caption, { color: colors.textMuted }]}>
                Estimates based on standard adult equations, not medical advice. {plan.bmi.note}
              </Text>
            </FadeInUp>
          )}

          {step === 7 && (
            <FadeInUp index={0} style={{ gap: sp.lg }}>
              <View style={{ gap: sp.xs }}>
                <Text style={[ty.title, { color: colors.text }]} accessibilityRole="header">Connect devices</Text>
                <Text style={[ty.footnote, { color: colors.textSecondary }]}>
                  Optional. Connect your local PlateGo scanner and AI assistant over Tailscale, or set them up later.
                </Text>
              </View>

              <View style={[outlineCard, { gap: sp.sm }]}>
                <View style={s.spaceBetween}>
                  <View style={s.rowGap}>
                    <Icon name="scale" color={colors.accentText} size={18} />
                    <Text style={[ty.headline, { color: colors.text }]}>Scanner hub</Text>
                  </View>
                  <Press
                    onPress={() => setScannerLater((v) => !v)}
                    hitSlop={8}
                    accessibilityRole="button"
                    accessibilityState={{ selected: scannerLater }}
                  >
                    <Text style={[ty.footnote, { color: scannerLater ? colors.accentText : colors.textSecondary, fontWeight: '700' }]}>
                      {scannerLater ? 'Skipped' : 'Set up later'}
                    </Text>
                  </Press>
                </View>
                {!scannerLater && (
                  <>
                    <Text style={[ty.caption, { color: colors.textSecondary }]}>Scanner address (port 8000)</Text>
                    <TextInput
                      style={inputStyle}
                      value={scannerUrl}
                      onChangeText={setScannerUrl}
                      autoCapitalize="none"
                      autoCorrect={false}
                      placeholder="http://100.x.x.x:8000"
                      placeholderTextColor={colors.textMuted}
                      accessibilityLabel="Scanner hub address"
                    />
                    <Text style={[ty.caption, { color: colors.textSecondary }]}>Pairing token</Text>
                    <View style={s.tokenRow}>
                      <TextInput
                        style={[inputStyle, s.flex]}
                        value={scannerToken}
                        onChangeText={setScannerToken}
                        autoCapitalize="none"
                        autoCorrect={false}
                        secureTextEntry={!showScannerToken}
                        placeholder="Scanner token"
                        placeholderTextColor={colors.textMuted}
                        accessibilityLabel="Scanner pairing token"
                      />
                      <Press
                        onPress={() => setShowScannerToken((v) => !v)}
                        style={s.showBtn}
                        accessibilityRole="button"
                        accessibilityLabel={showScannerToken ? 'Hide scanner token' : 'Show scanner token'}
                      >
                        <Text style={[ty.caption, { color: colors.accentText, fontWeight: '700' }]}>
                          {showScannerToken ? 'Hide' : 'Show'}
                        </Text>
                      </Press>
                    </View>
                  </>
                )}
              </View>

              <View style={[outlineCard, { gap: sp.sm }]}>
                <View style={s.spaceBetween}>
                  <View style={s.rowGap}>
                    <Icon name="chat" color={colors.accentText} size={18} />
                    <Text style={[ty.headline, { color: colors.text }]}>AI assistant</Text>
                  </View>
                  <Press
                    onPress={() => setAiLater((v) => !v)}
                    hitSlop={8}
                    accessibilityRole="button"
                    accessibilityState={{ selected: aiLater }}
                  >
                    <Text style={[ty.footnote, { color: aiLater ? colors.accentText : colors.textSecondary, fontWeight: '700' }]}>
                      {aiLater ? 'Skipped' : 'Set up later'}
                    </Text>
                  </Press>
                </View>
                {!aiLater && (
                  <>
                    <Text style={[ty.caption, { color: colors.textSecondary }]}>AI gateway address (port 8100)</Text>
                    <TextInput
                      style={inputStyle}
                      value={aiUrl}
                      onChangeText={setAiUrl}
                      autoCapitalize="none"
                      autoCorrect={false}
                      placeholder="http://100.x.x.x:8100"
                      placeholderTextColor={colors.textMuted}
                      accessibilityLabel="AI gateway address"
                    />
                    <Text style={[ty.caption, { color: colors.textSecondary }]}>Pairing token</Text>
                    <View style={s.tokenRow}>
                      <TextInput
                        style={[inputStyle, s.flex]}
                        value={aiToken}
                        onChangeText={setAiToken}
                        autoCapitalize="none"
                        autoCorrect={false}
                        secureTextEntry={!showAiToken}
                        placeholder="AI token"
                        placeholderTextColor={colors.textMuted}
                        accessibilityLabel="AI pairing token"
                      />
                      <Press
                        onPress={() => setShowAiToken((v) => !v)}
                        style={s.showBtn}
                        accessibilityRole="button"
                        accessibilityLabel={showAiToken ? 'Hide AI token' : 'Show AI token'}
                      >
                        <Text style={[ty.caption, { color: colors.accentText, fontWeight: '700' }]}>
                          {showAiToken ? 'Hide' : 'Show'}
                        </Text>
                      </Press>
                    </View>
                  </>
                )}
              </View>
            </FadeInUp>
          )}
        </ScrollView>

        <View style={[s.footer, { paddingHorizontal: sp.lg, paddingBottom: sp.lg, gap: sp.sm }]}>
          {error && (
            <Text style={[ty.footnote, { color: colors.status.error, textAlign: 'center' }]} accessibilityRole="alert">
              {error}
            </Text>
          )}
          {step === 0 ? (
            <Button label="Get started" onPress={goNext} />
          ) : step === 7 ? (
            <Button
              label={saving ? 'Saving…' : 'Finish setup'}
              onPress={() => finishSetup(false)}
              disabled={saving}
            />
          ) : (
            <Button
              label={step === 6 ? 'Continue' : 'Next'}
              onPress={goNext}
              disabled={step === 2 && aboutValidation.underAge}
            />
          )}
        </View>
      </KeyboardAvoidingView>
    </View>
  );
}

const s = StyleSheet.create({
  root: { flex: 1 },
  flex: { flex: 1 },
  topBar: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', minHeight: 56 },
  topSide: { width: 64, justifyContent: 'center' },
  iconBtn: { width: MIN_TOUCH, height: MIN_TOUCH, alignItems: 'center', justifyContent: 'center' },
  skipBtn: { minHeight: MIN_TOUCH, minWidth: MIN_TOUCH, alignItems: 'flex-end', justifyContent: 'center' },
  dots: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  dot: { height: 6, borderRadius: 3 },
  scrollContent: { paddingTop: space.md },
  welcomeScroll: { flexGrow: 1, justifyContent: 'center' },
  welcomeWrap: { alignItems: 'center', paddingHorizontal: space.sm },
  logoBadge: { width: 64, height: 64, borderRadius: 32, borderWidth: 1, alignItems: 'center', justifyContent: 'center' },
  outlineBox: { backgroundColor: 'transparent', borderWidth: StyleSheet.hairlineWidth, borderCurve: 'continuous' },
  chipRow: { flexDirection: 'row', flexWrap: 'wrap', gap: space.sm },
  twoCol: { flexDirection: 'row', gap: space.sm },
  statCell: { flex: 1, alignItems: 'center', gap: 2 },
  spaceBetween: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: space.sm },
  rowGap: { flexDirection: 'row', alignItems: 'center', gap: space.xs },
  editRow: { flexDirection: 'row', alignItems: 'center', gap: space.sm },
  tokenRow: { flexDirection: 'row', alignItems: 'center', gap: space.sm },
  showBtn: { minHeight: MIN_TOUCH, minWidth: MIN_TOUCH, alignItems: 'center', justifyContent: 'center' },
  input: {
    minHeight: MIN_TOUCH,
    borderWidth: 1,
    paddingHorizontal: space.md,
    paddingVertical: space.sm,
    ...type.body,
    fontVariant: ['tabular-nums'],
  },
  footer: { paddingTop: space.sm },
});
