import { Ionicons } from '@expo/vector-icons';
import { router, useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { Keyboard, KeyboardAvoidingView, Pressable, StyleSheet, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Text, TextInput } from '@/components/Text';
import { Button, s, useKeyboardOpen } from '@/components/ui';
import { isLicence, isVehicleNumber, useApplication } from '@/state/application';
import { C } from '@/theme/brand';

const KINDS = {
  vehicle: {
    step: 'Step 2 of 3',
    icon: 'car-outline' as const,
    card: 'RC card',
    title: 'Vehicle number',
    te: 'వాహనం నంబర్',
    hint: 'Look at the front of your RC card or the number plate.',
    example: 'AP 39 AB 1234',
    check: isVehicleNumber,
    field: 'vehicleNumber' as const,
    max: 13,
  },
  licence: {
    step: 'Step 3 of 3',
    icon: 'card-outline' as const,
    card: 'Driving licence',
    title: 'Driving licence number',
    te: 'డ్రైవింగ్ లైసెన్స్ నంబర్',
    hint: 'Printed on the front of your licence card.',
    example: 'AP39 2019 0012345',
    check: isLicence,
    field: 'licence' as const,
    max: 20,
  },
};

// Design 10 — a picture of where to look, then one big field in a sheet that checks
// the format as the driver types. The picture steps aside while the keyboard is open.
export default function CardQuestion() {
  const { kind } = useLocalSearchParams<{ kind?: string }>();
  const k = KINDS[kind === 'licence' ? 'licence' : 'vehicle'];
  const { app, update } = useApplication();
  const [value, setValue] = useState(app[k.field]);
  const [tried, setTried] = useState(false);
  const typing = useKeyboardOpen();
  const ok = k.check(value);
  const showCheck = value.length >= 6 || tried;

  function save() {
    setTried(true);
    if (!ok) return;
    update({ [k.field]: value.toUpperCase().trim() });
    Keyboard.dismiss();
    router.back();
  }

  return <SafeAreaView style={[s.page, { backgroundColor: C.amberTint }]} edges={['top']}>
    <KeyboardAvoidingView style={{ flex: 1 }} behavior="padding">
      <View style={local.top}>
        <Pressable accessibilityRole="button" accessibilityLabel="Back to checklist" onPress={() => router.back()} hitSlop={10} style={local.back}><Ionicons name="arrow-back" size={24} color={C.ink} /></Pressable>
        <Text style={local.step}>{k.step}</Text>
      </View>

      {typing ? null : <View style={local.picture} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
        <View style={local.cardArt}>
          <View style={local.cardRow}><Ionicons name={k.icon} size={34} color="#080A05" /><Text style={local.cardName}>{k.card}</Text></View>
          <View style={local.cardLine} /><View style={[local.cardLine, { width: '55%' }]} />
          <View style={local.cardNumber}><Text style={local.cardNumberText}>{k.example}</Text></View>
        </View>
        <Text style={local.lookHere}><Ionicons name="arrow-up" size={13} color={C.goldInk} /> Look for this number</Text>
      </View>}

      <SafeAreaView style={local.sheet} edges={['bottom']}>
        <View style={local.handle} />
        <Text style={local.title}>{k.title}</Text>
        <Text style={local.te}>{k.te}</Text>
        <Text style={s.copy}>{k.hint}</Text>

        <TextInput value={value} onChangeText={t => setValue(t.toUpperCase())} placeholder={k.example} placeholderTextColor="#A7B0A9"
          autoCapitalize="characters" autoCorrect={false} maxLength={k.max} returnKeyType="done" onSubmitEditing={save}
          accessibilityLabel={k.title} style={[local.input, showCheck && (ok ? local.inputOk : local.inputBad)]} />

        {showCheck ? <View style={local.check}>
          <Ionicons name={ok ? 'checkmark-circle' : 'alert-circle'} size={18} color={ok ? C.green : C.danger} />
          <Text style={[local.checkText, { color: ok ? C.green : C.danger }]}>{ok ? 'Looks right' : `Check the number. It looks like ${k.example}`}</Text>
        </View> : <Text style={local.example}>Example: {k.example}</Text>}

        <View style={{ marginTop: 'auto' }}><Button title="Save and continue" onPress={save} /></View>
      </SafeAreaView>
    </KeyboardAvoidingView>
  </SafeAreaView>;
}

const local = StyleSheet.create({
  top: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 22, minHeight: 48 },
  back: { width: 44, height: 44, justifyContent: 'center' },
  step: { fontSize: 13, fontWeight: '700', color: C.goldInk },
  picture: { flex: 1, maxHeight: 280, alignItems: 'center', justifyContent: 'center', gap: 12, paddingBottom: 28 },
  cardArt: { width: 250, borderRadius: 20, backgroundColor: '#D9EE79', padding: 16, gap: 8, transform: [{ rotate: '-4deg' }] },
  cardRow: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  cardName: { fontSize: 16, fontWeight: '800', color: '#080A05' },
  cardLine: { height: 7, width: '80%', borderRadius: 4, backgroundColor: 'rgba(8,10,5,0.15)' },
  cardNumber: { alignSelf: 'flex-start', marginTop: 4, borderWidth: 2, borderColor: '#080A05', borderStyle: 'dashed', borderRadius: 10, paddingHorizontal: 10, paddingVertical: 6 },
  cardNumberText: { fontSize: 15, fontWeight: '800', color: '#080A05', letterSpacing: 0.5 },
  lookHere: { fontSize: 13, fontWeight: '700', color: C.goldInk },
  sheet: { flex: 1, backgroundColor: C.surface, borderTopLeftRadius: 28, borderTopRightRadius: 28, paddingHorizontal: 22, paddingTop: 10, paddingBottom: 12, gap: 8 },
  handle: { alignSelf: 'center', width: 40, height: 5, borderRadius: 3, backgroundColor: C.line, marginBottom: 8 },
  title: { fontSize: 26, lineHeight: 31, fontWeight: '800', color: C.ink, letterSpacing: -0.6 },
  te: { fontSize: 15, color: C.muted, marginTop: -2 },
  input: { marginTop: 10, minHeight: 58, borderRadius: 16, borderWidth: 2, borderColor: C.line, backgroundColor: C.canvas, paddingHorizontal: 16, fontSize: 20, fontWeight: '700', letterSpacing: 1, color: C.ink },
  inputOk: { borderColor: C.green, backgroundColor: C.surface },
  inputBad: { borderColor: C.danger, backgroundColor: C.surface },
  check: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  checkText: { flex: 1, fontSize: 13, fontWeight: '600' },
  example: { fontSize: 13, color: C.muted },
});
