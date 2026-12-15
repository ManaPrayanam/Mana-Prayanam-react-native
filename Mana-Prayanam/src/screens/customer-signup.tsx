import { Ionicons } from '@expo/vector-icons';
import { router, useLocalSearchParams } from 'expo-router';
import { useCallback, useState } from 'react';
import {
  Alert, Image, Keyboard, KeyboardAvoidingView, Modal, Platform, Pressable, ScrollView, StyleSheet,
  useWindowDimensions, View, type TextInputProps,
} from 'react-native';
import Animated, { interpolate, useAnimatedStyle } from 'react-native-reanimated';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';
import { errorMessage } from '@/api/client';
import { checkMobile, loginWithMobile, signupWithMobile, type Gender, type Session } from '@/api/auth';
import { useSession } from '@/auth/session';
import { usePullToRefresh } from '@/components/pull-to-refresh';
import { Feedback } from '@/components/ridego-ui';
import { Text, TextInput } from '@/components/Text';
import { useKeyboardProgress } from '@/hooks/use-keyboard-progress';
import { color } from '@/theme/brand';
import { FONT } from '@/theme/fonts';

const INK = '#0F1A13';
const GREY = '#5F6B63';
const LINE = '#DCE3DE';

const genders = [
  ['woman', 'Woman'], ['man', 'Man'], ['non_binary', 'Non-binary'], ['prefer_not_to_say', 'Prefer not to say'],
] as const;

// A label above a rounded field; the border turns brand green while it has focus.
function BrandField({ label, prefix, error, ...props }: TextInputProps & { label: string; prefix?: string; error?: boolean }) {
  const [focused, setFocused] = useState(false);
  return <View style={s.fieldBlock}>
    <Text style={s.label}>{label}</Text>
    <View style={[s.field, focused && s.fieldFocused, error && s.fieldError]}>
      {prefix ? <Text style={s.prefix}>{prefix}</Text> : null}
      <TextInput {...props} accessibilityLabel={label} placeholderTextColor="#8A958D" style={s.input}
        onFocus={(e) => { setFocused(true); props.onFocus?.(e); }}
        onBlur={(e) => { setFocused(false); props.onBlur?.(e); }} />
    </View>
  </View>;
}

