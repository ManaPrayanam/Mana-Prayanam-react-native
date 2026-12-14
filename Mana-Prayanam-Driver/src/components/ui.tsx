import { useEffect, useState, type ReactNode } from 'react';
import { Image, Keyboard, Platform, useWindowDimensions, Pressable, StyleSheet, View, type TextInputProps } from 'react-native';
import { Text, TextInput } from '@/components/Text';
import { C } from '@/theme/brand';
export function Brand() {
  return <View style={s.brand}><Image source={require('@/assets/images/mana-logo.png')} style={s.logo} resizeMode="contain" /><View><Text style={s.name}>Mana Prayanam</Text><Text style={s.partner}>DRIVER PARTNER</Text></View></View>;
}
export function Button({ title, onPress, secondary = false }: { title: string; onPress: () => void; secondary?: boolean }) {
  return <Pressable accessibilityRole="button" onPress={onPress} style={({ pressed }) => [s.button, secondary && s.secondary, pressed && { opacity: 0.75 }]}><Text style={[s.buttonText, secondary && { color: C.green }]}>{title}</Text></Pressable>;
}
export function Field({ label, ...props }: TextInputProps & { label: string }) {
  return <View style={s.field}><Text style={s.label}>{label}</Text><TextInput {...props} accessibilityLabel={label} placeholderTextColor="#89938B" style={s.input} /></View>;
}
/** True while the on-screen keyboard is open, so a fixed screen can hide its header. */
export function useKeyboardOpen() {
  const [open, setOpen] = useState(false);
  useEffect(() => {
    const show = Platform.OS === 'ios' ? 'keyboardWillShow' : 'keyboardDidShow';
    const hide = Platform.OS === 'ios' ? 'keyboardWillHide' : 'keyboardDidHide';
    const a = Keyboard.addListener(show, () => setOpen(true));
    const b = Keyboard.addListener(hide, () => setOpen(false));
    return () => { a.remove(); b.remove(); };
  }, []);
  return open;
}
/** Short phones (iPhone SE size) get a tighter layout so nothing has to scroll. */
export function useCompact() { return useWindowDimensions().height < 740; }
export function Card({ children, compact = false }: { children: ReactNode; compact?: boolean }) { return <View style={[s.card, compact && s.cardCompact]}>{children}</View>; }
export const s = StyleSheet.create({
  brand: { flexDirection: 'row', alignItems: 'center', gap: 10 }, logo: { width: 46, height: 46 }, name: { fontSize: 19, fontWeight: '800', color: C.ink }, partner: { fontSize: 10, letterSpacing: 2, fontWeight: '800', color: C.green, marginTop: 3 },
  page: { flex: 1, backgroundColor: C.canvas }, screen: { flex: 1, width: '100%', maxWidth: 560, alignSelf: 'center', paddingHorizontal: 22, paddingTop: 8, paddingBottom: 12, gap: 14 }, title: { fontSize: 30, lineHeight: 36, fontWeight: '800', color: C.ink, letterSpacing: -1 }, copy: { fontSize: 14, lineHeight: 20, color: C.muted }, eyebrow: { fontSize: 11, fontWeight: '800', letterSpacing: 1.6, color: C.green },
  button: { minHeight: 54, borderRadius: 15, backgroundColor: C.green, justifyContent: 'center', alignItems: 'center', padding: 14 }, buttonText: { fontSize: 16, fontWeight: '800', color: '#FFFFFF' }, secondary: { backgroundColor: C.surface, borderWidth: 1.5, borderColor: C.line },
  card: { padding: 18, borderRadius: 22, borderWidth: 1, borderColor: C.line, backgroundColor: C.surface, gap: 14 }, cardCompact: { padding: 14, gap: 10 }, field: { gap: 6 }, label: { fontSize: 13, fontWeight: '700', color: C.ink }, input: { minHeight: 48, paddingHorizontal: 14, paddingVertical: 12, borderRadius: 12, borderWidth: 1, borderColor: C.line, backgroundColor: C.canvas, fontSize: 16, color: C.ink },
  notice: { borderRadius: 14, padding: 14, backgroundColor: C.amberTint }, noticeText: { fontSize: 13, lineHeight: 20, color: C.goldInk }, row: { flexDirection: 'row', gap: 12 }, error: { color: C.danger, fontSize: 13, lineHeight: 20 },
});
