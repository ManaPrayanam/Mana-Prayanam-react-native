import { router } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { Image, Pressable, StyleSheet, useWindowDimensions, View } from 'react-native';
import { Text } from '@/components/Text';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

const LIME = '#D9EE79';

// First screen for riders. Same look as the driver app's welcome, with rider wording.
export function WelcomeScreen() {
  const insets = useSafeAreaInsets();
  const { height, width } = useWindowDimensions();
  const compact = height < 740;
  const horizontal = width < 360 ? 22 : 28;

  return (
    <View style={styles.page}>
      <StatusBar style="dark" />
      <View style={styles.screen}>
        <View style={styles.art} pointerEvents="none">
          <Image
            source={require('@/assets/images/welcome-auto-bike.png')}
            resizeMode="contain"
            style={styles.artImage}
            accessible={false}
          />
        </View>
        <View style={[styles.header, { paddingTop: insets.top + (compact ? 14 : 22), paddingHorizontal: horizontal }]}>
          <View style={styles.brand} accessibilityLabel="Mana Prayanam">
            <Image source={require('@/assets/images/mana-logo.png')} style={styles.logo} resizeMode="contain" accessible={false} />
            <View><Text style={styles.brandName}>MANA PRAYANAM</Text><Text style={styles.brandCaption}>RIDES IN ELURU</Text></View>
          </View>
          <Text accessibilityRole="header" style={[styles.title, { fontSize: compact ? 36 : 42, lineHeight: compact ? 40 : 46, marginTop: compact ? 18 : 28 }]}>
            Auto or bike.{'\n'}Ride in minutes.
          </Text>
          <Text style={[styles.subtitle, { marginTop: compact ? 18 : 24 }]}>
            See your fare before you book.{'\n'}Pay in cash or UPI.
          </Text>
        </View>
        <View style={[styles.footer, { paddingBottom: Math.max(insets.bottom, 16) + 8, paddingHorizontal: horizontal }]}>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Get started"
            onPress={() => router.push('/login')}
            style={({ pressed }) => [styles.button, pressed && styles.pressed]}
          >
            <Text style={styles.buttonText}>Get Started</Text>
          </Pressable>
        </View>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  page: { flex: 1, backgroundColor: LIME, alignItems: 'center' },
  screen: { flex: 1, width: '100%', maxWidth: 560, overflow: 'hidden', backgroundColor: LIME },
  // Full illustration width, road anchored to the bottom so the auto stays clear of the button.
  art: { position: 'absolute', left: 0, bottom: 0, width: '100%', aspectRatio: 948 / 1769 },
  artImage: { ...StyleSheet.absoluteFill, width: '100%', height: '100%' },
  header: { zIndex: 1 },
  brand: { flexDirection: 'row', alignItems: 'center', gap: 9 },
  logo: { width: 48, height: 48, borderRadius: 12 },
  brandName: { color: '#080A05', fontSize: 11, fontWeight: '800', letterSpacing: 1 },
  brandCaption: { color: '#30361D', fontSize: 8, fontWeight: '700', letterSpacing: 1.9, marginTop: 3 },
  title: { color: '#080A05', fontWeight: '800', letterSpacing: -2.3 },
  subtitle: { color: '#14190C', fontSize: 16, lineHeight: 22, fontWeight: '500', maxWidth: 300 },
  footer: { marginTop: 'auto', zIndex: 1, paddingTop: 12 },
  button: { minHeight: 60, borderRadius: 23, backgroundColor: '#070805', alignItems: 'center', justifyContent: 'center', paddingHorizontal: 24, paddingVertical: 16 },
  pressed: { opacity: 0.8, transform: [{ scale: 0.99 }] },
  buttonText: { color: '#FFFFFF', fontSize: 16, fontWeight: '600' },
});
