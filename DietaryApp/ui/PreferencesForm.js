import React, { useEffect, useMemo, useState } from 'react';
import { Keyboard, StyleSheet, Text, View, TextInput, ScrollView, KeyboardAvoidingView, Platform, LayoutAnimation, UIManager } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { DIETS, GOAL_KEYS } from '../domain/preferences';
import {
  ACTIVITIES,
  calculateBmi,
  calculateBmr,
  calculatePlan,
  calculateTdee,
  cmToFtIn,
  DEFAULT_PROFILE,
  ftInToCm,
  kgToLb,
  lbToKg,
  paceOptions,
  validateAboutYou,
  validateDisplayName,
} from '../domain/profile';
import { RevisionConflictError } from '../data/mealRepository';
import { Button, Card, Chip, Icon, Press, Screen, SegmentedControl, SheetHeader, TAB_BAR_CLEARANCE, fmt, useReduceMotion } from './glass';
import { MIN_TOUCH, radius, space, type, useTheme } from './theme';

const GOAL_FIELDS = { calories: 'Calories (kcal)', protein: 'Protein (g)', carbs: 'Carbs (g)', fat: 'Fat (g)', fiber: 'Fiber (g)' };
const APPEARANCE = [['system', 'System'], ['light', 'Light'], ['dark', 'Dark']];
const SEX_CHOICES = [['male', 'Male'], ['female', 'Female'], ['prefer_not_to_say', 'Prefer not to say']];
const GOAL_CHOICES = [['lose', 'Lose'], ['maintain', 'Maintain'], ['gain', 'Gain']];
if (Platform.OS === 'android') UIManager.setLayoutAnimationEnabledExperimental?.(true);
const label = (x) => x.replace('_', '-').replace(/^./, (c) => c.toUpperCase());
const parseNum = (s) => {
  const t = String(s ?? '').trim().replace(',', '.');
  if (!t) return null;
  const n = Number(t);
  return Number.isFinite(n) ? n : NaN;
};

