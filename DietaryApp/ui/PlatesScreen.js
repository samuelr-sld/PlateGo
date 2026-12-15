import React, { useCallback, useEffect, useRef, useState } from 'react';
import AsyncStorage from '@react-native-async-storage/async-storage';
import {
  ActivityIndicator, Alert, Animated, Easing, KeyboardAvoidingView, Platform,
  SafeAreaView, ScrollView, StyleSheet, Text, TextInput, View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { createScanClient, parseScannerSettings, SCANNER_SETTINGS_KEY } from '../data/scanClient';
import { formatPlateDiameter, validatePlateRegistration } from '../domain/plates';
import { Backdrop, Banner, Button, EmptyState, Glass, Icon, Press, SheetHeader, useReduceMotion } from './glass';
import { Card } from '../components/ui/card';
import { color, MIN_TOUCH, motion, radius, space, tone, type } from './theme';

const REGISTRATION_SECONDS = 120;

const confirmDelete = (name, onYes) => {
  const title = `Delete "${name}"?`;
  const msg = 'Future scans will no longer recognize this plate automatically.';
  if (Platform.OS === 'web') {
    if (globalThis.confirm?.(`${title}\n\n${msg}`)) onYes();
    return;
  }
  Alert.alert(title, msg, [{ text: 'Cancel', style: 'cancel' }, { text: 'Delete', style: 'destructive', onPress: onYes }]);
};

const StaggerCard = ({ index, children }) => {
  const noMotion = useReduceMotion();
  const anim = useRef(new Animated.Value(noMotion ? 1 : 0)).current;
  useEffect(() => {
    if (noMotion) { anim.setValue(1); return; }
    Animated.timing(anim, {
      toValue: 1,
      duration: motion.enter,
      delay: Math.min(index, 8) * motion.stagger,
      easing: Easing.out(Easing.quad),
      useNativeDriver: true,
    }).start();
  }, [anim, index, noMotion]);
  const translateY = anim.interpolate({ inputRange: [0, 1], outputRange: [8, 0] });
  return <Animated.View style={{ opacity: anim, transform: [{ translateY }] }}>{children}</Animated.View>;
};

export default function PlatesScreen({ getClient, onClose, onSettingsChanged }) {
  return <PlatesContent getClient={getClient} onClose={onClose} onSettingsChanged={onSettingsChanged} />;
}

function PlatesContent({ getClient, onClose, onSettingsChanged }) {
  const insets = useSafeAreaInsets();
  const noMotion = useReduceMotion();
  const [mode, setMode] = useState('list'); // 'list' | 'form' | 'waiting' | 'done' | 'failed'
  const [client, setClient] = useState(null);
  const [paired, setPaired] = useState(true);
  const [showScannerSettings, setShowScannerSettings] = useState(false);
  const [scannerDraft, setScannerDraft] = useState({ baseUrl: '', token: '' });
  const [scannerError, setScannerError] = useState(null);
  const [plates, setPlates] = useState([]);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);

  const [name, setName] = useState('');
  const [diameterCm, setDiameterCm] = useState('');
  const [formHint, setFormHint] = useState(null);
  const [formErrors, setFormErrors] = useState([]);

  const [reg, setReg] = useState(null);
  const [secondsLeft, setSecondsLeft] = useState(REGISTRATION_SECONDS);
  const startedAtRef = useRef(0);
  const modeRef = useRef(mode);
  const regRef = useRef(reg);
  const clientRef = useRef(client);
  const getClientRef = useRef(getClient);
  modeRef.current = mode;
  regRef.current = reg;
  clientRef.current = client;
  getClientRef.current = getClient;

  const pulse = useRef(new Animated.Value(1)).current;
  const triggerPulse = useCallback(() => {
    if (noMotion) return;
    Animated.sequence([
      Animated.timing(pulse, { toValue: 1.03, duration: motion.pulse / 2, easing: Easing.out(Easing.quad), useNativeDriver: true }),
      Animated.timing(pulse, { toValue: 1, duration: motion.pulse / 2, easing: Easing.inOut(Easing.quad), useNativeDriver: true }),
    ]).start();
  }, [noMotion, pulse]);

  const loadPlates = useCallback(async (c = clientRef.current) => {
    if (!c) return;
    setLoading(true);
    setError(null);
    try {
      setPlates(await c.listPlates());
    } catch (e) {
      setError(e.message);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const raw = await AsyncStorage.getItem(SCANNER_SETTINGS_KEY);
        if (!cancelled && raw) {
          const parsed = JSON.parse(raw);
          setScannerDraft({ baseUrl: parsed?.baseUrl ?? '', token: parsed?.token ?? '' });
        }
      } catch {}
      const c = await getClientRef.current().catch(() => null);
      if (cancelled) return;
      if (!c) {
        setPaired(false);
        setShowScannerSettings(true);
        setLoading(false);
        return;
      }
      setClient(c);
      clientRef.current = c;
      await loadPlates(c);
    })();
    return () => {
      cancelled = true;
      if (modeRef.current === 'waiting' && regRef.current?.status === 'waiting') {
        clientRef.current?.cancelPlateRegistration().catch(() => {});
      }
    };
  }, [loadPlates]);

  const saveScannerSettings = async () => {
    const valid = parseScannerSettings(scannerDraft);
    if (!valid) {
      setScannerError('Enter an address like http://192.168.1.20:8000 and the scanner pairing token.');
      return;
    }
    setScannerError(null);
    try {
      await AsyncStorage.setItem(SCANNER_SETTINGS_KEY, JSON.stringify(valid));
      setScannerDraft(valid);
      onSettingsChanged?.(valid);
      setPaired(true);
      setShowScannerSettings(false);
      const nextClient = createScanClient(valid);
      setClient(nextClient);
      clientRef.current = nextClient;
      await loadPlates(nextClient);
    } catch (e) {
      setScannerError(`Could not save settings: ${e.message}`);
    }
  };

  // Poll registration status while waiting or processing on the scale.
  useEffect(() => {
    if (mode !== 'waiting' || !client) return undefined;
    let stopped = false;
    const poll = async () => {
      try {
        const next = await client.getPlateRegistration();
        if (stopped || !next) return;
        setReg(next);
        if (next.status === 'done' && next.plate) {
          setMode('done');
          triggerPulse();
        } else if (next.status === 'expired' || next.status === 'error') {
          setMode('failed');
        }
      } catch {
        // Keep polling on transient network hiccups until timeout or cancel.
      }
    };
    const pollTimer = setInterval(poll, 1000);
    const clockTimer = setInterval(() => {
      const elapsed = Math.floor((Date.now() - startedAtRef.current) / 1000);
      setSecondsLeft(Math.max(0, REGISTRATION_SECONDS - elapsed));
    }, 500);
    return () => {
      stopped = true;
      clearInterval(pollTimer);
      clearInterval(clockTimer);
    };
  }, [client, mode, triggerPulse]);

  const openForm = (prefillName = '', prefillDiameter = '', hint = null) => {
    setName(prefillName);
    setDiameterCm(prefillDiameter);
    setFormHint(hint);
    setFormErrors([]);
    setError(null);
    setMode('form');
  };

  const startRegistration = async () => {
    const check = validatePlateRegistration({ name, diameterCm });
    setFormErrors(check.errors);
    if (check.errors.length || !client) return;
    setBusy(true);
    setError(null);
    try {
      const started = await client.startPlateRegistration(check.value);
      startedAtRef.current = Date.now();
      setSecondsLeft(REGISTRATION_SECONDS);
      setReg(started);
      setMode('waiting');
    } catch (e) {
      setError(e.message);
    } finally {
      setBusy(false);
    }
  };

  const cancelWaiting = async () => {
    setBusy(true);
    await client?.cancelPlateRegistration().catch(() => {});
    setReg(null);
    setBusy(false);
    setMode('list');
    await loadPlates();
  };

  const handleDeleteSaved = async (plateId) => {
    if (!client) return;
    setBusy(true);
    setError(null);
    try {
      await client.deletePlate(plateId);
      setPlates((ps) => ps.filter((p) => p.id !== plateId));
    } catch (e) {
      setError(e.message);
    } finally {
      setBusy(false);
    }
  };

  const handleRedoDone = async () => {
    const saved = reg?.plate;
    if (!saved || !client) return;
    setBusy(true);
    setError(null);
    try {
      await client.deletePlate(saved.id);
      const dCm = saved.diameter_mm == null ? '' : String(Math.round(saved.diameter_mm) / 10);
      setReg(null);
      openForm(saved.name, dCm, 'Remove the plate from the scale first, then tap Start registration.');
    } catch (e) {
      setError(e.message);
    } finally {
      setBusy(false);
    }
  };

  const handleDeleteDone = async () => {
    const saved = reg?.plate;
    if (!saved) return;
    await handleDeleteSaved(saved.id);
    setReg(null);
    setMode('list');
    await loadPlates();
  };

  const finishDone = async () => {
    setReg(null);
    setMode('list');
    await loadPlates();
  };

  return (
    <Backdrop>
      <SafeAreaView style={{ flex: 1 }}>
        <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
          <ScrollView
            contentContainerStyle={{
              padding: space.lg,
              paddingBottom: Math.max(insets.bottom, space.xl),
            }}
            keyboardShouldPersistTaps="handled"
          >
          <SheetHeader
            title={mode === 'form' || mode === 'waiting' || mode === 'done' || mode === 'failed' ? 'Register a plate' : 'Saved plates'}
            onClose={onClose}
          />

          {mode === 'list' && paired && (
            <View style={{ marginBottom: space.md, alignItems: 'flex-end' }}>
              <Press
                onPress={() => { setScannerError(null); setShowScannerSettings((v) => !v); }}
                accessibilityRole="button"
                accessibilityState={{ expanded: showScannerSettings }}
                hitSlop={8}
                style={s.settingsToggle}
              >
                <Icon name="sliders" color={color.emerald} size={16} />
                <Text style={[type.footnote, { color: color.emerald, fontWeight: '700' }]}>
                  {showScannerSettings ? 'Hide scanner settings' : 'Scanner settings'}
                </Text>
              </Press>
            </View>
          )}

          {(!paired || showScannerSettings) && (
            <Glass style={{ marginBottom: space.md }}>
              <View style={{ gap: space.sm }}>
                <Text style={[type.headline, { color: color.ink }]}>Scanner connection</Text>
                <TextInput
                  style={s.input}
                  value={scannerDraft.baseUrl}
                  onChangeText={(v) => setScannerDraft((d) => ({ ...d, baseUrl: v }))}
                  placeholder="http://192.168.1.20:8000"
                  placeholderTextColor={color.inkFaint}
                  autoCapitalize="none"
                  autoCorrect={false}
                  keyboardType="url"
                  accessibilityLabel="Scanner address"
                />
                <TextInput
                  style={s.input}
                  value={scannerDraft.token}
                  onChangeText={(v) => setScannerDraft((d) => ({ ...d, token: v }))}
                  placeholder="Scanner pairing token"
                  placeholderTextColor={color.inkFaint}
                  autoCapitalize="none"
                  autoCorrect={false}
                  secureTextEntry
                  accessibilityLabel="Scanner pairing token"
                />
                <Text style={[type.caption, { color: color.inkMuted }]}>
                  Run &quot;python -m testbench&quot; on the scanner; it prints both values. Used for plate scans, saved plates, and meal backup.
                </Text>
                {scannerError && (
                  <Text style={[type.footnote, { color: color.danger }]} accessibilityRole="alert">
                    {scannerError}
                  </Text>
                )}
                <Button label="Save & connect" onPress={saveScannerSettings} />
              </View>
            </Glass>
          )}

          {error && (
            <Banner
              tone="danger"
              title="Could not reach plate registry"
              body={error}
              action={mode === 'list' && paired ? { label: 'Retry', onPress: () => loadPlates() } : undefined}
            />
          )}

          {mode === 'list' && paired && (
            <View style={{ gap: space.md }}>
              {loading ? (
                <Glass>
                  <View style={s.centerRow}>
                    <ActivityIndicator color={color.emerald} />
                    <Text style={[type.body, { color: color.inkMuted }]}>Loading saved plates…</Text>
                  </View>
                </Glass>
              ) : plates.length === 0 ? (
                <EmptyState
                  title="No saved plates"
                  body="Register an empty plate once so scans subtract its exact weight and measure food area in cm²."
                  action={{ label: 'Register a plate', onPress: () => openForm() }}
                />
              ) : (
                <>
                  {plates.map((p, i) => {
                    const diam = formatPlateDiameter(p.diameter_mm);
                    return (
                      <StaggerCard key={p.id} index={i}>
                        <Glass>
                          <View style={s.plateRow}>
                            <View style={{ flex: 1, gap: 2 }}>
                              <Text style={[type.headline, { color: color.ink }]}>{p.name}</Text>
                              <Text style={[type.footnote, { color: color.inkMuted, fontVariant: ['tabular-nums'] }]}>
                                {p.weight_g} g{diam ? ` · ${diam} diameter` : ''}
                              </Text>
                            </View>
                            <Press
                              onPress={() => confirmDelete(p.name, () => handleDeleteSaved(p.id))}
                              disabled={busy}
                              accessibilityRole="button"
                              accessibilityLabel={`Delete ${p.name}`}
                              accessibilityState={{ disabled: busy }}
                              style={s.iconBtn}
                            >
                              <Icon name="trash" color={color.danger} size={20} />
                            </Press>
                          </View>
                        </Glass>
                      </StaggerCard>
                    );
                  })}
                  <Button
                    label="Register a plate"
                    icon="plate"
                    onPress={() => openForm()}
                    disabled={busy}
                    style={{ marginTop: space.xs }}
                  />
                </>
              )}
            </View>
          )}

          {mode === 'form' && (
            <Card variant="outline" size="md" className="gap-3">
              {formHint && <Text style={[type.footnote, { color: color.warn }]}>{formHint}</Text>}
              <View style={{ gap: space.xs }}>
                <Text style={[type.footnote, { color: color.ink, fontWeight: '600' }]}>Plate name</Text>
                <TextInput
                  style={s.input}
                  value={name}
                  onChangeText={setName}
                  placeholder="e.g. White dinner plate"
                  placeholderTextColor={color.inkFaint}
                  maxLength={60}
                  accessibilityLabel="Plate name"
                />
              </View>
              <View style={{ gap: space.xs }}>
                <Text style={[type.footnote, { color: color.ink, fontWeight: '600' }]}>Diameter in cm (optional)</Text>
                <TextInput
                  style={s.input}
                  value={diameterCm}
                  onChangeText={setDiameterCm}
                  placeholder="e.g. 26"
                  placeholderTextColor={color.inkFaint}
                  keyboardType="decimal-pad"
                  accessibilityLabel="Plate diameter in centimeters"
                />
                <Text style={[type.caption, { color: color.inkMuted }]}>
                  Used to show food coverage in cm² on scan charts.
                </Text>
              </View>
              {formErrors.map((msg) => (
                <Text key={msg} style={[type.footnote, { color: color.danger }]} accessibilityRole="alert">
                  {msg}
                </Text>
              ))}
              <Button
                label={busy ? 'Starting…' : 'Start registration'}
                icon="plate"
                onPress={startRegistration}
                disabled={busy}
              />
              <Button
                variant="ghost"
                label="Back to plates"
                onPress={() => { setMode('list'); setError(null); }}
                disabled={busy}
              />
            </Card>
          )}

          {mode === 'waiting' && (
            <Glass variant="hero">
              <View style={{ gap: space.md, alignItems: 'center' }}>
                <ActivityIndicator size="large" color={color.emerald} />
                <Text style={[type.title, { color: color.ink, textAlign: 'center' }]}>
                  {reg?.status === 'processing' ? 'Measuring plate…' : 'Place the empty plate'}
                </Text>
                <Text style={[type.body, { color: color.inkMuted, textAlign: 'center' }]}>
                  {reg?.status === 'processing'
                    ? `${reg.weight_g != null ? `${reg.weight_g} g detected. ` : ''}Saving plate profile…`
                    : 'Set the empty plate flat on the scale under the camera.'}
                </Text>
                {reg?.status !== 'processing' && (
                  <Text style={[type.number, { color: color.emerald, fontVariant: ['tabular-nums'] }]}>
                    {secondsLeft} s remaining
                  </Text>
                )}
                {reg?.status !== 'processing' && (
                  <Button
                    variant="secondary"
                    label="Cancel"
                    onPress={cancelWaiting}
                    disabled={busy}
                    style={{ alignSelf: 'stretch', marginTop: space.xs }}
                  />
                )}
              </View>
            </Glass>
          )}

          {mode === 'done' && reg?.plate && (
            <Animated.View style={{ transform: [{ scale: pulse }] }}>
              <Glass variant="hero">
                <View style={{ gap: space.md, alignItems: 'center' }}>
                  <View style={s.doneBadge}>
                    <Icon name="check" color={color.ok} size={24} />
                  </View>
                  <Text style={[type.headline, { color: color.ink, textAlign: 'center' }]}>{reg.plate.name}</Text>
                  <Text style={[type.display, { color: color.ink, fontVariant: ['tabular-nums'] }]}>
                    {reg.plate.weight_g} g
                  </Text>
                  {formatPlateDiameter(reg.plate.diameter_mm) && (
                    <Text style={[type.footnote, { color: color.inkMuted, fontVariant: ['tabular-nums'] }]}>
                      {formatPlateDiameter(reg.plate.diameter_mm)} diameter
                    </Text>
                  )}
                  <Text style={[type.footnote, { color: color.inkMuted, textAlign: 'center' }]}>
                    Verify the saved weight. If the plate was bumped or not empty, redo or delete it.
                  </Text>
                  <Button label="Done" icon="check" onPress={finishDone} disabled={busy} style={{ alignSelf: 'stretch' }} />
                  <Button variant="secondary" label="Redo" icon="refresh" onPress={handleRedoDone} disabled={busy} style={{ alignSelf: 'stretch' }} />
                  <Button variant="danger" label="Delete plate" icon="trash" onPress={handleDeleteDone} disabled={busy} style={{ alignSelf: 'stretch' }} />
                </View>
              </Glass>
            </Animated.View>
          )}

          {mode === 'failed' && (
            <View style={{ gap: space.md }}>
              <Banner
                tone={reg?.status === 'expired' ? 'warn' : 'danger'}
                title={reg?.status === 'expired' ? 'Registration timed out' : 'Registration failed'}
                body={reg?.status === 'expired'
                  ? 'No empty plate was placed within 2 minutes. No plate was saved.'
                  : (reg?.error?.message || 'Could not capture the plate. Center it on the scale and try again.')}
              />
              <Button label="Try again" icon="refresh" onPress={() => openForm(name, diameterCm)} />
              <Button variant="ghost" label="Back to plates" onPress={() => { setReg(null); setMode('list'); loadPlates(); }} />
            </View>
          )}
        </ScrollView>
        </KeyboardAvoidingView>
      </SafeAreaView>
    </Backdrop>
  );
}

const s = StyleSheet.create({
  centerRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: space.md, paddingVertical: space.md },
  plateRow: { flexDirection: 'row', alignItems: 'center', gap: space.md },
  iconBtn: { width: MIN_TOUCH, height: MIN_TOUCH, borderRadius: MIN_TOUCH / 2, alignItems: 'center', justifyContent: 'center', backgroundColor: tone.danger.bg },
  input: {
    minHeight: MIN_TOUCH,
    borderWidth: 1,
    borderColor: color.track,
    borderRadius: radius.md,
    backgroundColor: 'rgba(255,255,255,0.85)',
    paddingHorizontal: space.md,
    paddingVertical: space.sm,
    ...type.body,
    color: color.ink,
  },
  doneBadge: {
    width: MIN_TOUCH,
    height: MIN_TOUCH,
    borderRadius: MIN_TOUCH / 2,
    backgroundColor: tone.ok.bg,
    alignItems: 'center',
    justifyContent: 'center',
  },
  settingsToggle: {
    minHeight: MIN_TOUCH,
    paddingHorizontal: space.md,
    borderRadius: radius.md,
    backgroundColor: tone.ok.bg,
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.xs,
  },
});
