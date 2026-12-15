import { router } from 'expo-router';
import { useEffect, useState } from 'react';
import {
  Alert, Image, Keyboard, KeyboardAvoidingView, Platform, Pressable, ScrollView, StyleSheet, useWindowDimensions, View,
} from 'react-native';
import Animated, { interpolate, useAnimatedStyle, type SharedValue } from 'react-native-reanimated';
import { useKeyboardProgress } from '@/hooks/use-keyboard-progress';
import { Text, TextInput } from '@/components/Text';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { checkMobile } from '@/api/auth';
import { errorMessage } from '@/api/client';
import { warmLocation } from '@/location/warm-location';
import { Feedback } from '@/components/ridego-ui';
import { color } from '@/theme/brand';
import { FONT } from '@/theme/fonts';

const INK = '#0F1A13';
const AUTO_RATIO = 415 / 489; // width / height of welcome-auto.png
const BIKE_RATIO = 492 / 451; // width / height of welcome-bike.png
const VEHICLE_GAP = 18; // space above the vehicles

// The auto and bike from the welcome screen, small, side by side, both facing right.
// Their size follows the screen height so short phones keep everything on one screen.
// While the keypad is open they fold away so the heading and the field stay in view.
function Vehicles({ progress }: { progress: SharedValue<number> }) {
  const { height } = useWindowDimensions();
  const h = Math.round(Math.min(110, Math.max(60, height * 0.12)));
  const bikeH = Math.round(h * 0.8);
  const fold = useAnimatedStyle(() => ({
    height: interpolate(progress.value, [0, 1], [h + VEHICLE_GAP, 0]),
    opacity: interpolate(progress.value, [0, 0.55, 1], [1, 0.35, 0]),
    transform: [{ translateY: interpolate(progress.value, [0, 1], [0, -28]) }],
  }));
  return <Animated.View style={[s.vehicles, fold]} pointerEvents="none">
    <Image source={require('@/assets/images/welcome-auto.png')} accessible={false} resizeMode="contain"
      style={{ height: h, width: h * AUTO_RATIO }} />
    <Image source={require('@/assets/images/welcome-bike.png')} accessible={false} resizeMode="contain"
      style={{ height: bikeH, width: bikeH * BIKE_RATIO }} />
  </Animated.View>;
}

export function AuthScreen() {
  const insets = useSafeAreaInsets();
  const keyboard = useKeyboardProgress();
  const { height } = useWindowDimensions();
  const compact = height < 700;
  const titleSize = compact ? 32 : 40;

  // The heading stays, just smaller, while the keypad is open; the subtitle folds away.
  const titleStyle = useAnimatedStyle(() => ({
    fontSize: interpolate(keyboard.value, [0, 1], [titleSize, 26]),
    lineHeight: interpolate(keyboard.value, [0, 1], [titleSize + 4, 30]),
    marginTop: interpolate(keyboard.value, [0, 1], [compact ? 12 : 22, 12]),
  }));
  const subtitleStyle = useAnimatedStyle(() => ({
    maxHeight: interpolate(keyboard.value, [0, 1], [60, 0]),
    marginTop: interpolate(keyboard.value, [0, 1], [8, 0]),
    opacity: interpolate(keyboard.value, [0, 0.6, 1], [1, 0, 0]),
  }));
  const [mobile, setMobile] = useState('');
  const [mobileError, setMobileError] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const ready = mobile.length === 10;

  useEffect(() => {
    void warmLocation();
  }, []);

  async function submit() {
    setError('');
    if (!/^[6-9]\d{9}$/.test(mobile)) {
      setMobileError('Enter a valid 10-digit Indian mobile number.');
      return;
    }
    setBusy(true);
    try {
      const { exists } = await checkMobile(mobile);
      if (!exists) {
        setError('No account found for this mobile number. Create an account first.');
        return;
      }
      Keyboard.dismiss();
      router.push({
        pathname: '/verify-otp',
        params: { mobile, remember: '1', mode: 'login' },
      });
    } catch (cause) {
      setError(errorMessage(cause));
    } finally {
      setBusy(false);
    }
  }

  function openTerms(kind: 'terms' | 'privacy') {
    Alert.alert(
      kind === 'terms' ? 'Terms of Service' : 'Privacy Policy',
      kind === 'terms'
        ? 'Mana Prayanam terms of service will be available here.'
        : 'Mana Prayanam privacy policy will be available here.',
    );
  }

  return <View style={s.page}>
    <KeyboardAvoidingView style={s.page} behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
      keyboardVerticalOffset={Platform.OS === 'ios' ? 8 : 0}>
      <ScrollView style={s.page} contentContainerStyle={s.scroll} bounces={false}
        keyboardShouldPersistTaps="handled" keyboardDismissMode="on-drag"
        automaticallyAdjustKeyboardInsets contentInsetAdjustmentBehavior="never">
      <View style={[s.top, { paddingTop: insets.top + (compact ? 8 : 14) }]}>
        <View style={s.bar}>
          <Image source={require('@/assets/images/mana-logo.png')} style={s.logo} resizeMode="contain" accessible={false} />
          <Text style={s.brand}>MANA PRAYANAM</Text>
        </View>
        <Animated.Text accessibilityRole="header" style={[s.title, titleStyle]}>Welcome back.</Animated.Text>
        <Animated.View style={[s.subtitleWrap, subtitleStyle]}>
          <Text style={s.subtitle}>Log in with your mobile number.</Text>
        </Animated.View>
        <Vehicles progress={keyboard} />
      </View>

      <View style={[s.card, { paddingBottom: Math.max(insets.bottom, 12) + 6 }]}>
        <View style={s.fieldBlock}>
          <Text style={s.label}>Mobile number</Text>
          <View style={[s.field, !!mobileError && s.fieldError]}>
            <Text style={s.prefix}>+91</Text>
            <TextInput value={mobile} accessibilityLabel="Mobile number"
              onChangeText={(value) => {
                setMobile(value.replace(/\D/g, '').slice(0, 10));
                setMobileError('');
                setError('');
              }}
              keyboardType="phone-pad" autoComplete="tel-national" textContentType="telephoneNumber" maxLength={10}
              returnKeyType="done" onSubmitEditing={submit} editable={!busy}
              placeholder="10-digit number" placeholderTextColor="#8A958D" style={s.input} />
          </View>
          {!!mobileError && <Text style={s.fieldHint}>{mobileError}</Text>}
        </View>
        <Feedback error={error} loading={busy} />
        <Pressable accessibilityRole="button" accessibilityState={{ disabled: busy }} disabled={busy} onPress={submit}
          style={({ pressed }) => [s.submit, ready && s.submitReady, (busy || pressed) && s.dim]}>
          <Text style={s.submitText}>Get OTP</Text>
        </Pressable>
        <Text style={s.newText}>
          New to Mana Prayanam?{' '}
          <Text accessibilityRole="link" style={s.create} onPress={busy ? undefined : () => router.push('/register')}>Create an account</Text>
        </Text>
        <View style={s.legalWrap}>
          <Text style={s.legal}>
            By continuing, you agree to our{' '}
            <Text style={s.legalLink} onPress={() => openTerms('terms')}>Terms of Service</Text>
            {' '}and{' '}
            <Text style={s.legalLink} onPress={() => openTerms('privacy')}>Privacy Policy</Text>.
          </Text>
        </View>
      </View>
      </ScrollView>
    </KeyboardAvoidingView>
  </View>;
}

