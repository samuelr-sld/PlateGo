import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator, Alert, Animated, Easing, Image, Keyboard, KeyboardAvoidingView, Platform,
  ScrollView, StyleSheet, Text, TextInput, View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { formatPlateDiameter, requestScannerShutdown, SHUTDOWN_MESSAGES, validatePlateRegistration } from '../domain/plates';
import { Banner, Button, Card, EmptyState, fmt, Icon, Press, Screen, SheetHeader, TAB_BAR_CLEARANCE, useReduceMotion } from './glass';
import { MIN_TOUCH, motion, radius, space, type, useTheme } from './theme';

const REGISTRATION_SECONDS = 120;

const describePlatesError = (err) => {
  const msg = String(err?.message ?? err ?? '').trim();
  if (!msg || /network request failed|failed to fetch|abort|timeout/i.test(msg)) {
    return 'Make sure the scanner is on and Tailscale is connected.';
  }
  return msg;
};

const confirmDelete = (name, onYes) => {
  const title = `Delete "${name}"?`;
  const msg = 'Future scans will no longer recognize this plate automatically.';
  if (Platform.OS === 'web') {
    if (globalThis.confirm?.(`${title}\n\n${msg}`)) onYes();
    return;
  }
  Alert.alert(title, msg, [{ text: 'Cancel', style: 'cancel' }, { text: 'Delete', style: 'destructive', onPress: onYes }]);
};

const confirmShutdown = ({ title, message, cancelLabel, confirmLabel }) => new Promise((resolve) => {
  if (Platform.OS === 'web') {
    resolve(Boolean(globalThis.confirm?.(`${title}\n\n${message}`)));
    return;
  }
  Alert.alert(
    title,
    message,
    [
      { text: cancelLabel, style: 'cancel', onPress: () => resolve(false) },
      { text: confirmLabel, style: 'destructive', onPress: () => resolve(true) },
    ],
    { cancelable: true, onDismiss: () => resolve(false) },
  );
});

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

const PlateThumbnail = ({ source, plateName, size = 56, style }) => {
  const { colors } = useTheme();
  const [failed, setFailed] = useState(false);
  const uri = source?.uri ?? null;

  useEffect(() => {
    setFailed(false);
  }, [uri]);

  const showImage = Boolean(uri && !failed);
  return (
    <View
      accessible
      accessibilityRole="image"
      accessibilityLabel={plateName ? `${plateName} plate photo` : 'Plate photo'}
      style={[
        {
          width: size,
          height: size,
          borderRadius: size >= 100 ? radius.lg : radius.md,
          borderCurve: 'continuous',
          backgroundColor: colors.tone.neutral.bg,
          borderWidth: 1,
          borderColor: colors.border,
          overflow: 'hidden',
          alignItems: 'center',
          justifyContent: 'center',
        },
        style,
      ]}
    >
      {showImage ? (
        <Image
          source={source}
          resizeMode="contain"
          onError={() => setFailed(true)}
          accessible={false}
          style={{ width: '100%', height: '100%' }}
        />
      ) : (
        <Icon name="plate" color={colors.tone.neutral.fg} size={Math.round(size * 0.44)} />
      )}
    </View>
  );
};

export default function PlatesScreen({ getClient, onScannerShutdown, onClose }) {
  return <PlatesContent getClient={getClient} onScannerShutdown={onScannerShutdown} onClose={onClose} />;
}

