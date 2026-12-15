import React, { useState } from 'react';
import { StyleSheet, Text, View, TextInput, ScrollView, SafeAreaView, KeyboardAvoidingView, Platform } from 'react-native';
import { NUTRIENTS } from '../domain/meal';
import { DIETS } from '../domain/preferences';
import { RevisionConflictError } from '../data/mealRepository';
import { Backdrop, Button, Chip, Glass, SheetHeader } from './glass';
import { color, MIN_TOUCH, radius, space, type } from './theme';

const GOAL_FIELDS = { calories: 'Calories (kcal)', protein: 'Protein (g)', carbs: 'Carbs (g)', fat: 'Fat (g)' };
const label = (x) => x.replace('_', '-').replace(/^./, (c) => c.toUpperCase());

// Edits the identity's goals and dietary preferences. Validation lives in domain/preferences.js
// (the repository rejects invalid documents); this form only maps text fields to that document.
export default function PreferencesForm({ repo, prefs, onClose }) {
  const [goals, setGoals] = useState(() => Object.fromEntries(NUTRIENTS.map((n) => [n, prefs.goals[n] == null ? '' : String(prefs.goals[n])])));
  const [diets, setDiets] = useState(prefs.diets);
  const [exclusions, setExclusions] = useState(prefs.exclusions.join(', '));
  const [averageBasis, setAverageBasis] = useState(prefs.averageBasis);
  const [error, setError] = useState(null);
  const [saving, setSaving] = useState(false);

  const save = async () => {
    setSaving(true);
    setError(null);
    try {
      await repo.savePreferences(prefs.rev, {
        goals: Object.fromEntries(NUTRIENTS.map((n) => [n, goals[n].trim() === '' ? null : Number(goals[n].trim().replace(',', '.'))])),
        diets,
        exclusions: exclusions.split(','),
        averageBasis,
      });
      onClose();
    } catch (e) {
      setSaving(false);
      setError(e instanceof RevisionConflictError
        ? 'Your preferences changed meanwhile. Close and reopen to edit the latest version.'
        : e.message.replace(/^Invalid preferences: /, ''));
    }
  };

  return (
    <Backdrop>
      <SafeAreaView style={{ flex: 1 }}>
        <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
          <ScrollView contentContainerStyle={{ padding: space.lg, gap: space.md }} keyboardShouldPersistTaps="handled">
            <SheetHeader title="Goals & preferences" closeLabel="Cancel" onClose={onClose} />
            <Text style={[type.footnote, { color: color.inkMuted }]}>
              Saved on this device only (not synced yet). Goals are your own daily targets, not medical advice.
            </Text>

            <Glass>
              <View style={{ gap: space.sm }}>
                <Text style={[type.headline, { color: color.ink }]}>
                  Daily goals <Text style={[type.footnote, { color: color.inkMuted }]}>(leave blank for no goal)</Text>
                </Text>
                {NUTRIENTS.map((n) => (
                  <View key={n} style={s.goalRow}>
                    <Text style={[type.footnote, { flex: 1, color: color.ink }]}>{GOAL_FIELDS[n]}</Text>
                    <TextInput
                      style={s.input}
                      value={goals[n]}
                      onChangeText={(v) => setGoals((g) => ({ ...g, [n]: v }))}
                      keyboardType="decimal-pad"
                      placeholder="none"
                      placeholderTextColor={color.inkFaint}
                      accessibilityLabel={`${GOAL_FIELDS[n]} daily goal`}
                    />
                  </View>
                ))}
              </View>
            </Glass>

            <Glass>
              <View style={{ gap: space.sm }}>
                <Text style={[type.headline, { color: color.ink }]}>Dietary preferences</Text>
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
                <Text style={[type.caption, { color: color.inkMuted }]}>
                  Stored as you state them. Meals are not checked against a diet, because ingredients are not recorded.
                </Text>
              </View>
            </Glass>

            <Glass>
              <View style={{ gap: space.sm }}>
                <Text style={[type.headline, { color: color.ink }]}>
                  Foods to flag <Text style={[type.footnote, { color: color.inkMuted }]}>(comma-separated)</Text>
                </Text>
                <TextInput
                  style={[s.input, { flex: 0 }]}
                  value={exclusions}
                  onChangeText={setExclusions}
                  placeholder="e.g. peanut, shrimp"
                  placeholderTextColor={color.inkFaint}
                  autoCapitalize="none"
                  accessibilityLabel="Foods to flag, comma separated"
                />
                <Text style={[type.caption, { color: color.inkMuted }]}>
                  Insights point out meals whose food names contain these words.
                </Text>
              </View>
            </Glass>

            <Glass>
              <View style={{ gap: space.sm }}>
                <Text style={[type.headline, { color: color.ink }]}>Daily averages divide by</Text>
                <View style={s.row}>
                  <Chip selected={averageBasis === 'logged_days'} label="Days with meals logged" onPress={() => setAverageBasis('logged_days')} />
                  <Chip selected={averageBasis === 'calendar_days'} label="Every calendar day" onPress={() => setAverageBasis('calendar_days')} />
                </View>
              </View>
            </Glass>

            {error && <Text style={[type.footnote, { color: color.danger }]} accessibilityRole="alert">{error}</Text>}
            <Button label="Save" onPress={save} disabled={saving} style={{ marginBottom: space.lg }} />
          </ScrollView>
        </KeyboardAvoidingView>
      </SafeAreaView>
    </Backdrop>
  );
}

const s = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center', gap: space.sm, flexWrap: 'wrap' },
  goalRow: { flexDirection: 'row', alignItems: 'center', gap: space.sm },
  input: {
    flex: 1,
    minHeight: MIN_TOUCH,
    borderWidth: 1,
    borderColor: color.track,
    borderRadius: radius.md,
    backgroundColor: 'rgba(255,255,255,0.85)',
    paddingHorizontal: space.md,
    paddingVertical: space.sm,
    ...type.body,
    color: color.ink,
    fontVariant: ['tabular-nums'],
  },
});
