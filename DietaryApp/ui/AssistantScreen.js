import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  StyleSheet, Text, View, ScrollView, SafeAreaView, TextInput, ActivityIndicator,
  KeyboardAvoidingView, Platform, Alert, AppState,
} from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { createNutritionTools } from '../domain/nutritionTools';
import { ask, HISTORY_MESSAGES } from '../ai/assistant';
import { createGatewayProvider, createMockProvider, normalizeBaseUrl, newId } from '../ai/providers';
import { ChartView } from './Charts';
import { Backdrop, Banner, Button, Chip, Glass, Icon, Press, SheetHeader } from './glass';
import { color, MIN_TOUCH, radius, space, tone, type } from './theme';

// Connection settings live apart from conversation records, so a token is never stored in a message.
// shortcut: AsyncStorage is plain text on the device; move the token to expo-secure-store before non-demo use.
const SETTINGS_KEY = 'platego.assistant.settings';
const DEFAULTS = { provider: 'laptop', baseUrl: '', token: '' };
const STARTERS = ['Analyze my week', 'Chart my protein this week', 'Compare this week and last week', 'Suggest a meal'];
const STATUS_COLOR = { checking: color.inkMuted, ok: color.ok, down: color.danger };

export default function AssistantScreen({ repo, today, onClose }) {
  const [settings, setSettings] = useState(null);
  const [draft, setDraft] = useState(DEFAULTS);
  const [showSettings, setShowSettings] = useState(false);
  const [status, setStatus] = useState({ state: 'checking', message: 'Checking…' });
  const [messages, setMessages] = useState([]);
  const [conversationId, setConversationId] = useState(null);
  const [input, setInput] = useState('');
  const [busy, setBusy] = useState(false);
  const [storageError, setStorageError] = useState(false);
  const [openFacts, setOpenFacts] = useState({});
  const abortRef = useRef(null);
  const scrollRef = useRef(null);
  const todayRef = useRef(today);
  todayRef.current = today;

  const tools = useMemo(() => createNutritionTools({ repo, today: () => todayRef.current }), [repo]);
  const mock = useMemo(() => createMockProvider({ today: () => todayRef.current }), []);
  const provider = useMemo(() => (settings?.provider === 'laptop' ? createGatewayProvider(settings) : mock), [settings, mock]);

  useEffect(() => {
    AsyncStorage.getItem(SETTINGS_KEY)
      .then((raw) => ({ ...DEFAULTS, ...(raw ? JSON.parse(raw) : {}) }))
      .catch(() => DEFAULTS)
      .then((v) => { setSettings(v); setDraft(v); setShowSettings(v.provider === 'laptop' && !v.baseUrl); });
    repo.getConversation()
      .then((ms) => { setMessages(ms); setConversationId(ms[0]?.conversationId ?? null); })
      .catch(() => setStorageError(true));
    return () => abortRef.current?.abort(); // closing the screen cancels the request in flight
  }, [repo]);

  const check = useCallback(async () => {
    if (!settings) return;
    setStatus({ state: 'checking', message: 'Checking…' });
    const h = await provider.health().catch(() => ({ ok: false, message: 'Status unknown.' }));
    setStatus({ state: h.ok ? 'ok' : 'down', message: h.message });
  }, [provider, settings]);

  useEffect(() => { check(); }, [check]);
  useEffect(() => {
    const sub = AppState.addEventListener('change', (st) => st === 'active' && check());
    return () => sub.remove();
  }, [check]);

  const saveSettings = async () => {
    const baseUrl = normalizeBaseUrl(draft.baseUrl);
    if (draft.provider === 'laptop' && (!baseUrl || !draft.token.trim())) {
      Alert.alert('Laptop AI settings', 'Enter an address like http://192.168.1.20:8100 and the pairing token shown by the gateway.');
      return;
    }
    const next = { ...draft, baseUrl: baseUrl ?? '', token: draft.token.trim() };
    setSettings(next);
    setShowSettings(false);
    await AsyncStorage.setItem(SETTINGS_KEY, JSON.stringify(next)).catch(() => setStorageError(true));
  };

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
      const r = await ask({ provider, fallbackProvider: mock, tools, question, history, today: todayRef.current, signal: ac.signal, requestId: newId() });
      add(cid, { role: 'assistant', question, text: r.text, facts: r.facts, charts: r.charts, notes: r.notes, source: r.source, model: r.model, notice: r.notice, errorCode: r.errorCode, followUps: r.followUps });
      if (provider.id === 'laptop' && r.errorCode && r.errorCode !== 'ungrounded' && r.errorCode !== 'max_rounds') setStatus({ state: 'down', message: r.notice });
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
      text: 'Clear', style: 'destructive',
      onPress: () => repo.clearConversations()
        .then(() => { setMessages([]); setConversationId(null); setStorageError(false); })
        .catch(() => setStorageError(true)),
    },
  ]);

  const last = messages[messages.length - 1];

  const bubble = (m, key) => (m.role === 'user' ? (
    <View key={key} style={[s.bubble, s.user]}><Text style={[type.body, { color: color.onEmerald }]}>{m.text}</Text></View>
  ) : (
    <Glass key={key} style={s.botWrap}>
      {!!m.notice && (
        <View style={s.inlineRow}>
          <Icon name="alert" color={color.warn} size={15} />
          <Text style={[type.caption, { color: color.warn, fontWeight: '700', flex: 1 }]}>{m.notice}</Text>
        </View>
      )}
      <Text style={[type.body, { color: color.ink }]}>{m.text}</Text>
      {!!m.facts && (
        <Press onPress={() => setOpenFacts((o) => ({ ...o, [key]: !o[key] }))} accessibilityRole="button" accessibilityState={{ expanded: !!openFacts[key] }} hitSlop={{ top: 10, bottom: 10 }} style={s.factsBtn}>
          <View style={s.inlineRow}>
            <Icon name={openFacts[key] ? 'chevronDown' : 'chevronRight'} color={color.emerald} size={15} />
            <Text style={[type.caption, { color: color.emerald, fontWeight: '700' }]}>Figures from your diary</Text>
          </View>
          {openFacts[key] && <Text style={s.facts}>{m.facts}</Text>}
        </Press>
      )}
      {(m.charts ?? []).map((c, i) => <View key={i} style={s.chart}><ChartView chart={c} /></View>)}
      {(m.notes ?? []).map((n) => <Text key={n} style={[type.caption, { color: color.inkMuted, marginTop: 3 }]}>• {n}</Text>)}
      <View style={s.metaRow}>
        <Text style={[type.caption, { flex: 1, color: color.inkMuted }]}>
          {m.source === 'model' ? `Laptop AI · ${m.model ?? ''} · numbers checked against your diary` : m.errorCode === 'cancelled' || m.errorCode === 'internal' ? '' : 'Built-in answer from your diary (no AI)'}
        </Text>
        {!!m.errorCode && m.question && !busy && (
          <Press onPress={() => send(m.question)} accessibilityRole="button" hitSlop={{ top: 10, bottom: 10, left: 8, right: 8 }} style={s.inlineRow}>
            <Icon name="refresh" color={color.emerald} size={15} />
            <Text style={[type.footnote, { color: color.emerald, fontWeight: '700' }]}>Retry</Text>
          </Press>
        )}
      </View>
    </Glass>
  ));

  return (
    <Backdrop>
      <SafeAreaView style={{ flex: 1 }}>
        <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
          <View style={s.header}>
            <SheetHeader title="Nutrition assistant" onClose={onClose} />
            <Glass padded={false}>
              <View style={s.statusRow}>
                <View style={[s.dot, { backgroundColor: STATUS_COLOR[status.state] }]} />
                <Text style={[type.caption, { flex: 1, color: color.ink }]} numberOfLines={2}>{provider.label}: {status.message}</Text>
                <Press onPress={check} accessibilityRole="button" accessibilityLabel="Check connection" hitSlop={{ top: 12, bottom: 12, left: 6, right: 6 }} style={s.linkBtn}>
                  <Icon name="refresh" color={color.emerald} size={14} />
                  <Text style={s.link}>Test</Text>
                </Press>
                <Press onPress={() => setShowSettings((v) => !v)} accessibilityRole="button" accessibilityState={{ expanded: showSettings }} hitSlop={{ top: 12, bottom: 12, left: 6, right: 6 }} style={s.linkBtn}>
                  <Icon name="sliders" color={color.emerald} size={14} />
                  <Text style={s.link}>Settings</Text>
                </Press>
                {messages.length > 0 && (
                  <Press onPress={clear} disabled={busy} accessibilityRole="button" accessibilityState={{ disabled: busy }} hitSlop={{ top: 12, bottom: 12, left: 6, right: 6 }} style={s.linkBtn}>
                    <Icon name="trash" color={color.danger} size={14} />
                    <Text style={[s.link, { color: color.danger }]}>Clear</Text>
                  </Press>
                )}
              </View>
            </Glass>
            {storageError && <Banner title="History unavailable" body="Conversation history could not be read or saved on this device; answers still work." />}
          </View>

          {showSettings && (
            <Glass style={{ marginHorizontal: space.lg, marginTop: space.sm }}>
              <View style={{ gap: space.sm }}>
                <View style={s.row}>
                  <Chip label="Laptop AI (Ollama)" selected={draft.provider === 'laptop'} onPress={() => setDraft({ ...draft, provider: 'laptop' })} />
                  <Chip label="Built-in only (no AI)" selected={draft.provider === 'offline'} onPress={() => setDraft({ ...draft, provider: 'offline' })} />
                </View>
                {draft.provider === 'laptop' && (
                  <>
                    <TextInput style={s.field} value={draft.baseUrl} onChangeText={(v) => setDraft({ ...draft, baseUrl: v })} placeholder="http://192.168.1.20:8100"
                      placeholderTextColor={color.inkFaint} autoCapitalize="none" autoCorrect={false} keyboardType="url" accessibilityLabel="Gateway address" />
                    <TextInput style={s.field} value={draft.token} onChangeText={(v) => setDraft({ ...draft, token: v })} placeholder="Pairing token"
                      placeholderTextColor={color.inkFaint} autoCapitalize="none" autoCorrect={false} secureTextEntry accessibilityLabel="Pairing token" />
                    <Text style={[type.caption, { color: color.inkMuted }]}>Run "python -m ai_gateway" on the laptop: it prints both values. Phone and laptop must be on the same Wi-Fi. Only short summaries for each question are sent, never your whole diary.</Text>
                  </>
                )}
                <Button label="Save & test" onPress={saveSettings} />
              </View>
            </Glass>
          )}

          <ScrollView ref={scrollRef} style={{ flex: 1 }} contentContainerStyle={{ padding: space.lg, gap: space.sm }} onContentSizeChange={() => scrollRef.current?.scrollToEnd({ animated: true })}>
            {messages.length === 0 && (
              <Glass>
                <View style={s.empty}>
                  <Text style={[type.headline, { color: color.ink }]}>Ask about your meals</Text>
                  <Text style={[type.footnote, { color: color.inkMuted, textAlign: 'center', marginTop: space.xs }]}>
                    Answers and charts are computed from the meals saved on this phone. The AI only explains them, and every number is checked against your diary.
                  </Text>
                  <View style={[s.row, { justifyContent: 'center', marginTop: space.md }]}>
                    {STARTERS.map((q) => <Chip key={q} label={q} onPress={() => send(q)} disabled={busy} />)}
                  </View>
                </View>
              </Glass>
            )}
            {messages.map((m, i) => bubble(m, `${i}-${m.role}`))}
            {busy && (
              <Glass style={s.botWrap}>
                <View style={s.inlineRow}>
                  <ActivityIndicator size="small" color={color.emerald} />
                  <Text style={[type.body, { color: color.ink }]}>{provider.id === 'laptop' ? 'Asking the laptop AI…' : 'Reading your diary…'}</Text>
                </View>
              </Glass>
            )}
            {!busy && last?.role === 'assistant' && last.followUps?.length > 0 && (
              <View style={[s.row, { marginTop: space.xs }]}>{last.followUps.map((q) => <Chip key={q} label={q} onPress={() => send(q)} />)}</View>
            )}
          </ScrollView>

          <Glass variant="bar" padded={false} style={s.inputBar}>
            <View style={s.inputRow}>
              <TextInput
                style={s.input}
                value={input}
                onChangeText={setInput}
                placeholder="Ask about your nutrition…"
                placeholderTextColor={color.inkFaint}
                editable={!busy}
                onSubmitEditing={() => send(input)}
                returnKeyType="send"
                maxLength={500}
                accessibilityLabel="Question"
              />
              {busy ? (
                <Press style={[s.sendBtn, { backgroundColor: color.danger }]} pressedStyle={{ opacity: 0.75 }} onPress={() => abortRef.current?.abort()} accessibilityRole="button" accessibilityLabel="Stop">
                  <Text style={s.sendText}>Stop</Text>
                </Press>
              ) : (
                <Press style={[s.sendBtn, !input.trim() && { opacity: 0.4 }]} pressedStyle={{ opacity: 0.75 }} onPress={() => send(input)} disabled={!input.trim()} accessibilityRole="button" accessibilityState={{ disabled: !input.trim() }} accessibilityLabel="Send">
                  <Text style={s.sendText}>Send</Text>
                </Press>
              )}
            </View>
          </Glass>
        </KeyboardAvoidingView>
      </SafeAreaView>
    </Backdrop>
  );
}