export function CustomerSignup() {
  const insets = useSafeAreaInsets();
  const keyboard = useKeyboardProgress();
  const { height } = useWindowDimensions();
  const compact = height < 700;
  const titleSize = compact ? 30 : 36;
  const { mode } = useLocalSearchParams<{ mode?: string }>();
  const login = mode === 'mobile';
  const { acceptSession } = useSession();
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [gender, setGender] = useState('');
  const [mobile, setMobile] = useState('');
  const [otp, setOtp] = useState('');
  const [open, setOpen] = useState(false);
  const [verified, setVerified] = useState<Session | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const ready = mobile.length === 10 && (login || (!!name.trim() && !!email.trim() && !!gender));

  // Same keypad behaviour as login: the heading shrinks and the subtitle folds away.
  const titleStyle = useAnimatedStyle(() => ({
    fontSize: interpolate(keyboard.value, [0, 1], [titleSize, 24]),
    lineHeight: interpolate(keyboard.value, [0, 1], [titleSize + 4, 28]),
    marginTop: interpolate(keyboard.value, [0, 1], [compact ? 12 : 20, 10]),
  }));
  const subtitleStyle = useAnimatedStyle(() => ({
    maxHeight: interpolate(keyboard.value, [0, 1], [60, 0]),
    marginTop: interpolate(keyboard.value, [0, 1], [8, 0]),
    opacity: interpolate(keyboard.value, [0, 0.6, 1], [1, 0, 0]),
  }));

  const onRefresh = useCallback(async () => {
    Keyboard.dismiss();
    setError('');
    setOpen(false);
    setVerified(null);
    setOtp('');
  }, []);
  const pull = usePullToRefresh(onRefresh);

  async function openSheet() {
    if (!login && (!name.trim() || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim()) || !gender)) {
      setError('Enter your name, a valid email, and select your gender.');
      return;
    }
    if (!/^[6-9]\d{9}$/.test(mobile)) {
      setError('Enter a valid 10-digit Indian mobile number.');
      return;
    }
    setBusy(true);
    setError('');
    try {
      const { exists } = await checkMobile(mobile);
      if (!login && exists) {
        setError('This mobile number is already registered. Log in instead.');
        return;
      }
      if (login && !exists) {
        setError('No account found for this mobile number. Create an account first.');
        return;
      }
      Keyboard.dismiss();
      setOtp('');
      setOpen(true);
    } catch (cause) {
      setError(errorMessage(cause));
    } finally {
      setBusy(false);
    }
  }

  function closeSheet() {
    if (busy || verified) return;
    setOpen(false);
    setError('');
  }

  async function verify() {
    setBusy(true);
    setError('');
    try {
      const session = verified ?? (login
        ? await loginWithMobile(mobile, otp)
        : await signupWithMobile(name.trim(), email.trim(), gender as Gender, mobile, otp));
      if (!verified) {
        Keyboard.dismiss();
        setVerified(session);
        await new Promise<void>((resolve) => setTimeout(resolve, 1100));
      }
      await acceptSession(session);
      router.dismissTo('/');
    } catch (cause) {
      setError(errorMessage(cause));
    } finally {
      setBusy(false);
    }
  }

  function goBack() {
    if (router.canGoBack()) router.back();
    else router.replace('/login');
  }

  function openTerms(kind: 'terms' | 'privacy') {
    Alert.alert(
      kind === 'terms' ? 'Terms of Service' : 'Privacy Policy',
      kind === 'terms'
        ? 'Mana Prayanam terms of service will be available here.'
        : 'Mana Prayanam privacy policy will be available here.',
    );
  }

  const otpReady = verified || otp.length === 4;

  return <View style={s.page}>
    <KeyboardAvoidingView style={s.page} behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
      keyboardVerticalOffset={Platform.OS === 'ios' ? 8 : 0}>
      <ScrollView style={s.page} contentContainerStyle={s.scroll} bounces={false}
        keyboardShouldPersistTaps="handled" keyboardDismissMode="on-drag"
        automaticallyAdjustKeyboardInsets contentInsetAdjustmentBehavior="never"
        refreshControl={pull.control}>
        <View style={[s.top, { paddingTop: insets.top + (compact ? 8 : 14) }]}>
          <View style={s.bar}>
            <Pressable accessibilityRole="button" accessibilityLabel="Back" onPress={goBack} hitSlop={8} style={s.back}>
              <Ionicons name="chevron-back" size={22} color="#FFFFFF" />
            </Pressable>
            <Image source={require('@/assets/images/mana-logo.png')} style={s.logo} resizeMode="contain" accessible={false} />
            <Text style={s.brand}>MANA PRAYANAM</Text>
          </View>
          <Animated.Text accessibilityRole="header" style={[s.title, titleStyle]}>
            {login ? 'Log in with mobile.' : 'Join Mana Prayanam.'}
          </Animated.Text>
          <Animated.View style={[s.subtitleWrap, subtitleStyle]}>
            <Text style={s.subtitle}>{login ? 'We’ll send a code to your number.' : 'Rides in Eluru, from your phone.'}</Text>
          </Animated.View>
        </View>

        <View style={[s.card, { paddingBottom: Math.max(insets.bottom, 12) + 6 }]}>
          {!login && <BrandField label="Full name" placeholder="Your name" value={name} onChangeText={setName}
            autoComplete="name" textContentType="name" maxLength={120} returnKeyType="next" />}
          <BrandField label="Mobile number" prefix="+91" placeholder="10-digit number" value={mobile}
            onChangeText={(value) => setMobile(value.replace(/\D/g, '').slice(0, 10))}
            keyboardType="phone-pad" autoComplete="tel-national" textContentType="telephoneNumber" maxLength={10} />
          {!login && <>
            <BrandField label="Email" placeholder="you@example.com" value={email} onChangeText={setEmail}
              autoComplete="email" textContentType="emailAddress" autoCapitalize="none" keyboardType="email-address"
              maxLength={254} />
            <View style={s.fieldBlock}>
              <Text style={s.label}>Gender</Text>
              <View style={s.chips} accessibilityRole="radiogroup" accessibilityLabel="Gender">
                {genders.map(([value, label]) => {
                  const on = gender === value;
                  return <Pressable key={value} accessibilityRole="radio" accessibilityState={{ checked: on }}
                    onPress={() => { Keyboard.dismiss(); setGender(value); setError(''); }}
                    style={[s.chip, on && s.chipOn]}>
                    <Text style={[s.chipText, on && s.chipTextOn]}>{label}</Text>
                  </Pressable>;
                })}
              </View>
            </View>
          </>}
          <Feedback error={open ? '' : error} loading={busy && !open} />
          <Pressable accessibilityRole="button" accessibilityState={{ disabled: busy }} disabled={busy} onPress={openSheet}
            style={({ pressed }) => [s.submit, ready && s.submitReady, (busy || pressed) && s.dim]}>
            <Text style={s.submitText}>Get OTP</Text>
          </Pressable>
          <Text style={s.newText}>
            {login ? 'Prefer your email? ' : 'Already have an account? '}
            <Text accessibilityRole="link" style={s.link} onPress={busy ? undefined : () => router.replace('/login')}>Log in</Text>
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

    <Modal visible={open} transparent animationType="slide" onRequestClose={closeSheet}>
      <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : undefined} style={s.backdrop}>
        <SafeAreaView edges={['bottom', 'left', 'right']} style={s.sheet}>
          <View style={s.sheetContent}>
            <View style={s.grabber} />
            <Text accessibilityRole="header" style={s.sheetTitle}>
              {verified ? 'Mobile number verified' : 'Verify your mobile number'}
            </Text>
            {verified
              ? <Text accessibilityLiveRegion="polite" style={s.sheetText}>
                {login ? 'You’re signed in.' : 'Your account is ready.'}
              </Text>
              : <>
                <Text style={s.sheetText}>Enter the 4-digit code sent to +91 {mobile}.</Text>
                <BrandField label="Verification code" placeholder="4-digit code" value={otp} editable={!busy}
                  onChangeText={(value) => setOtp(value.replace(/\D/g, '').slice(0, 4))}
                  keyboardType="number-pad" autoComplete="one-time-code" textContentType="oneTimeCode" maxLength={4} />
              </>}
            <Feedback error={error} loading={busy} />
            <Pressable accessibilityRole="button" onPress={verify} disabled={busy || !otpReady}
              style={[s.submit, otpReady && s.submitReady, (busy || !otpReady) && s.dim]}>
              <Text style={s.submitText}>{verified ? 'Go to home' : 'Verify code'}</Text>
            </Pressable>
            {!verified && <Pressable accessibilityRole="button" onPress={closeSheet} disabled={busy} hitSlop={8}>
              <Text style={[s.newText, s.link]}>Edit mobile number</Text>
            </Pressable>}
          </View>
        </SafeAreaView>
      </KeyboardAvoidingView>
    </Modal>
  </View>;
}

