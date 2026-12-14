import { Ionicons } from '@expo/vector-icons';
import { router } from 'expo-router';
import { useState } from 'react';
import { Keyboard, KeyboardAvoidingView, Platform, Pressable, StyleSheet, View } from 'react-native';
import { Text } from '@/components/Text';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Brand, Button, Card, Field, s, useCompact, useKeyboardOpen } from '@/components/ui';
import { C } from '@/theme/brand';

// Fixed screen, no scrolling. While the keyboard is open the brand, title and notice
// step aside so the fields and the Continue button stay above the keyboard.
export default function Register() {
  const [step, setStep] = useState(0);
  const [name, setName] = useState(''); const [mobile, setMobile] = useState('');
  const [city, setCity] = useState(''); const [vehicle, setVehicle] = useState<'bike' | 'auto'>('bike');
  const [registration, setRegistration] = useState(''); const [licence, setLicence] = useState('');
  const [error, setError] = useState('');
  const typing = useKeyboardOpen();
  const compact = useCompact();
  function next() {
    if (step === 0 && (!name.trim() || !/^[6-9]\d{9}$/.test(mobile) || !city.trim())) { setError('Enter your name, a valid 10-digit mobile number, and city.'); return; }
    if (step === 1 && (!registration.trim() || !licence.trim())) { setError('Enter your vehicle registration and driving licence number.'); return; }
    Keyboard.dismiss(); setError(''); setStep(step + 1);
  }
  function back() { Keyboard.dismiss(); if (step > 0) { setStep(step - 1); setError(''); } else router.back(); }
  return <SafeAreaView style={s.page}><KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
    <Pressable accessible={false} onPress={Keyboard.dismiss} style={s.screen}>
      <View style={local.top}>
        <Pressable accessibilityRole="button" accessibilityLabel="Go back" onPress={back} hitSlop={8} style={local.back}><Ionicons name="arrow-back" size={22} color={C.ink} /></Pressable>
        {typing ? null : <Brand />}
      </View>
      <View style={s.row}>{['Your details', 'Your vehicle', 'Review'].map((label, i) => <View key={label} style={local.progress}><View style={[local.track, i <= step && { backgroundColor: C.green }]} /><Text style={[local.progressText, i === step && { color: C.green }]}>{label}</Text></View>)}</View>
      {typing ? null : <View style={local.intro}><Text style={s.eyebrow}>DRIVER REGISTRATION · STEP {step + 1} OF 3</Text><Text style={s.title}>{['Let’s get to know you.', 'Tell us about your ride.', 'Ready for the next step.'][step]}</Text></View>}

      {step === 0 ? <Card compact={compact || typing}>
        <Field label="Full name" value={name} onChangeText={setName} placeholder="Name as shown on your documents" autoCapitalize="words" maxLength={100} returnKeyType="next" />
        <Field label="Mobile number" value={mobile} onChangeText={v => setMobile(v.replace(/\D/g, '').slice(0, 10))} keyboardType="phone-pad" placeholder="10-digit mobile number" maxLength={10} />
        <Field label="City" value={city} onChangeText={setCity} placeholder="Where would you like to drive?" maxLength={80} returnKeyType="done" onSubmitEditing={Keyboard.dismiss} />
      </Card> : null}

      {step === 1 ? <Card compact={compact || typing}>
        <Text style={s.label}>Vehicle type</Text>
        <View style={s.row}>{(['bike', 'auto'] as const).map(v => <Pressable key={v} accessibilityRole="radio" accessibilityState={{ checked: vehicle === v }} onPress={() => setVehicle(v)} style={[local.choice, vehicle === v && local.selected]}>
          <Ionicons name={v === 'bike' ? 'speedometer-outline' : 'car-sport'} size={22} color={C.green} />
          <Text style={local.choiceText}>{v === 'bike' ? 'Bike' : 'Auto'}</Text>
          <Ionicons name={vehicle === v ? 'radio-button-on' : 'radio-button-off'} size={18} color={C.green} />
        </Pressable>)}</View>
        <Field label="Vehicle registration number" value={registration} onChangeText={setRegistration} autoCapitalize="characters" placeholder="e.g. AP 39 AB 1234" maxLength={20} returnKeyType="next" />
        <Field label="Driving licence number" value={licence} onChangeText={setLicence} autoCapitalize="characters" placeholder="As shown on your licence" maxLength={25} returnKeyType="done" onSubmitEditing={Keyboard.dismiss} />
      </Card> : null}

      {step === 2 ? <>
        <Card compact={compact}>
          <Text style={local.summary}>{name}</Text><Text style={s.copy}>{mobile} · {city}</Text>
          <Text style={local.summary}>{vehicle === 'bike' ? 'Bike' : 'Auto'} · {registration.toUpperCase()}</Text><Text style={s.copy}>Driving licence: {licence.toUpperCase()}</Text>
        </Card>
        <Card compact={compact}>
          <Text style={local.summary}>Documents needed for review</Text>
          {['Profile photo', 'Driving licence', 'Vehicle registration certificate'].map(t => <View key={t} style={local.docRow}><Ionicons name="document-attach-outline" size={18} color={C.green} /><Text style={s.copy}>{t}</Text></View>)}
        </Card>
      </> : null}

      {error ? <Text accessibilityRole="alert" style={s.error}>{error}</Text> : null}
      <View style={local.bottom}>
        {typing ? null : <View style={s.notice}><Text style={s.noticeText}>Preview only. These details stay on this screen and are not sent for approval.</Text></View>}
        {step < 2 ? <Button title="Continue" onPress={next} /> : <Button title="Preview approval screen" onPress={() => router.push('/approval')} />}
      </View>
    </Pressable>
  </KeyboardAvoidingView></SafeAreaView>;
}

const local = StyleSheet.create({
  top: { flexDirection: 'row', alignItems: 'center', gap: 6, minHeight: 44 },
  back: { width: 40, height: 44, justifyContent: 'center' },
  intro: { gap: 6 },
  progress: { flex: 1, gap: 6 },
  track: { height: 4, borderRadius: 2, backgroundColor: C.line },
  progressText: { fontSize: 11, fontWeight: '700', color: C.muted },
  choice: { flex: 1, flexDirection: 'row', borderWidth: 1.5, borderColor: C.line, borderRadius: 14, paddingVertical: 12, paddingHorizontal: 12, alignItems: 'center', justifyContent: 'space-between', gap: 8 },
  selected: { borderColor: C.green, backgroundColor: C.tint },
  choiceText: { flex: 1, fontSize: 15, fontWeight: '800', color: C.ink },
  summary: { fontSize: 16, fontWeight: '800', color: C.ink },
  docRow: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  bottom: { marginTop: 'auto', gap: 12 },
});
