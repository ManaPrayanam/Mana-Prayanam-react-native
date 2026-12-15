import { Ionicons } from '@expo/vector-icons';
import { router } from 'expo-router';
import { useRef, useState, type ComponentRef } from 'react';
import { Image, KeyboardAvoidingView, Pressable, ScrollView, StyleSheet, View, TextInput as RNTextInput } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Text, TextInput } from '@/components/Text';
import { Button, s } from '@/components/ui';
import { isMobile, isName, useApplication, type Vehicle } from '@/state/application';
import { C } from '@/theme/brand';

const CITIES = ['Eluru', 'Vijayawada', 'Guntur', 'Rajahmundry'];
type Msg = { from: 'bot' | 'me'; text: string; te?: string };
type Q = 0 | 1 | 2 | 3 | 4; // name, mobile, city, vehicle, done

const first = (name: string) => name.trim().split(/\s+/)[0] ?? '';
const prettyMobile = (m: string) => `${m.slice(0, 5)} ${m.slice(5)}`;

function ask(q: Q, name: string): Msg {
  switch (q) {
    case 0: return { from: 'bot', text: 'Namaste. What’s your full name?', te: 'మీ పూర్తి పేరు ఏమిటి?' };
    case 1: return { from: 'bot', text: `Nice to meet you, ${first(name)}. What’s your mobile number?`, te: 'మీ మొబైల్ నంబర్ ఏమిటి?' };
    case 2: return { from: 'bot', text: 'Which city will you drive in?', te: 'మీరు ఏ నగరంలో నడుపుతారు?' };
    case 3: return { from: 'bot', text: 'What will you drive?', te: 'మీరు ఏ వాహనం నడుపుతారు?' };
    default: return { from: 'bot', text: `All set, ${first(name)}. Your details are done.`, te: 'మీ వివరాలు పూర్తయ్యాయి.' };
  }
}

// Designs 6 + 7 — the details step as a chat. One question at a time, big tap answers
// where possible, and a mic that opens the keyboard's own voice typing (works in Telugu).
export default function Details() {
  const { app, update } = useApplication();
  const [q, setQ] = useState<Q>(0);
  const [name, setName] = useState(app.name);
  const [msgs, setMsgs] = useState<Msg[]>([ask(0, '')]);
  const [draft, setDraft] = useState(app.name);
  const [otherCity, setOtherCity] = useState(false);
  const [error, setError] = useState('');
  const [voiceTip, setVoiceTip] = useState(false);
  const input = useRef<ComponentRef<typeof RNTextInput>>(null);
  const list = useRef<ComponentRef<typeof ScrollView>>(null);

  function answer(shown: string, nextQ: Q, nextName = name) {
    setMsgs(m => [...m, { from: 'me', text: shown }, ask(nextQ, nextName)]);
    setQ(nextQ); setError(''); setVoiceTip(false); setOtherCity(false);
    setDraft(nextQ === 1 ? app.mobile : '');
  }

  function send() {
    const v = draft.trim();
    if (q === 0) {
      if (!isName(v)) return setError('Type your name as on your licence.');
      update({ name: v }); setName(v); answer(v, 1, v);
    } else if (q === 1) {
      if (!isMobile(v)) return setError('Enter 10 digits, starting with 6, 7, 8 or 9.');
      update({ mobile: v }); answer(prettyMobile(v), 2);
    } else if (q === 2) {
      if (v.length < 2) return setError('Type your city name.');
      pickCity(v);
    }
  }
  function pickCity(city: string) { update({ city }); answer(city, 3); }
  function pickVehicle(vehicle: Vehicle) { update({ vehicle }); answer(vehicle === 'auto' ? 'Auto' : 'Bike', 4); }
  function startOver() { setQ(0); setMsgs([ask(0, '')]); setDraft(name); setError(''); setOtherCity(false); }
  function startVoice() { setVoiceTip(true); input.current?.focus(); }

  const typing = q === 0 || q === 1 || (q === 2 && otherCity);

  return <SafeAreaView style={s.page} edges={['top', 'bottom']}>
    <KeyboardAvoidingView style={{ flex: 1 }} behavior="padding">
      <View style={local.header}>
        <Pressable accessibilityRole="button" accessibilityLabel="Back to checklist" onPress={() => router.back()} hitSlop={10} style={local.back}><Ionicons name="arrow-back" size={24} color={C.ink} /></Pressable>
        <Image source={require('@/assets/images/mana-logo.png')} style={local.avatar} />
        <View style={{ flex: 1 }}>
          <Text style={local.headTitle}>Your details</Text>
          <Text style={local.headSub}>{q < 4 ? `Question ${q + 1} of 4` : 'Done'}</Text>
        </View>
        {q > 0 ? <Pressable accessibilityRole="button" onPress={startOver} hitSlop={10}><Text style={local.startOver}>Start over</Text></Pressable> : null}
      </View>

      <ScrollView ref={list} style={{ flex: 1 }} contentContainerStyle={local.thread} keyboardShouldPersistTaps="handled"
        onContentSizeChange={() => list.current?.scrollToEnd({ animated: true })}>
        {msgs.map((m, i) => m.from === 'bot'
          ? <View key={i} style={[local.bubble, local.bot]}><Text style={local.botText}>{m.text}</Text>{m.te ? <Text style={local.te}>{m.te}</Text> : null}</View>
          : <View key={i} style={[local.bubble, local.me]}><Text style={local.meText}>{m.text}</Text></View>)}
      </ScrollView>

      <View style={local.dock}>
        {error ? <Text accessibilityRole="alert" style={s.error}>{error}</Text> : null}
        {voiceTip ? <View style={local.tip}><Ionicons name="mic-outline" size={18} color={C.goldInk} /><Text style={local.tipText}>Tap the mic on your keyboard and speak. Telugu works too.</Text></View> : null}

        {q === 2 && !otherCity ? <View style={local.chips}>
          {CITIES.map(c => <Pressable key={c} accessibilityRole="button" onPress={() => pickCity(c)} style={({ pressed }) => [local.chip, pressed && local.chipOn]}><Text style={local.chipText}>{c}</Text></Pressable>)}
          <Pressable accessibilityRole="button" onPress={() => { setOtherCity(true); setTimeout(() => input.current?.focus(), 50); }} style={local.chip}><Text style={local.chipText}>Other city</Text></Pressable>
        </View> : null}

        {q === 3 ? <View style={local.vehicles}>
          {(['auto', 'bike'] as const).map(v => <Pressable key={v} accessibilityRole="button" onPress={() => pickVehicle(v)} style={({ pressed }) => [local.vehicle, pressed && local.chipOn]}>
            <Image source={v === 'auto' ? require('@/assets/images/fleet/auto-3d.png') : require('@/assets/images/fleet/bike-3d.png')} style={local.vehicleImg} resizeMode="contain" />
            <Text style={local.vehicleText}>{v === 'auto' ? 'Auto' : 'Bike'}</Text>
          </Pressable>)}
        </View> : null}

        {typing ? <View style={local.inputRow}>
          <TextInput ref={input} value={draft} onChangeText={t => { setDraft(q === 1 ? t.replace(/\D/g, '').slice(0, 10) : t); setError(''); }}
            placeholder={q === 0 ? 'Your full name' : q === 1 ? '10-digit mobile number' : 'Your city'} placeholderTextColor="#89938B"
            keyboardType={q === 1 ? 'phone-pad' : 'default'} autoCapitalize={q === 1 ? 'none' : 'words'} maxLength={q === 1 ? 10 : 80}
            returnKeyType="send" onSubmitEditing={send} accessibilityLabel="Your answer" style={local.input} />
          <Pressable accessibilityRole="button" accessibilityLabel="Answer by voice" onPress={startVoice} style={local.mic}><Ionicons name="mic" size={22} color={C.green} /></Pressable>
          <Pressable accessibilityRole="button" accessibilityLabel="Send answer" onPress={send} style={local.send}><Ionicons name="arrow-up" size={22} color="#FFFFFF" /></Pressable>
        </View> : null}

        {q === 4 ? <Button title="Back to checklist" onPress={() => router.back()} /> : null}
      </View>
    </KeyboardAvoidingView>
  </SafeAreaView>;
}