const s = StyleSheet.create({
  page: { flex: 1, backgroundColor: color.brand },
  scroll: { flexGrow: 1 },
  top: { width: '100%', maxWidth: 560, alignSelf: 'center', paddingHorizontal: 24, paddingBottom: 26 },
  bar: { flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 44 },
  back: { width: 40, height: 40, borderRadius: 20, backgroundColor: 'rgba(255,255,255,0.18)', alignItems: 'center',
    justifyContent: 'center' },
  logo: { width: 44, height: 44, borderRadius: 12 },
  brand: { color: '#FFFFFF', fontSize: 14, fontWeight: '600', letterSpacing: 1.6 },
  // Animated.Text skips the shared <Text>, so it names the DM Sans file itself.
  title: { color: '#FFFFFF', fontFamily: FONT.bold, letterSpacing: -0.8 },
  subtitleWrap: { overflow: 'hidden' },
  subtitle: { color: '#DCEFE2', fontSize: 17, lineHeight: 23, fontWeight: '400' },
  card: { flex: 1, width: '100%', maxWidth: 560, alignSelf: 'center', backgroundColor: '#FFFFFF',
    borderTopLeftRadius: 30, borderTopRightRadius: 30, paddingHorizontal: 24, paddingTop: 26, gap: 16 },
  fieldBlock: { gap: 8 },
  label: { color: INK, fontSize: 15, fontWeight: '600' },
  field: { flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 56, borderWidth: 1.5, borderColor: LINE,
    borderRadius: 18, paddingHorizontal: 18 },
  fieldFocused: { borderColor: color.brand, borderWidth: 2 },
  fieldError: { borderColor: color.danger },
  prefix: { color: INK, fontSize: 17, fontWeight: '700' },
  input: { flex: 1, color: INK, fontSize: 17, minHeight: 52, paddingVertical: 10 },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  chip: { flexGrow: 1, minHeight: 44, paddingHorizontal: 14, borderRadius: 14, borderWidth: 1.5, borderColor: LINE,
    alignItems: 'center', justifyContent: 'center' },
  chipOn: { backgroundColor: '#E3F4E9', borderColor: color.brand },
  chipText: { color: INK, fontSize: 15, fontWeight: '500' },
  chipTextOn: { color: '#0B6B30', fontWeight: '700' },
  submit: { minHeight: 58, borderRadius: 18, backgroundColor: INK, alignItems: 'center', justifyContent: 'center' },
  submitReady: { backgroundColor: color.brand },
  submitText: { color: '#FFFFFF', fontSize: 17, fontWeight: '600' },
  dim: { opacity: 0.6 },
  newText: { color: GREY, fontSize: 15, lineHeight: 22, textAlign: 'center' },
  link: { color: color.brand, fontWeight: '700' },
  legalWrap: { marginTop: 'auto', borderTopWidth: 1, borderTopColor: '#E6EBE7', paddingTop: 14 },
  legal: { color: GREY, fontSize: 13, lineHeight: 19, textAlign: 'center' },
  legalLink: { color: INK, fontWeight: '500' },
  backdrop: { flex: 1, justifyContent: 'flex-end', backgroundColor: '#00000066' },
  sheet: { backgroundColor: '#FFFFFF', borderTopLeftRadius: 28, borderTopRightRadius: 28 },
  sheetContent: { padding: 24, paddingTop: 12, gap: 16, width: '100%', maxWidth: 560, alignSelf: 'center' },
  grabber: { alignSelf: 'center', width: 40, height: 4, borderRadius: 2, backgroundColor: LINE },
  sheetTitle: { color: INK, fontSize: 24, fontWeight: '700' },
  sheetText: { color: GREY, fontSize: 15, lineHeight: 21 },
});
