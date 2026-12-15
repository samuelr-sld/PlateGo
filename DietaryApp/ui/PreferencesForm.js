import React, { useState } from 'react';
import { StyleSheet, Text, View, TextInput, ScrollView, KeyboardAvoidingView, Platform, LayoutAnimation, UIManager } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { DIETS, GOAL_KEYS } from '../domain/preferences';
import { RevisionConflictError } from '../data/mealRepository';
import { Button, Card, Chip, Icon, Press, Screen, SheetHeader, TAB_BAR_CLEARANCE, useReduceMotion, useTabBarAutoHide } from './glass';
import { MIN_TOUCH, radius, space, type, useTheme } from './theme';

const GOAL_FIELDS = { calories: 'Calories (kcal)', protein: 'Protein (g)', carbs: 'Carbs (g)', fat: 'Fat (g)', fiber: 'Fiber (g)' };
const APPEARANCE = [['system', 'System'], ['light', 'Light'], ['dark', 'Dark']];
if (Platform.OS === 'android') UIManager.setLayoutAnimationEnabledExperimental?.(true);
const label = (x) => x.replace('_', '-').replace(/^./, (c) => c.toUpperCase());

// Profile tab (no onClose) or the old goals sheet (onClose). Validation lives in domain/preferences.js
// (the repository rejects invalid documents); this form only maps text fields to that document.
export default function PreferencesForm({ repo, prefs, onClose }) {
  const insets = useSafeAreaInsets();
  const onTabScroll = useTabBarAutoHide({ manage: !onClose });
  const { colors, mode, setMode } = useTheme();
  const [goals, setGoals] = useState(() => Object.fromEntries(GOAL_KEYS.map((n) => [n, prefs.goals[n] == null ? '' : String(prefs.goals[n])])));
  const [diets, setDiets] = useState(prefs.diets);
  const [exclusions, setExclusions] = useState(prefs.exclusions.join(', '));
  const [averageBasis, setAverageBasis] = useState(prefs.averageBasis);
  const [error, setError] = useState(null);
  const [saving, setSaving] = useState(false);
  const [moreOpen, setMoreOpen] = useState(false);
  const noMotion = useReduceMotion();
  const toggleMore = () => {
    if (!noMotion) LayoutAnimation.configureNext(LayoutAnimation.Presets.easeInEaseOut);
    setMoreOpen((o) => !o);
  };

  const save = async () => {
    setSaving(true);
    setError(null);
    try {
      await repo.savePreferences(prefs.rev, {
        goals: Object.fromEntries(GOAL_KEYS.map((n) => [n, goals[n].trim() === '' ? null : Number(goals[n].trim().replace(',', '.'))])),
        diets,
        exclusions: exclusions.split(','),
        averageBasis,
      });
      if (onClose) onClose();
      else setSaving(false); // tab mode: the parent re-keys this form with the new revision
    } catch (e) {
      setSaving(false);
      setError(e instanceof RevisionConflictError
        ? 'Your preferences changed meanwhile. Reopen this page to edit the latest version.'
        : e.message.replace(/^Invalid preferences: /, ''));
    }
  };

  const muted = { color: colors.textSubtle };
  const input = [s.input, { borderColor: colors.border, backgroundColor: colors.elevated, color: colors.text }];

  return (
    <Screen edges={onClose ? ['top', 'bottom'] : ['top']}>
      <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
        <ScrollView onScroll={onClose ? undefined : onTabScroll} scrollEventThrottle={16} contentContainerStyle={[s.content, !onClose && { paddingBottom: TAB_BAR_CLEARANCE + insets.bottom }]} keyboardShouldPersistTaps="handled">
          {onClose
            ? <SheetHeader title="Goals & preferences" closeLabel="Cancel" onClose={onClose} />
            : <Text style={[type.title, { color: colors.text }]} accessibilityRole="header">Profile</Text>}
          <Text style={[type.footnote, muted]}>
            Saved on this phone. Goals are your own daily targets, not medical advice.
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