const local = StyleSheet.create({
  header: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingHorizontal: 16, paddingVertical: 10, borderBottomWidth: 1, borderBottomColor: C.line },
  back: { width: 36, height: 44, justifyContent: 'center' },
  avatar: { width: 38, height: 38, borderRadius: 12, backgroundColor: '#FFFFFF' },
  headTitle: { fontSize: 16, fontWeight: '700', color: C.ink },
  headSub: { fontSize: 12, fontWeight: '600', color: C.green, marginTop: 1 },
  startOver: { fontSize: 13, fontWeight: '700', color: C.green },
  thread: { padding: 16, gap: 10 },
  bubble: { maxWidth: '82%', paddingHorizontal: 14, paddingVertical: 10, borderRadius: 18 },
  bot: { alignSelf: 'flex-start', backgroundColor: C.surface, borderWidth: 1, borderColor: C.line, borderBottomLeftRadius: 6 },
  me: { alignSelf: 'flex-end', backgroundColor: C.green, borderBottomRightRadius: 6 },
  botText: { fontSize: 16, lineHeight: 22, fontWeight: '500', color: C.ink },
  te: { fontSize: 14, lineHeight: 22, color: C.muted, marginTop: 2 },
  meText: { fontSize: 16, lineHeight: 22, fontWeight: '700', color: '#FFFFFF' },
  dock: { paddingHorizontal: 16, paddingTop: 10, paddingBottom: 8, gap: 10, borderTopWidth: 1, borderTopColor: C.line, backgroundColor: C.canvas },
  tip: { flexDirection: 'row', alignItems: 'center', gap: 8, backgroundColor: C.amberTint, borderRadius: 12, padding: 10 },
  tipText: { flex: 1, fontSize: 13, lineHeight: 18, color: C.goldInk, fontWeight: '500' },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  chip: { paddingHorizontal: 16, paddingVertical: 12, borderRadius: 99, borderWidth: 2, borderColor: C.green, backgroundColor: C.surface },
  chipOn: { backgroundColor: C.tint },
  chipText: { fontSize: 15, fontWeight: '700', color: C.green },
  vehicles: { flexDirection: 'row', gap: 12 },
  vehicle: { flex: 1, alignItems: 'center', gap: 4, paddingVertical: 12, borderRadius: 18, borderWidth: 2, borderColor: C.green, backgroundColor: C.surface },
  vehicleImg: { width: 84, height: 70 },
  vehicleText: { fontSize: 17, fontWeight: '800', color: C.ink },
  inputRow: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  input: { flex: 1, minHeight: 50, borderRadius: 25, borderWidth: 1.5, borderColor: C.line, backgroundColor: C.surface, paddingHorizontal: 18, fontSize: 16, color: C.ink },
  mic: { width: 50, height: 50, borderRadius: 25, backgroundColor: C.tint, alignItems: 'center', justifyContent: 'center' },
  send: { width: 50, height: 50, borderRadius: 25, backgroundColor: C.green, alignItems: 'center', justifyContent: 'center' },
});