const s = StyleSheet.create({
  header: { paddingHorizontal: space.lg, paddingTop: space.lg, gap: space.xs },
  statusRow: { flexDirection: 'row', alignItems: 'center', gap: space.sm, paddingHorizontal: space.md, paddingVertical: space.sm },
  dot: { width: 9, height: 9, borderRadius: 5 },
  linkBtn: { flexDirection: 'row', alignItems: 'center', gap: 4 },
  link: { ...type.caption, fontWeight: '700', color: color.emerald },
  field: {
    minHeight: MIN_TOUCH,
    borderWidth: 1,
    borderColor: color.track,
    borderRadius: radius.md,
    paddingHorizontal: space.md,
    paddingVertical: space.sm,
    ...type.body,
    color: color.ink,
    backgroundColor: 'rgba(255,255,255,0.85)',
  },
  row: { flexDirection: 'row', alignItems: 'center', gap: space.sm, flexWrap: 'wrap' },
  empty: { alignItems: 'center', paddingVertical: space.md },
  bubble: { borderRadius: radius.lg, padding: space.md, maxWidth: '92%' },
  user: { alignSelf: 'flex-end', backgroundColor: color.emerald },
  botWrap: { alignSelf: 'flex-start', maxWidth: '92%' },
  inlineRow: { flexDirection: 'row', alignItems: 'center', gap: space.xs, marginBottom: space.xs },
  factsBtn: { marginTop: space.xs },
  chart: { backgroundColor: 'rgba(255,255,255,0.8)', borderRadius: radius.md, padding: space.sm, marginTop: space.sm, borderWidth: 1, borderColor: color.track },
  facts: { ...type.caption, color: color.ink, marginTop: space.xs, backgroundColor: 'rgba(255,255,255,0.8)', borderRadius: radius.md, padding: space.sm },
  metaRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginTop: space.sm, gap: space.sm },
  inputBar: { marginHorizontal: space.lg, marginBottom: space.md },
  inputRow: { flexDirection: 'row', padding: space.sm, gap: space.sm, alignItems: 'center' },
  input: {
    flex: 1,
    minHeight: MIN_TOUCH,
    borderWidth: 1,
    borderColor: color.track,
    borderRadius: radius.pill,
    paddingHorizontal: space.md,
    paddingVertical: space.sm,
    ...type.body,
    color: color.ink,
    backgroundColor: 'rgba(255,255,255,0.85)',
  },
  sendBtn: { minHeight: MIN_TOUCH, backgroundColor: color.emerald, borderRadius: radius.pill, paddingHorizontal: space.lg, justifyContent: 'center', alignItems: 'center' },
  sendText: { color: color.onEmerald, fontWeight: '700', fontSize: 15 },
});
