import AsyncStorage from '@react-native-async-storage/async-storage';
import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator, Alert, Keyboard, Platform, ScrollView, StyleSheet, Text, TextInput, View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { ask, formatToolsUsed, HISTORY_MESSAGES } from '../ai/assistant';
import { createGatewayProvider, createMockProvider, newId } from '../ai/providers';
import { AI_SETTINGS_KEY, parseAiSettings, PRESET_HOST, PRESET_TOKEN } from '../data/scanClient';
import { createNutritionTools } from '../domain/nutritionTools';
import { ChartView } from './Charts';
import Animated, { Easing, useAnimatedKeyboard, useAnimatedStyle, useSharedValue, withTiming } from 'react-native-reanimated';
import { Banner, Chip, FadeInUp, Icon, Press, Screen, SheetHeader, TAB_BAR_HEIGHT } from './components';
import { elevation, MIN_TOUCH, useTheme } from './theme';

// The laptop's address and token are preset (DietaryApp/.env.local); unreachable -> built-in answers.
const CONNECTION = { baseUrl: PRESET_HOST && `${PRESET_HOST}:8100`, token: PRESET_TOKEN };
const CHAT_GAP = 48;   // clear space between the last answer and the floating input
const STARTERS = ['Analyze my week', 'Chart my protein this week', 'Compare this week and last week', 'Suggest a meal'];

// Apple's UIKit keyboard curve (curve 7) for synchronous iOS keyboardWillShow/Hide tracking.
const IOS_KEYBOARD_EASING = Easing.bezier(0.38, 0.7, 0.125, 1);

function useAndroidKeyboardHeight() {
  // Expo SDK 58 runs edge-to-edge on Android; keep WindowInsetsAnimationCompat IME inset raw from frame 0.
  const keyboard = useAnimatedKeyboard({
    isStatusBarTranslucentAndroid: true,
    isNavigationBarTranslucentAndroid: true,
  });
  return keyboard.height;
}

function useIosKeyboardHeight() {
  const height = useSharedValue(0);
  useEffect(() => {
    const move = (to, duration) => {
      height.value = !duration || duration <= 0
        ? to
        : withTiming(to, { duration, easing: IOS_KEYBOARD_EASING });
    };
    const s1 = Keyboard.addListener('keyboardWillShow', (e) => move(e?.endCoordinates?.height ?? 0, e?.duration ?? 250));
    const s2 = Keyboard.addListener('keyboardWillHide', (e) => move(0, e?.duration ?? 250));
    return () => { s1.remove(); s2.remove(); };
  }, [height]);
  return height;
}

const useKeyboardHeight = Platform.OS === 'ios' ? useIosKeyboardHeight : useAndroidKeyboardHeight;

