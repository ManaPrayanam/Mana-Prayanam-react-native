import { Ionicons } from '@expo/vector-icons';
import { router } from 'expo-router';
import { Image, ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Brand, Button, Card, s } from '@/components/ui';
import { C } from '@/theme/brand';
export default function Welcome() {
  return <SafeAreaView style={s.page}><ScrollView contentContainerStyle={s.content}>
    <Brand />
    <View style={local.hero}><View style={local.sun} /><View style={local.vehicle}><Image source={require('@/assets/images/fleet/bike-3d.png')} style={{width:130,height:115}} resizeMode="contain" /><View style={local.auto}><Image source={require('@/assets/images/fleet/auto-3d.png')} style={{width:90,height:90}} resizeMode="contain" /></View></View><View style={local.pill}><Ionicons name="navigate" size={14} color={C.green} /><Text style={local.pillText}>Your city. Your next chapter.</Text></View></View>
    <Text style={s.eyebrow}>LET’S MOVE FORWARD, TOGETHER</Text>
    <Text style={s.title}>Your journey.{'\n'}More possibilities.</Text>
    <Text style={s.copy}>Join Mana Prayanam as a Bike or Auto driver partner. Start with your details. Get approved, then get on the road.</Text>
    <Card>{[['person-outline', 'Create your profile', 'Tell us about yourself and your vehicle.'], ['document-text-outline', 'Get your documents reviewed', 'Our team checks your application.'], ['checkmark-circle-outline', 'Start after approval', 'Go online once your account is approved.']].map(([icon,title,body],i)=><View key={title} style={s.row}><View style={local.step}><Text style={local.stepText}>{i+1}</Text></View><View style={{flex:1}}><Text style={local.heading}>{title}</Text><Text style={s.copy}>{body}</Text></View></View>)}</Card>
    <Button title="Register as a driver" onPress={() => router.push('/register')} />
    <Text style={local.footer}>Driver app · Registration preview</Text>
  </ScrollView></SafeAreaView>;
}
const local = StyleSheet.create({
  hero: { height: 210, borderRadius: 28, backgroundColor: C.tint, overflow: 'hidden', justifyContent: 'center', alignItems: 'center', marginTop: 10 }, sun: { position: 'absolute', width: 145, height: 145, borderRadius: 80, backgroundColor: '#F3D88D', right: -20, top: -35 }, vehicle: { flexDirection: 'row', alignItems: 'center', gap: 22 }, auto: { width: 90, height: 90, borderRadius: 24, backgroundColor: C.amberTint, alignItems: 'center', justifyContent: 'center', transform: [{ rotate: '-8deg' }] }, pill: { position: 'absolute', bottom: 18, flexDirection: 'row', alignItems: 'center', gap: 6, borderRadius: 99, backgroundColor: '#FFFFFF', paddingHorizontal: 14, paddingVertical: 9 }, pillText: { color: C.green, fontSize: 12, fontWeight: '700' }, step: { width: 32, height: 32, borderRadius: 16, backgroundColor: C.tint, alignItems: 'center', justifyContent: 'center' }, stepText: { color: C.green, fontWeight: '800' }, heading: { color: C.ink, fontSize: 15, fontWeight: '800' }, footer: { textAlign: 'center', color: C.muted, fontSize: 12 },
});
