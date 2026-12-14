import { Ionicons } from '@expo/vector-icons';
import { router, type Href } from 'expo-router';
import { Pressable, StyleSheet, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Text } from '@/components/Text';
import { Button, s, useCompact } from '@/components/ui';
import { progressOf, useApplication } from '@/state/application';
import { C } from '@/theme/brand';

type Step = {
  key: 'details' | 'vehicleNumber' | 'licence';
  icon: keyof typeof Ionicons.glyphMap;
  title: string;
  hint: string;
  href: Href;
};

const STEPS: Step[] = [
  { key: 'details', icon: 'chatbubbles-outline', title: 'Your details', hint: '4 quick questions', href: '/details' },
  { key: 'vehicleNumber', icon: 'car-outline', title: 'Vehicle number', hint: 'Printed on your RC card', href: { pathname: '/card', params: { kind: 'vehicle' } } },
  { key: 'licence', icon: 'card-outline', title: 'Driving licence', hint: 'Number on your licence card', href: { pathname: '/card', params: { kind: 'licence' } } },
];

// Design 9 — checklist home. Every step on one fixed screen, the next one highlighted,
// and one button at the bottom that always goes to what's next.
export default function Register() {
  const { app } = useApplication();
  const p = progressOf(app);
  const compact = useCompact();
  const next = STEPS.find(step => !p[step.key]);
  const summary: Record<Step['key'], string> = {
    details: [app.name, app.city, app.vehicle === 'auto' ? 'Auto' : app.vehicle === 'bike' ? 'Bike' : ''].filter(Boolean).join(' · '),
    vehicleNumber: app.vehicleNumber,
    licence: app.licence,
  };

  return <SafeAreaView style={s.page}><View style={s.screen}>
    <View style={local.top}>
      <Pressable accessibilityRole="button" accessibilityLabel="Go back" onPress={() => router.back()} hitSlop={10} style={local.back}><Ionicons name="arrow-back" size={24} color={C.ink} /></Pressable>
      <Text style={local.stepCount}>{p.done} of {p.total} done</Text>
    </View>

    <View style={{ gap: 6 }}>
      <Text style={s.title}>Your application</Text>
      <Text style={s.copy}>3 short steps. Do them in any order.</Text>
    </View>
    <View style={local.bar}><View style={[local.barFill, { width: `${(p.done / p.total) * 100}%` }]} /></View>

    <View style={{ gap: compact ? 8 : 10 }}>
      {STEPS.map((step, i) => {
        const done = p[step.key];
        const isNext = next?.key === step.key;
        return <Pressable key={step.key} accessibilityRole="button" accessibilityLabel={`${step.title}${done ? ', done' : ''}`} onPress={() => router.push(step.href)}
          style={({ pressed }) => [local.row, compact && local.rowCompact, done && local.rowDone, isNext && local.rowNext, pressed && { opacity: 0.8 }]}>
          <View style={[local.icon, done && local.iconDone]}>
            {done ? <Ionicons name="checkmark" size={22} color="#FFFFFF" /> : <Ionicons name={step.icon} size={22} color={C.green} />}
          </View>
          <View style={{ flex: 1 }}>
            <Text style={local.rowTitle}>{i + 1}. {step.title}</Text>
            <Text style={local.rowHint} numberOfLines={1}>{done ? summary[step.key] : step.hint}</Text>
          </View>
          {isNext ? <View style={local.startPill}><Text style={local.startText}>Start</Text></View>
            : <Text style={[local.edit, !done && { color: C.muted }]}>{done ? 'Edit' : ''}</Text>}
          <Ionicons name="chevron-forward" size={18} color={C.muted} />
        </Pressable>;
      })}

      <View style={[local.row, compact && local.rowCompact, local.rowLocked]}>
        <View style={[local.icon, { backgroundColor: '#EFEDE6' }]}><Ionicons name="camera-outline" size={22} color="#89938B" /></View>
        <View style={{ flex: 1 }}><Text style={[local.rowTitle, { color: '#89938B' }]}>Document photos</Text><Text style={local.rowHint}>Coming soon</Text></View>
        <Ionicons name="lock-closed-outline" size={18} color="#89938B" />
      </View>
    </View>

    <View style={local.bottom}>
      {compact ? null : <View style={s.notice}><Text style={s.noticeText}>Preview: your answers stay on this screen and are not sent yet.</Text></View>}
      {p.complete
        ? <Button title="Review and submit" onPress={() => router.push('/approval')} />
        : <Button title={`Continue: ${next?.title ?? ''}`} onPress={() => next && router.push(next.href)} />}
    </View>
  </View></SafeAreaView>;
}

const local = StyleSheet.create({
  top: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', minHeight: 44 },
  back: { width: 44, height: 44, justifyContent: 'center' },
  stepCount: { fontSize: 13, fontWeight: '700', color: C.green },
  bar: { height: 8, borderRadius: 4, backgroundColor: C.line, overflow: 'hidden' },
  barFill: { height: '100%', borderRadius: 4, backgroundColor: C.green },
  row: { minHeight: 74, flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 14, paddingVertical: 12, borderRadius: 18, borderWidth: 1.5, borderColor: C.line, backgroundColor: C.surface },
  rowCompact: { minHeight: 64, paddingVertical: 9 },
  rowDone: { backgroundColor: C.tint, borderColor: C.tint },
  rowNext: { borderColor: C.green, borderWidth: 2 },
  rowLocked: { backgroundColor: 'transparent', borderStyle: 'dashed' },
  icon: { width: 44, height: 44, borderRadius: 14, backgroundColor: C.tint, alignItems: 'center', justifyContent: 'center' },
  iconDone: { backgroundColor: C.green },
  rowTitle: { fontSize: 16, fontWeight: '700', color: C.ink },
  rowHint: { fontSize: 13, color: C.muted, marginTop: 2 },
  startPill: { backgroundColor: C.green, borderRadius: 99, paddingHorizontal: 12, paddingVertical: 6 },
  startText: { color: '#FFFFFF', fontSize: 12, fontWeight: '700' },
  edit: { fontSize: 13, fontWeight: '700', color: C.green },
  bottom: { marginTop: 'auto', gap: 12 },
});