function PlatesContent({ getClient, onScannerShutdown, onClose }) {
  const insets = useSafeAreaInsets();
  const { colors } = useTheme();
  const s = useMemo(() => makeStyles(colors), [colors]);
  const noMotion = useReduceMotion();
  const [mode, setMode] = useState('list'); // 'list' | 'waiting' | 'done' | 'failed'
  const [client, setClient] = useState(null);
  const [paired, setPaired] = useState(true);
  const [plates, setPlates] = useState([]);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  const [shuttingDown, setShuttingDown] = useState(false);
  const [shutdownError, setShutdownError] = useState(null);
  const [androidKbH, setAndroidKbH] = useState(0);

  useEffect(() => {
    if (Platform.OS !== 'android') return undefined;
    const s1 = Keyboard.addListener('keyboardDidShow', (e) => setAndroidKbH(e?.endCoordinates?.height ?? 0));
    const s2 = Keyboard.addListener('keyboardDidHide', () => setAndroidKbH(0));
    return () => { s1.remove(); s2.remove(); };
  }, []);

  const [name, setName] = useState('');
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
      setShuttingDown(false);
    } catch (e) {
      setError(describePlatesError(e));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      const c = await getClientRef.current().catch(() => null);
      if (cancelled) return;
      if (!c) {
        setPaired(false);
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

  const retryConnect = async () => {
    setLoading(true);
    const c = await getClientRef.current().catch(() => null);
    if (!c) { setLoading(false); return; }
    setPaired(true);
    setClient(c);
    clientRef.current = c;
    await loadPlates(c);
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
          setName('');
          setFormErrors([]);
          setError(null);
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

  const startRegistration = async () => {
    if (!client || busy) return;
    setBusy(true);
    setError(null);
    setFormErrors([]);
    try {
      const started = await client.startPlateRegistration();
      startedAtRef.current = Date.now();
      setSecondsLeft(REGISTRATION_SECONDS);
      setReg(started);
      setName('');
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
      setName('');
      setFormErrors([]);
      const started = await client.startPlateRegistration();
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

  const handleDeleteDone = async () => {
    const saved = reg?.plate;
    if (!saved) return;
    await handleDeleteSaved(saved.id);
    setReg(null);
    setName('');
    setFormErrors([]);
    setMode('list');
    await loadPlates();
  };

  const handleSaveDone = async () => {
    const saved = reg?.plate;
    if (!saved || !client) return;
    const check = validatePlateRegistration({ name });
    setFormErrors(check.errors);
    if (check.errors.length) return;
    setBusy(true);
    setError(null);
    try {
      await client.renamePlate(saved.id, check.value.name);
      setReg(null);
      setName('');
      setFormErrors([]);
      setMode('list');
      await loadPlates();
    } catch (e) {
      setError(e.message);
    } finally {
      setBusy(false);
    }
  };

  const handleShutdownScanner = async () => {
    if (!client || busy || shuttingDown) return;
    const res = await requestScannerShutdown({
      confirm: confirmShutdown,
      shutdown: async () => {
        setBusy(true);
        setShutdownError(null);
        try {
          return await client.shutdownScanner();
        } finally {
          setBusy(false);
        }
      },
    });
    if (res.status === 'shutting_down') {
      setShuttingDown(true);
      setError(null);
      setShutdownError(null);
      onScannerShutdown?.();
    } else if (res.status === 'error') {
      setShutdownError(res.message);
    }
  };

  return (
    <Screen edges={onClose ? ['top', 'bottom'] : ['top']}>
        <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
          <ScrollView
            contentContainerStyle={{
              padding: space.lg,
              paddingBottom: (onClose ? Math.max(insets.bottom, space.xl) : TAB_BAR_CLEARANCE + insets.bottom) + androidKbH,
            }}
            keyboardShouldPersistTaps="handled"
          >
          {onClose ? (
            <SheetHeader title={mode === 'list' ? 'Saved plates' : 'Register a plate'} onClose={onClose} />
          ) : (
            <Text style={[type.title, { color: colors.text, marginBottom: space.md }]} accessibilityRole="header">
              {mode === 'list' ? 'Plates' : 'Register a plate'}
            </Text>
          )}

          {!paired && !shuttingDown && (
            <Banner
              tone="danger"
              title="Can't reach PlateGo"
              body="Make sure the scanner is on and Tailscale is connected."
              action={{ label: 'Retry', onPress: retryConnect }}
            />
          )}

          {shuttingDown && (
            <Banner
              tone="info"
              title="Scanner is turning off"
              body={SHUTDOWN_MESSAGES.shuttingDown}
              action={paired ? { label: 'Check again', onPress: () => loadPlates() } : undefined}
            />
          )}

          {error && !shuttingDown && (
            <Banner
              tone="danger"
              title="Scanner offline"
              body={error}
              action={paired ? { label: 'Retry', onPress: () => loadPlates() } : undefined}
            />
          )}

          {mode === 'list' && paired && (
            <View style={{ gap: space.md }}>
              {loading ? (
                <Card>
                  <View style={s.centerRow}>
                    <ActivityIndicator color={colors.accentText} />
                    <Text style={[type.body, { color: colors.textSubtle }]}>Loading saved plates…</Text>
                  </View>
                </Card>
              ) : !error && plates.length === 0 ? (
                <EmptyState
                  title="No saved plates"
                  body="Register an empty plate once so scans subtract its exact weight and measure food area in cm²."
                  action={!shuttingDown ? { label: busy ? 'Starting…' : 'Register a plate', onPress: startRegistration } : undefined}
                />
              ) : plates.length > 0 ? (
                <>
                  {plates.map((p, i) => {
                    const diam = formatPlateDiameter(p.diameter_mm);
                    return (
                      <StaggerCard key={p.id} index={i}>
                        <Card>
                          <View style={s.plateRow}>
                            <PlateThumbnail
                              source={client?.plateImageSource?.(p.image_url) ?? null}
                              plateName={p.name}
                              size={56}
                            />
                            <View style={{ flex: 1, gap: 2 }}>
                              <Text style={[type.headline, { color: colors.text }]}>{p.name}</Text>
                              <Text style={[type.footnote, { color: colors.textSubtle, fontVariant: ['tabular-nums'] }]}>
                                {fmt(p.weight_g)} g{diam ? ` · ${diam} diameter` : ''}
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
                              <Icon name="trash" color={colors.status.error} size={20} />
                            </Press>
                          </View>
                        </Card>
                      </StaggerCard>
                    );
                  })}
                  <Button
                    label={busy ? 'Starting…' : 'Register a plate'}
                    icon="plate"
                    onPress={startRegistration}
                    disabled={busy || shuttingDown}
                    style={{ marginTop: space.xs }}
                  />
                </>
              ) : null}
              {!loading && (
                <Card>
                  <View style={{ gap: space.sm }}>
                    <Text style={[type.headline, { color: colors.text }]}>Scanner</Text>
                    <Text style={[type.footnote, { color: colors.textSubtle }]}>
                      {shuttingDown
                        ? SHUTDOWN_MESSAGES.shuttingDown
                        : 'Safely shut down the Raspberry Pi before unplugging its power.'}
                    </Text>
                    {shutdownError && !shuttingDown && (
                      <Text style={[type.footnote, { color: colors.status.error }]} accessibilityRole="alert">
                        {shutdownError}
                      </Text>
                    )}
                    <Button
                      variant="danger"
                      label={shuttingDown ? 'Turning off…' : 'Turn off scanner'}
                      onPress={handleShutdownScanner}
                      disabled={busy || shuttingDown || !client}
                    />
                  </View>
                </Card>
              )}
            </View>
          )}

          {mode === 'waiting' && (
            <Card variant="hero">
              <View style={{ gap: space.md, alignItems: 'center' }}>
                <ActivityIndicator size="large" color={colors.accentText} />
                <Text style={[type.title, { color: colors.text, textAlign: 'center' }]}>
                  {reg?.status === 'processing' ? 'Measuring plate…' : 'Place the empty plate'}
                </Text>
                <Text style={[type.body, { color: colors.textSubtle, textAlign: 'center' }]}>
                  {reg?.status === 'processing'
                    ? `${reg.weight_g != null ? `${reg.weight_g} g detected. ` : ''}Saving plate profile…`
                    : 'Set the empty plate flat on the scale under the camera.'}
                </Text>
                {reg?.status !== 'processing' && (
                  <Text style={[type.number, { color: colors.accentText, fontVariant: ['tabular-nums'] }]}>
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
            </Card>
          )}

          {mode === 'done' && reg?.plate && (
            <Animated.View style={{ transform: [{ scale: pulse }] }}>
              <Card variant="hero">
                <View style={{ gap: space.md, alignItems: 'center' }}>
                  <View style={s.doneThumbWrap}>
                    <PlateThumbnail
                      source={client?.plateImageSource?.(reg.plate.image_url) ?? null}
                      plateName={name.trim() || reg.plate.name}
                      size={128}
                    />
                    <View style={s.doneBadge}>
                      <Icon name="check" color={colors.status.success} size={18} />
                    </View>
                  </View>
                  <Text style={[type.display, { color: colors.text, fontVariant: ['tabular-nums'] }]}>
                    {reg.plate.weight_g} g
                  </Text>
                  {formatPlateDiameter(reg.plate.diameter_mm) && (
                    <Text style={[type.footnote, { color: colors.textSubtle, fontVariant: ['tabular-nums'] }]}>
                      {formatPlateDiameter(reg.plate.diameter_mm)} diameter
                    </Text>
                  )}
                  <Text style={[type.footnote, { color: colors.textSubtle, textAlign: 'center' }]}>
                    Verify the saved weight. If the plate was bumped or not empty, redo or delete it.
                  </Text>
                  <View style={{ gap: space.xs, alignSelf: 'stretch' }}>
                    <Text style={[type.footnote, { color: colors.text, fontWeight: '600' }]}>Plate name</Text>
                    <TextInput
                      style={s.input}
                      value={name}
                      onChangeText={(v) => { setName(v); if (formErrors.length) setFormErrors([]); }}
                      placeholder="e.g. White dinner plate"
                      placeholderTextColor={colors.textSecondary}
                      maxLength={60}
                      accessibilityLabel="Plate name"
                    />
                    {formErrors.map((msg) => (
                      <Text key={msg} style={[type.footnote, { color: colors.status.error }]} accessibilityRole="alert">
                        {msg}
                      </Text>
                    ))}
                  </View>
                  <Button label={busy ? 'Saving…' : 'Save'} icon="check" onPress={handleSaveDone} disabled={busy} style={{ alignSelf: 'stretch' }} />
                  <Button variant="secondary" label="Redo" icon="refresh" onPress={handleRedoDone} disabled={busy} style={{ alignSelf: 'stretch' }} />
                  <Button variant="danger" label="Delete plate" icon="trash" onPress={handleDeleteDone} disabled={busy} style={{ alignSelf: 'stretch' }} />
                </View>
              </Card>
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
              <Button label={busy ? 'Starting…' : 'Try again'} icon="refresh" onPress={startRegistration} disabled={busy} />
              <Button variant="ghost" label="Back to plates" onPress={() => { setReg(null); setMode('list'); loadPlates(); }} />
            </View>
          )}
        </ScrollView>
        </KeyboardAvoidingView>
    </Screen>
  );
}

const makeStyles = (colors) => StyleSheet.create({
  centerRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: space.md, paddingVertical: space.md },
  plateRow: { flexDirection: 'row', alignItems: 'center', gap: space.md },
  iconBtn: { width: MIN_TOUCH, height: MIN_TOUCH, borderRadius: MIN_TOUCH / 2, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.tone.danger.bg },
  input: {
    minHeight: MIN_TOUCH,
    borderWidth: 1,
    borderColor: colors.track,
    borderRadius: radius.md,
    backgroundColor: colors.elevated,
    paddingHorizontal: space.md,
    paddingVertical: space.sm,
    ...type.body,
    color: colors.text,
  },
  doneThumbWrap: { position: 'relative' },
  doneBadge: {
    position: 'absolute',
    right: -6,
    bottom: -6,
    width: 32,
    height: 32,
    borderRadius: 16,
    borderWidth: 2,
    borderColor: colors.surface,
    backgroundColor: colors.tone.ok.bg,
    alignItems: 'center',
    justifyContent: 'center',
  },
});
