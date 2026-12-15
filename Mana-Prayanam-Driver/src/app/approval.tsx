import { Ionicons } from '@expo/vector-icons';
import { router } from 'expo-router';
import { StyleSheet, View } from 'react-native';
import { Text } from '@/components/Text';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Brand, Button, Card, s, useCompact } from '@/components/ui';
import { C } from '@/theme/brand';

// Fixed screen: the hero centres itself in the space left over, so nothing scrolls.
export default function Approval() {
  const compact = useCompact();
  return <SafeAreaView style={s.page}><View style={s.screen}>
    <Brand />
    <View style={local.hero}>
      <View style={[local.icon, compact && local.iconCompact]}><Ionicons name="hourglass-outline" size={compact ? 36 : 46} color={C.green} /></View>
      <Text style={s.eyebrow}>APPROVAL SCREEN PREVIEW</Text>
      <Text style={[s.title, { textAlign: 'center' }]}>A little review.{'\n'}A new beginning.</Text>
      {compact ? null : <Text style={[s.copy, { textAlign: 'center' }]}>After you submit your application, this is where you’ll see your review status.</Text>}
    </View>
    <Card compact={compact}>
      <View style={local.headRow}><Ionicons name="time-outline" size={22} color={C.goldInk} /><Text style={local.heading}>What happens next?</Text></View>
      <Text style={s.copy}>Our admin team checks your profile, vehicle and documents. If anything needs fixing, you’ll see it here.</Text>
      <View style={local.lock}><Ionicons name="lock-closed-outline" size={20} color={C.green} /><Text style={[s.copy, { flex: 1 }]}>Ride requests open only after admin approval.</Text></View>
    </Card>
    <View style={s.notice}><Text style={s.noticeText}>Design preview. No application has been submitted and live status is not connected yet.</Text></View>
    <View style={local.actions}>
      <Button title="Back to registration" onPress={() => router.back()} />
      <Button title="Back to welcome" secondary onPress={() => router.replace('/')} />
    </View>
  </View></SafeAreaView>;
}

const local = StyleSheet.create({
  hero: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: 12 },
  icon: { width: 92, height: 92, borderRadius: 46, backgroundColor: C.tint, alignItems: 'center', justifyContent: 'center' },
  iconCompact: { width: 68, height: 68, borderRadius: 34 },
  headRow: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  heading: { fontSize: 17, fontWeight: '800', color: C.ink },
  lock: { flexDirection: 'row', alignItems: 'center', gap: 12, padding: 12, backgroundColor: C.tint, borderRadius: 14 },
  actions: { gap: 10 },
});