const s = StyleSheet.create({
  page: { flex: 1, backgroundColor: color.brand },
  scroll: { flexGrow: 1 },
  top: { width: '100%', maxWidth: 560, alignSelf: 'center', paddingHorizontal: 24, paddingBottom: 16 },
  bar: { flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 44 },
  logo: { width: 48, height: 48, borderRadius: 12 },
  brand: { color: '#FFFFFF', fontSize: 15, fontWeight: '600', letterSpacing: 1.6 },
  // Animated.Text skips the shared <Text>, so it names the DM Sans file itself.
  title: { color: '#FFFFFF', fontFamily: FONT.bold, letterSpacing: -0.8 },
  subtitleWrap: { overflow: 'hidden' },
  subtitle: { color: '#DCEFE2', fontSize: 17, lineHeight: 23, fontWeight: '400' },
  vehicles: { flexDirection: 'row', alignItems: 'flex-end', justifyContent: 'center', gap: 12, paddingTop: VEHICLE_GAP,
    overflow: 'hidden' },
  card: { flex: 1, width: '100%', maxWidth: 560, alignSelf: 'center', backgroundColor: '#FFFFFF',
    borderTopLeftRadius: 30, borderTopRightRadius: 30, paddingHorizontal: 24, paddingTop: 26, gap: 16 },
  fieldBlock: { gap: 10 },
  label: { color: INK, fontSize: 16, fontWeight: '600' },
  field: { flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 58, borderWidth: 2, borderColor: color.brand,
    borderRadius: 18, paddingHorizontal: 18 },
  fieldError: { borderColor: color.danger },
  prefix: { color: INK, fontSize: 17, fontWeight: '700' },
  input: { flex: 1, color: INK, fontSize: 17, minHeight: 54, paddingVertical: 10 },
  fieldHint: { color: color.danger, fontSize: 13, paddingHorizontal: 4 },
  submit: { minHeight: 58, borderRadius: 18, backgroundColor: INK, alignItems: 'center', justifyContent: 'center' },
  submitReady: { backgroundColor: color.brand },
  submitText: { color: '#FFFFFF', fontSize: 17, fontWeight: '600' },
  dim: { opacity: 0.7 },
  newText: { color: '#5F6B63', fontSize: 15, lineHeight: 22, textAlign: 'center' },
  create: { color: color.brand, fontWeight: '700' },
  legalWrap: { marginTop: 'auto', borderTopWidth: 1, borderTopColor: '#E6EBE7', paddingTop: 14 },
  legal: { color: '#5F6B63', fontSize: 13, lineHeight: 19, textAlign: 'center' },
  legalLink: { color: INK, fontWeight: '500' },
});