// Profile tab (no onClose) or the old goals sheet (onClose). Validation lives in domain/preferences.js
// and domain/profile.js; this form maps text fields to both documents.
export default function PreferencesForm({ repo, prefs, profile = DEFAULT_PROFILE, onStartSetup, onClose }) {
  const insets = useSafeAreaInsets();
  const { colors, mode, setMode } = useTheme();
  const [goals, setGoals] = useState(() => Object.fromEntries(GOAL_KEYS.map((n) => [n, prefs.goals[n] == null ? '' : String(prefs.goals[n])])));
  const [diets, setDiets] = useState(prefs.diets);
  const [exclusions, setExclusions] = useState(prefs.exclusions.join(', '));
  const [averageBasis, setAverageBasis] = useState(prefs.averageBasis);

  const initUnits = profile?.units === 'imperial' ? 'imperial' : 'metric';
  const [units, setUnits] = useState(initUnits);
  const [displayNameText, setDisplayNameText] = useState(profile?.displayName ?? '');
  const [ageText, setAgeText] = useState(profile?.age != null ? String(profile.age) : '');
  const [sex, setSex] = useState(profile?.sex ?? null);
  const initFtIn = profile?.heightCm != null ? cmToFtIn(profile.heightCm) : { ft: '', inches: '' };
  const [heightCmText, setHeightCmText] = useState(profile?.heightCm != null ? String(profile.heightCm) : '');
  const [heightFtText, setHeightFtText] = useState(profile?.heightCm != null ? String(initFtIn.ft) : '');
  const [heightInText, setHeightInText] = useState(profile?.heightCm != null ? String(initFtIn.inches) : '');
  const [weightText, setWeightText] = useState(() => (profile?.weightKg != null ? String(initUnits === 'imperial' ? kgToLb(profile.weightKg) : profile.weightKg) : ''));
  const [targetWeightText, setTargetWeightText] = useState(() => (profile?.targetWeightKg != null ? String(initUnits === 'imperial' ? kgToLb(profile.targetWeightKg) : profile.targetWeightKg) : ''));
  const [activity, setActivity] = useState(profile?.activity ?? null);
  const [goalType, setGoalType] = useState(profile?.goal ?? null);
  const [paceKgPerWeek, setPaceKgPerWeek] = useState(profile?.paceKgPerWeek ?? null);

  const [error, setError] = useState(null);
  const [notice, setNotice] = useState(null);
  const [saving, setSaving] = useState(false);
  const [moreOpen, setMoreOpen] = useState(false);
  const [androidKbH, setAndroidKbH] = useState(0);
  const noMotion = useReduceMotion();

  useEffect(() => {
    if (Platform.OS !== 'android') return undefined;
    const s1 = Keyboard.addListener('keyboardDidShow', (e) => setAndroidKbH(e?.endCoordinates?.height ?? 0));
    const s2 = Keyboard.addListener('keyboardDidHide', () => setAndroidKbH(0));
    return () => { s1.remove(); s2.remove(); };
  }, []);
  const toggleMore = () => {
    if (!noMotion) LayoutAnimation.configureNext(LayoutAnimation.Presets.easeInEaseOut);
    setMoreOpen((o) => !o);
  };

  const ageNum = useMemo(() => parseNum(ageText), [ageText]);
  const heightCm = useMemo(() => {
    if (units === 'metric') return parseNum(heightCmText);
    const ft = parseNum(heightFtText);
    const inc = parseNum(heightInText) ?? 0;
    if (ft == null) return null;
    if (!Number.isFinite(ft) || !Number.isFinite(inc) || ft < 0 || inc < 0 || inc >= 12) return NaN;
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
      if (targetWeightKg != null && Number.isFinite(targetWeightKg) && targetWeightKg > 0) setTargetWeightText(String(kgToLb(targetWeightKg)));
    } else {
      if (heightCm != null && Number.isFinite(heightCm) && heightCm > 0) setHeightCmText(String(heightCm));
      if (weightKg != null && Number.isFinite(weightKg) && weightKg > 0) setWeightText(String(weightKg));
      if (targetWeightKg != null && Number.isFinite(targetWeightKg) && targetWeightKg > 0) setTargetWeightText(String(targetWeightKg));
    }
    setUnits(next);
  };

  const bmi = useMemo(() => calculateBmi(weightKg, heightCm), [weightKg, heightCm]);
  const aboutCheck = useMemo(() => validateAboutYou({ age: ageNum, sex, heightCm, weightKg }), [ageNum, sex, heightCm, weightKg]);
  const estimatedEnergy = useMemo(() => {
    if (aboutCheck.errors.length || !activity) return null;
    try {
      const { raw, bmr } = calculateBmr({ age: ageNum, sex, heightCm, weightKg });
      return { bmr, tdee: calculateTdee(raw, activity) };
    } catch {
      return null;
    }
  }, [aboutCheck.errors.length, activity, ageNum, sex, heightCm, weightKg]);

  const paces = useMemo(
    () => (goalType && goalType !== 'maintain'
      ? paceOptions({ weightKg, targetWeightKg: Number.isFinite(targetWeightKg) ? targetWeightKg : null, goal: goalType, tdee: estimatedEnergy?.tdee ?? null, sex: sex ?? 'prefer_not_to_say' })
      : []),
    [goalType, weightKg, targetWeightKg, estimatedEnergy?.tdee, sex]
  );

  const hasAnyProfileInput = Boolean(
    displayNameText.trim() || ageText.trim() || sex || heightCmText.trim() || heightFtText.trim() || weightText.trim() || activity || goalType || profile?.onboardingDone
  );

  const recalculate = () => {
    setError(null);
    setNotice(null);
    if (aboutCheck.errors.length) { setError(aboutCheck.errors[0]); return; }
    if (!activity) { setError('Select an activity level before recalculating.'); return; }
    if (!goalType) { setError('Select a weight goal before recalculating.'); return; }
    if (goalType !== 'maintain' && paceKgPerWeek == null) { setError('Select a weekly pace before recalculating.'); return; }
    try {
      const plan = calculatePlan({
        age: ageNum,
        sex,
        heightCm,
        weightKg,
        activity,
        goal: goalType,
        paceKgPerWeek: goalType === 'maintain' ? 0 : paceKgPerWeek,
        targetWeightKg: Number.isFinite(targetWeightKg) ? targetWeightKg : null,
      });
      setGoals((g) => ({
        ...g,
        calories: String(plan.calories),
        protein: String(plan.protein),
        carbs: String(plan.carbs),
        fat: String(plan.fat),
      }));
      setNotice(plan.floorBound
        ? `Targets updated (raised to ${fmt(plan.floor)} kcal/day floor). Tap Save to apply.`
        : 'Targets updated from your profile. Tap Save to apply.');
    } catch (e) {
      setError(e.message);
    }
  };

  const save = async () => {
    setSaving(true);
    setError(null);
    setNotice(null);
    try {
      let validName = null;
      if (!onClose && displayNameText.trim() !== '') {
        const nameCheck = validateDisplayName(displayNameText);
        if (nameCheck.error) {
          setSaving(false);
          setError(nameCheck.error);
          return;
        }
        validName = nameCheck.value;
      }

      if (!onClose && hasAnyProfileInput && (ageText.trim() || sex || heightCmText.trim() || heightFtText.trim() || weightText.trim())) {
        if (aboutCheck.errors.length) {
          setSaving(false);
          setError(aboutCheck.errors[0]);
          return;
        }
      }

      if (!onClose && repo?.saveProfile && (hasAnyProfileInput || units !== (profile?.units ?? 'metric') || (profile?.displayName ?? '') !== displayNameText.trim())) {
        await repo.saveProfile({
          displayName: validName,
          age: ageNum,
          sex,
          heightCm,
          weightKg,
          activity,
          goal: goalType,
          paceKgPerWeek: goalType === 'maintain' ? 0 : paceKgPerWeek,
          targetWeightKg: Number.isFinite(targetWeightKg) ? targetWeightKg : null,
          units,
          onboardingDone: Boolean(profile?.onboardingDone || (!aboutCheck.errors.length && activity && goalType)),
          bannerDismissed: Boolean(profile?.bannerDismissed),
        });
      }

      await repo.savePreferences(prefs.rev, {
        goals: Object.fromEntries(GOAL_KEYS.map((n) => [n, goals[n].trim() === '' ? null : Number(goals[n].trim().replace(',', '.'))])),
        diets,
        exclusions: exclusions.split(','),
        averageBasis,
      });
      if (onClose) onClose();
      else {
        setSaving(false); // tab mode: the parent re-keys this form with the new revision
        setNotice('Saved.');
      }
    } catch (e) {
      setSaving(false);
      setError(e instanceof RevisionConflictError
        ? 'Your preferences changed meanwhile. Reopen this page to edit the latest version.'
        : e.message.replace(/^Invalid (?:preferences|profile): /, ''));
    }
  };

  const muted = { color: colors.textSubtle };
  const input = [s.input, { borderColor: colors.border, backgroundColor: colors.elevated, color: colors.text }];

  return (
    <Screen edges={onClose ? ['top', 'bottom'] : ['top']}>
      <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
        <ScrollView contentContainerStyle={[s.content, { paddingBottom: (onClose ? space.lg : TAB_BAR_CLEARANCE + insets.bottom) + androidKbH }]} keyboardShouldPersistTaps="handled">
          {onClose
            ? <SheetHeader title="Goals & preferences" closeLabel="Cancel" onClose={onClose} />
            : <Text style={[type.title, { color: colors.text }]} accessibilityRole="header">Profile</Text>}
          <Text style={[type.footnote, muted]}>
            Saved on this device. Goals are your own daily targets, not medical advice.
          </Text>

          {!onClose && (
            <Card>
              <View style={s.gap}>
                <Text style={[type.headline, { color: colors.text }]}>Appearance</Text>
                <View style={s.row}>
                  {APPEARANCE.map(([key, text]) => (
                    <Chip key={key} label={text} selected={mode === key} onPress={() => setMode(key)} />
                  ))}
                </View>
              </View>
            </Card>
          )}

          {!onClose && (
            <Card>
              <View style={s.gap}>
                <View style={s.spaceBetween}>
                  <Text style={[type.headline, { color: colors.text }]}>Body & goal profile</Text>
                  {onStartSetup && (
                    <Press onPress={onStartSetup} hitSlop={8} accessibilityRole="button">
                      <Text style={[type.footnote, { color: colors.accentText, fontWeight: '700' }]}>Guided setup</Text>
                    </Press>
                  )}
                </View>

                <SegmentedControl
                  options={[{ key: 'metric', label: 'Metric' }, { key: 'imperial', label: 'Imperial' }]}
                  value={units}
                  onChange={switchUnits}
                />

                <View style={s.goalRow}>
                  <Text style={[type.footnote, { flex: 1, color: colors.text }]}>Preferred name</Text>
                  <TextInput
                    style={input}
                    value={displayNameText}
                    onChangeText={setDisplayNameText}
                    autoCapitalize="words"
                    autoCorrect={false}
                    maxLength={30}
                    placeholder="optional"
                    placeholderTextColor={colors.textSecondary}
                    accessibilityLabel="Preferred name"
                  />
                </View>

                <View style={s.goalRow}>
                  <Text style={[type.footnote, { flex: 1, color: colors.text }]}>Age (18+)</Text>
                  <TextInput
                    style={input}
                    value={ageText}
                    onChangeText={setAgeText}
                    keyboardType="number-pad"
                    placeholder="e.g. 24"
                    placeholderTextColor={colors.textSecondary}
                    accessibilityLabel="Profile age"
                  />
                </View>

                <View style={s.gap}>
                  <Text style={[type.footnote, { color: colors.text }]}>Sex for energy equation</Text>
                  <View style={s.row}>
                    {SEX_CHOICES.map(([k, text]) => (
                      <Chip key={k} label={text} selected={sex === k} onPress={() => setSex(k)} />
                    ))}
                  </View>
                </View>

                {units === 'metric' ? (
                  <View style={s.goalRow}>
                    <Text style={[type.footnote, { flex: 1, color: colors.text }]}>Height (cm)</Text>
                    <TextInput
                      style={input}
                      value={heightCmText}
                      onChangeText={setHeightCmText}
                      keyboardType="decimal-pad"
                      placeholder="e.g. 172"
                      placeholderTextColor={colors.textSecondary}
                      accessibilityLabel="Height in centimeters"
                    />
                  </View>
                ) : (
                  <View style={s.goalRow}>
                    <Text style={[type.footnote, { flex: 1, color: colors.text }]}>Height (ft / in)</Text>
                    <View style={{ flex: 1, flexDirection: 'row', gap: space.xs }}>
                      <TextInput
                        style={input}
                        value={heightFtText}
                        onChangeText={setHeightFtText}
                        keyboardType="number-pad"
                        placeholder="ft"
                        placeholderTextColor={colors.textSecondary}
                        accessibilityLabel="Height feet"
                      />
                      <TextInput
                        style={input}
                        value={heightInText}
                        onChangeText={setHeightInText}
                        keyboardType="number-pad"
                        placeholder="in"
                        placeholderTextColor={colors.textSecondary}
                        accessibilityLabel="Height inches"
                      />
                    </View>
                  </View>
                )}

                <View style={s.goalRow}>
                  <Text style={[type.footnote, { flex: 1, color: colors.text }]}>
                    Weight ({units === 'imperial' ? 'lb' : 'kg'})
                  </Text>
                  <TextInput
                    style={input}
                    value={weightText}
                    onChangeText={setWeightText}
                    keyboardType="decimal-pad"
                    placeholder={units === 'imperial' ? 'e.g. 155' : 'e.g. 70'}
                    placeholderTextColor={colors.textSecondary}
                    accessibilityLabel="Current weight"
                  />
                </View>

                <View style={s.gap}>
                  <Text style={[type.footnote, { color: colors.text }]}>Activity level</Text>
                  <View style={s.row}>
                    {ACTIVITIES.map((a) => (
                      <Chip key={a.key} label={a.label} selected={activity === a.key} onPress={() => setActivity(a.key)} />
                    ))}
                  </View>
                </View>

                <View style={s.gap}>
                  <Text style={[type.footnote, { color: colors.text }]}>Weight goal</Text>
                  <View style={s.row}>
                    {GOAL_CHOICES.map(([k, text]) => (
                      <Chip
                        key={k}
                        label={text}
                        selected={goalType === k}
                        onPress={() => {
                          setGoalType(k);
                          if (k === 'maintain') setPaceKgPerWeek(0);
                          else if (!paceKgPerWeek) setPaceKgPerWeek(k === 'lose' ? 0.5 : 0.25);
                        }}
                      />
                    ))}
                  </View>
                </View>

                {goalType && goalType !== 'maintain' && (
                  <>
                    <View style={s.goalRow}>
                      <Text style={[type.footnote, { flex: 1, color: colors.text }]}>
                        Target ({units === 'imperial' ? 'lb' : 'kg'})
                      </Text>
                      <TextInput
                        style={input}
                        value={targetWeightText}
                        onChangeText={setTargetWeightText}
                        keyboardType="decimal-pad"
                        placeholder="optional"
                        placeholderTextColor={colors.textSecondary}
                        accessibilityLabel="Target weight"
                      />
                    </View>
                    <View style={s.gap}>
                      <Text style={[type.footnote, { color: colors.text }]}>Weekly pace</Text>
                      <View style={s.row}>
                        {paces.map((opt) => (
                          <Chip
                            key={opt.paceKgPerWeek}
                            label={`${opt.paceKgPerWeek} kg/wk (${opt.deltaKcal > 0 ? '+' : ''}${opt.deltaKcal})`}
                            selected={paceKgPerWeek === opt.paceKgPerWeek}
                            disabled={opt.disabled}
                            onPress={() => !opt.disabled && setPaceKgPerWeek(opt.paceKgPerWeek)}
                          />
                        ))}
                      </View>
                    </View>
                  </>
                )}

                {(bmi || estimatedEnergy) && (
                  <View style={[s.statsBox, { borderColor: colors.border, borderRadius: radius.md, padding: space.md }]}>
                    {bmi && (
                      <Text style={[type.footnote, { color: colors.text, fontVariant: ['tabular-nums'] }]}>
                        BMI {bmi.value} ({bmi.category}) — {bmi.note}
                      </Text>
                    )}
                    {estimatedEnergy && (
                      <Text style={[type.footnote, { color: colors.textSecondary, fontVariant: ['tabular-nums'], marginTop: 4 }]}>
                        BMR {fmt(estimatedEnergy.bmr)} kcal · TDEE {fmt(estimatedEnergy.tdee)} kcal/day
                      </Text>
                    )}
                  </View>
                )}

                <Button variant="secondary" label="Recalculate targets" icon="refresh" onPress={recalculate} />
              </View>
            </Card>
          )}

          <Card>
            <View style={s.gap}>
              <Text style={[type.headline, { color: colors.text }]}>
                Daily goals <Text style={[type.footnote, muted]}>(leave blank for no goal)</Text>
              </Text>
              {GOAL_KEYS.map((n) => (
                <View key={n} style={s.goalRow}>
                  <Text style={[type.footnote, { flex: 1, color: colors.text }]}>{GOAL_FIELDS[n]}</Text>
                  <TextInput
                    style={input}
                    value={goals[n]}
                    onChangeText={(v) => setGoals((g) => ({ ...g, [n]: v }))}
                    keyboardType="decimal-pad"
                    placeholder="none"
                    placeholderTextColor={colors.textSecondary}
                    accessibilityLabel={`${GOAL_FIELDS[n]} daily goal`}
                  />
                </View>
              ))}
            </View>
          </Card>

          <Card>
            <Press
              onPress={toggleMore}
              style={s.disclosure}
              accessibilityRole="button"
              accessibilityState={{ expanded: moreOpen }}
              accessibilityLabel="More preferences: diet, foods to flag, averages"
            >
              <Text style={[type.headline, { flex: 1, color: colors.text }]}>More preferences</Text>
              <View style={{ transform: [{ rotate: moreOpen ? '180deg' : '0deg' }] }}>
                <Icon name="chevronDown" color={colors.textSubtle} size={20} />
              </View>
            </Press>
            {moreOpen && (
              <View style={[s.gap, { gap: space.lg, marginTop: space.md }]}>
              <View style={s.gap}>
                <View style={s.gap}>
                  <Text style={[type.headline, { color: colors.text }]}>Dietary preferences</Text>
                  <View style={s.row}>
                    {DIETS.map((d) => (
                      <Chip
                        key={d}
                        selected={diets.includes(d)}
                        label={label(d)}
                        onPress={() => setDiets((x) => (x.includes(d) ? x.filter((y) => y !== d) : [...x, d]))}
                      />
                    ))}
                  </View>
                  <Text style={[type.caption, muted]}>
                    Stored as you state them. Meals are not checked against a diet, because ingredients are not recorded.
                  </Text>
                </View>
              </View>
    
              <View style={s.gap}>
                <View style={s.gap}>
                  <Text style={[type.headline, { color: colors.text }]}>
                    Foods to flag <Text style={[type.footnote, muted]}>(comma-separated)</Text>
                  </Text>
                  <TextInput
                    style={[input, { flex: 0 }]}
                    value={exclusions}
                    onChangeText={setExclusions}
                    placeholder="e.g. peanut, shrimp"
                    placeholderTextColor={colors.textSecondary}
                    autoCapitalize="none"
                    accessibilityLabel="Foods to flag, comma separated"
                  />
                  <Text style={[type.caption, muted]}>Insights point out meals whose food names contain these words.</Text>
                </View>
              </View>
    
              <View style={s.gap}>
                <View style={s.gap}>
                  <Text style={[type.headline, { color: colors.text }]}>Daily averages divide by</Text>
                  <View style={s.row}>
                    <Chip selected={averageBasis === 'logged_days'} label="Days with meals logged" onPress={() => setAverageBasis('logged_days')} />
                    <Chip selected={averageBasis === 'calendar_days'} label="Every calendar day" onPress={() => setAverageBasis('calendar_days')} />
                  </View>
                </View>
              </View>
    
                  </View>
            )}
          </Card>

          {notice && <Text style={[type.footnote, { color: colors.accentText }]}>{notice}</Text>}
          {error && <Text style={[type.footnote, { color: colors.status.error }]} accessibilityRole="alert">{error}</Text>}
          <Button label={saving ? 'Saving…' : 'Save goals & preferences'} onPress={save} disabled={saving} style={{ marginBottom: space.lg }} />
        </ScrollView>
      </KeyboardAvoidingView>
    </Screen>
  );
}

const s = StyleSheet.create({
  content: { padding: space.lg, gap: space.md },
  gap: { gap: space.sm },
  row: { flexDirection: 'row', alignItems: 'center', gap: space.sm, flexWrap: 'wrap' },
  spaceBetween: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: space.sm },
  statsBox: { borderWidth: StyleSheet.hairlineWidth },
  disclosure: { flexDirection: 'row', alignItems: 'center', minHeight: MIN_TOUCH },
  goalRow: { flexDirection: 'row', alignItems: 'center', gap: space.sm },
  input: {
    flex: 1,
    minHeight: MIN_TOUCH,
    borderWidth: 1,
    borderRadius: radius.md,
    paddingHorizontal: space.md,
    paddingVertical: space.sm,
    ...type.body,
    fontVariant: ['tabular-nums'],
  },
});