export default function AssistantScreen({ repo, today, displayName = null, onClose, embedded = false }) {
  const { colors, radius, space, type } = useTheme();
  const insets = useSafeAreaInsets();
  // The input sits just above the fixed bottom tab bar and is pushed rigidly 1:1 once the keyboard reaches it.
  const barTop = TAB_BAR_HEIGHT + Math.max(insets.bottom, space.sm);
  const [inputH, setInputH] = useState(MIN_TOUCH);
  const inputBottom = embedded ? barTop + space.sm : Math.max(insets.bottom, space.md);
  const restingOffset = Math.max(0, inputBottom - space.sm);
  const kbHeight = useKeyboardHeight();
  const liftStyle = useAnimatedStyle(() => {
    const k = Math.max(0, kbHeight.value);
    const lift = Math.max(0, k - restingOffset);
    return { transform: [{ translateY: -lift }] };
  });
  // Empty state sits centered in the ScrollView; counter half the ScrollView's -lift so it stays centered above the keyboard without clipping under the header.
  const emptyCounterStyle = useAnimatedStyle(() => {
    const k = Math.max(0, kbHeight.value);
    const lift = Math.max(0, k - restingOffset);
    return { transform: [{ translateY: lift * 0.5 }] };
  });
  const tailHeight = inputBottom + inputH + CHAT_GAP;
  const [messages, setMessages] = useState([]);
  const [conversationId, setConversationId] = useState(() => newId());
  const [input, setInput] = useState('');
  const [busy, setBusy] = useState(false);
  const [storageError, setStorageError] = useState(false);
  const [openFacts, setOpenFacts] = useState({});
  const abortRef = useRef(null);
  const scrollRef = useRef(null);
  const todayRef = useRef(today);
  todayRef.current = today;

  const [aiConn, setAiConn] = useState(CONNECTION);
  const tools = useMemo(() => createNutritionTools({ repo, today: () => todayRef.current }), [repo]);
  const mock = useMemo(() => createMockProvider({ today: () => todayRef.current }), []);
  const provider = useMemo(() => createGatewayProvider(aiConn), [aiConn]);

  useEffect(() => {
    let cancelled = false;
    AsyncStorage.getItem(AI_SETTINGS_KEY)
      .then((raw) => {
        const parsed = parseAiSettings(raw);
        if (!cancelled && parsed) setAiConn(parsed);
      })
      .catch(() => {});
    return () => { cancelled = true; };
  }, []);

  useEffect(() => () => abortRef.current?.abort(), [repo]);

  useEffect(() => {
    if (messages.length > 0 || busy) {
      scrollRef.current?.scrollToEnd({ animated: true });
    }
  }, [messages.length, busy]);

  const add = (cid, msg) => {
    setMessages((ms) => [...ms, msg]);
    repo.appendAssistantMessage(cid, msg.role, msg).catch(() => setStorageError(true));
  };

  const send = async (text) => {
    const question = String(text).trim().slice(0, 500);
    if (!question || busy) return;
    setInput('');
    const cid = conversationId ?? newId();
    setConversationId(cid);
    const history = messages.slice(-HISTORY_MESSAGES).map((m) => ({ role: m.role, content: m.text }));
    add(cid, { role: 'user', text: question });
    const ac = new AbortController();
    abortRef.current = ac;
    setBusy(true);
    try {
      const r = await ask({ provider, fallbackProvider: mock, tools, question, history, today: todayRef.current, displayName, signal: ac.signal, requestId: newId() });
      add(cid, { role: 'assistant', question, text: r.text, facts: r.facts, tools: r.tools, charts: r.charts, notes: r.notes, source: r.source, notice: r.notice, errorCode: r.errorCode, followUps: r.followUps });
    } catch (e) {
      const cancelled = e?.code === 'cancelled';
      if (!cancelled) console.error('assistant failed:', e?.message);
      add(cid, { role: 'assistant', question, text: cancelled ? 'Cancelled.' : 'Something went wrong while reading your diary.', errorCode: cancelled ? 'cancelled' : 'internal' });
    } finally {
      abortRef.current = null;
      setBusy(false);
    }
  };

  const clear = () => Alert.alert('Clear conversation?', 'Deletes this conversation from this device. Your meals are not affected.', [
    { text: 'Cancel', style: 'cancel' },
    {
      text: 'Clear',
      style: 'destructive',
      onPress: () => repo.clearConversations()
        .then(() => { setMessages([]); setConversationId(newId()); setStorageError(false); })
        .catch(() => setStorageError(true)),
    },
  ]);

  // Your question: a compact bubble on the right. The answer: full-width text on the page (no bubble), with
  // charts, diary figures and notes laid out as sections under it.
  const bubble = (m, key) => {
    if (m.role === 'user') {
      return (
        <View key={key} style={[s.userBubble, { borderRadius: radius.lg, paddingHorizontal: space.md, paddingVertical: space.sm, backgroundColor: colors.surface, borderColor: colors.border }]}>
          <Text style={[type.body, { color: colors.text }]}>{m.text}</Text>
        </View>
      );
    }
    const toolLine = m.errorCode === 'cancelled' || m.errorCode === 'internal' ? '' : formatToolsUsed(m.tools);
    return (
      <View key={key} style={[s.answer, { gap: space.md, paddingVertical: space.xs }]}>
        {!!m.notice && (
          <View style={[s.inlineRow, { gap: space.xs }]}>
            <Icon name="alert" color={colors.status.warning} size={15} />
            <Text style={[type.caption, { color: colors.status.warning, fontWeight: '700', flex: 1 }]}>{m.notice}</Text>
          </View>
        )}
        <Text style={[type.body, s.answerText, { color: colors.text }]} selectable>{m.text}</Text>
        {(m.charts ?? []).map((c, i) => (
          <View key={i} style={[s.panel, { backgroundColor: colors.surface, borderColor: colors.border, borderRadius: radius.lg, padding: space.md }]}>
            <ChartView chart={c} />
          </View>
        ))}
        {!!m.facts && (
          <View style={[s.panel, { borderColor: colors.border, borderRadius: radius.lg }]}>
            <Press onPress={() => setOpenFacts((o) => ({ ...o, [key]: !o[key] }))} accessibilityRole="button" accessibilityState={{ expanded: !!openFacts[key] }} style={[s.inlineRow, { gap: space.sm, padding: space.md }]}>
              <Icon name="chart" color={colors.accentText} size={16} />
              <Text style={[type.footnote, { color: colors.text, fontWeight: '700', flex: 1 }]}>Figures from your diary</Text>
              <Icon name={openFacts[key] ? 'chevronDown' : 'chevronRight'} color={colors.textSecondary} size={16} />
            </Press>
            {openFacts[key] && (
              <Text style={[type.caption, { color: colors.text, paddingHorizontal: space.md, paddingBottom: space.md, fontVariant: ['tabular-nums'] }]} selectable>{m.facts}</Text>
            )}
          </View>
        )}
        {(m.notes ?? []).length > 0 && (
          <View style={{ gap: space.xs }}>
            {m.notes.map((n) => (
              <View key={n} style={[s.noteRow, { gap: space.sm }]}>
                <View style={[s.noteDot, { backgroundColor: colors.textMuted }]} />
                <Text style={[type.caption, { color: colors.textSecondary, flex: 1 }]}>{n}</Text>
              </View>
            ))}
          </View>
        )}
        {(!!toolLine || (!!m.errorCode && m.question && !busy)) && (
          <View style={[s.metaRow, { gap: space.sm }]}>
            <Text style={[type.caption, { flex: 1, color: colors.textMuted }]}>{toolLine}</Text>
            {!!m.errorCode && m.question && !busy && (
              <Press onPress={() => send(m.question)} accessibilityRole="button" hitSlop={{ top: 10, bottom: 10, left: 8, right: 8 }} style={[s.inlineRow, { gap: space.xs }]}>
                <Icon name="refresh" color={colors.accentText} size={15} />
                <Text style={[type.footnote, { color: colors.accentText, fontWeight: '700' }]}>Retry</Text>
              </Press>
            )}
          </View>
        )}
      </View>
    );
  };

  return (
    <Screen padded={false} edges={['top', 'left', 'right']}>
      <View style={{ flex: 1 }}>
        <View style={{ paddingHorizontal: space.lg, paddingTop: space.md, gap: space.xs }}>
          <View style={[s.inlineRow, { gap: space.sm }]}>
            <View style={{ flex: 1 }}>
              {embedded ? (
                <Text style={[type.title, { color: colors.text }]} accessibilityRole="header">Assistant</Text>
              ) : (
                <SheetHeader title="Nutrition assistant" onClose={onClose} />
              )}
            </View>
            {messages.length > 0 && (
              <Press onPress={clear} disabled={busy} accessibilityRole="button" accessibilityLabel="Clear conversation" accessibilityState={{ disabled: busy }} style={s.linkBtn}>
                <Icon name="trash" color={colors.textSecondary} size={18} />
              </Press>
            )}
          </View>
          {storageError && <Banner title="History unavailable" body="Conversation history could not be read or saved on this device; answers still work." />}
        </View>

        <View style={{ flex: 1, overflow: 'hidden' }}>
          <Animated.View style={[{ flex: 1 }, liftStyle]}>
            <ScrollView
              ref={scrollRef}
              style={{ flex: 1 }}
              keyboardShouldPersistTaps="handled"
              keyboardDismissMode="on-drag"
              contentContainerStyle={{ flexGrow: 1, justifyContent: messages.length === 0 ? 'center' : 'flex-end', padding: space.lg, gap: space.sm, paddingBottom: 0 }}
            >
              {messages.length === 0 && (
                <Animated.View style={emptyCounterStyle}>
                  <FadeInUp index={0}>
                    <View>
                      <View style={[s.empty, { paddingVertical: space.md }]}>
                        <Text style={[type.headline, { color: colors.text }]}>Ask about your meals</Text>
                        <Text style={[type.footnote, { color: colors.textSecondary, textAlign: 'center', marginTop: space.xs }]}>
                          Answers and charts come from meals saved on this device, with every figure checked against your diary.
                        </Text>
                        <View style={[s.row, { gap: space.sm, justifyContent: 'center', marginTop: space.md }]}>
                          {STARTERS.map((q) => <Chip key={q} label={q} onPress={() => send(q)} disabled={busy} />)}
                        </View>
                      </View>
                    </View>
                  </FadeInUp>
                </Animated.View>
              )}
              {messages.map((m, i) => (
                <FadeInUp key={`${i}-${m.role}`} index={0} distance={8}>
                  {bubble(m, `${i}-${m.role}`)}
                </FadeInUp>
              ))}
              {busy && (
                <View style={[s.inlineRow, { gap: space.sm, paddingVertical: space.xs }]}>
                  <ActivityIndicator size="small" color={colors.primary} />
                  <Text style={[type.footnote, { color: colors.textSecondary }]}>Checking your meals…</Text>
                </View>
              )}
              <View style={{ height: tailHeight }} />
            </ScrollView>
          </Animated.View>
        </View>

        {/* Floats over the chat: messages scroll behind it (and behind the tab bar); the content padding lets the last one clear it. */}
        <Animated.View onLayout={(e) => setInputH(e.nativeEvent.layout.height)} style={[s.inputFloat, { left: space.lg, right: space.lg, bottom: inputBottom }, liftStyle]}>
          {/* One pill: the question field with the send / stop button inside it. */}
          <View style={[s.inputPill, { borderColor: colors.border, borderRadius: radius.pill, backgroundColor: colors.surface, ...elevation.raised }]}>
            <TextInput
              style={[s.input, { paddingLeft: space.md, paddingVertical: space.sm, ...type.body, color: colors.text }]}
              value={input}
              onChangeText={setInput}
              placeholder="Ask about your nutrition…"
              placeholderTextColor={colors.textMuted}
              editable={!busy}
              onSubmitEditing={() => send(input)}
              returnKeyType="send"
              maxLength={500}
              accessibilityLabel="Question"
            />
            <Press
              style={[s.sendBtn, { backgroundColor: busy ? colors.tone.danger.bg : colors.primary, opacity: busy || input.trim() ? 1 : 0.35 }]}
              pressedStyle={{ opacity: 0.75 }}
              onPress={busy ? () => abortRef.current?.abort() : () => send(input)}
              disabled={!busy && !input.trim()}
              hitSlop={6}
              accessibilityRole="button"
              accessibilityState={{ disabled: !busy && !input.trim() }}
              accessibilityLabel={busy ? 'Stop' : 'Send'}
            >
              <Icon name={busy ? 'stop' : 'arrowUp'} color={busy ? colors.tone.danger.fg : colors.onPrimary} size={20} />
            </Press>
          </View>
        </Animated.View>
      </View>
    </Screen>
  );
}

const s = StyleSheet.create({
  linkBtn: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', minWidth: MIN_TOUCH, minHeight: MIN_TOUCH, gap: 4 },
  row: { flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap' },
  empty: { alignItems: 'center' },
  userBubble: { alignSelf: 'flex-end', maxWidth: '85%', borderWidth: StyleSheet.hairlineWidth },
  answer: { alignSelf: 'stretch' },
  answerText: { lineHeight: 24 },
  panel: { borderWidth: StyleSheet.hairlineWidth, overflow: 'hidden' },
  noteRow: { flexDirection: 'row', alignItems: 'flex-start' },
  noteDot: { width: 4, height: 4, borderRadius: 2, marginTop: 7 },
  inlineRow: { flexDirection: 'row', alignItems: 'center' },
  metaRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  inputFloat: { position: 'absolute' },
  inputPill: { flexDirection: 'row', alignItems: 'center', borderWidth: 1, paddingRight: 5 },
  input: { flex: 1, minHeight: MIN_TOUCH },
  sendBtn: { width: 40, height: 40, borderRadius: 20, justifyContent: 'center', alignItems: 'center' },
});
