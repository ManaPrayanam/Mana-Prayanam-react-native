import 'react-native-gesture-handler';
import { GestureHandlerRootView } from 'react-native-gesture-handler';
import { Stack, useRouter, useSegments } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { useEffect } from 'react';
import { ActivityIndicator, StyleSheet, View } from 'react-native';
import {
  configureReanimatedLogger,
  ReanimatedLogLevel,
} from 'react-native-reanimated';
import { useFonts } from 'expo-font';
import { SessionProvider, useSession } from '@/auth/session';
import { FONT_FILES } from '@/theme/fonts';
import { color } from '@/theme/brand';

configureReanimatedLogger({
  level: ReanimatedLogLevel.error,
  strict: false,
});

const screenOptions = {
  headerStyle: { backgroundColor: color.canvas },
  headerTintColor: color.brand,
  headerShadowVisible: false,
  contentStyle: { backgroundColor: color.canvas },
  headerBackButtonDisplayMode: 'minimal' as const,
};

const AUTH_SCREENS = new Set(['welcome', 'login', 'register', 'verify-otp']);

function Navigation() {
  const { session, loading: sessionLoading } = useSession();
  // DM Sans (same as the driver app). If a font fails to load, carry on with the system font.
  const [fontsLoaded, fontError] = useFonts(FONT_FILES);
  const loading = sessionLoading || (!fontsLoaded && !fontError);
  const signedIn = Boolean(session);
  const router = useRouter();
  const segments = useSegments();

  useEffect(() => {
    if (loading) return;
    const root = String(segments[0] ?? '');

    if (!signedIn) {
      // Logged out: start on the welcome screen
      if (!AUTH_SCREENS.has(root)) {
        router.replace('/welcome');
      }
      return;
    }

    // Logged in — leave auth screens
    if (!root || AUTH_SCREENS.has(root) || root === 'index' || root === 'explore') {
      router.replace('/(tabs)');
    }
  }, [loading, signedIn, segments, router]);

  if (loading) {
    return (
      <View style={styles.boot}>
        <ActivityIndicator size="large" color={color.brand} />
      </View>
    );
  }

  // Keep every screen mounted — Stack.Protected was leaving a blank stack on APK sign-out.
  return (
    <Stack screenOptions={screenOptions}>
      <Stack.Screen name="index" options={{ headerShown: false }} />
      <Stack.Screen name="explore" options={{ headerShown: false }} />
      <Stack.Screen name="welcome" options={{ headerShown: false }} />
      <Stack.Screen name="login" options={{ headerShown: false }} />
      <Stack.Screen name="register" options={{ headerShown: false }} />
      <Stack.Screen name="verify-otp" options={{ headerShown: false }} />
      <Stack.Screen name="(tabs)" options={{ headerShown: false }} />
      <Stack.Screen
        name="destination"
        options={{
          headerShown: false,
          animation: 'slide_from_right',
          gestureEnabled: true,
        }}
      />
      <Stack.Screen
        name="pick-on-map"
        options={{
          headerShown: false,
          animation: 'slide_from_right',
          gestureEnabled: true,
        }}
      />
      <Stack.Screen
        name="confirm-pickup"
        options={{
          headerShown: false,
          animation: 'slide_from_right',
          gestureEnabled: true,
        }}
      />
      <Stack.Screen
        name="ride-quote"
        options={{
          headerShown: false,
          animation: 'slide_from_right',
          gestureEnabled: true,
        }}
      />
      <Stack.Screen name="ride/[id]" options={{ title: 'Mana Prayanam' }} />
      <Stack.Screen name="vehicles" options={{ title: 'Mana Prayanam' }} />
    </Stack>
  );
}

export default function Layout() {
  return (
    <GestureHandlerRootView style={styles.root}>
      <SessionProvider>
        <StatusBar style="dark" />
        <Navigation />
      </SessionProvider>
    </GestureHandlerRootView>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: color.canvas },
  boot: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: color.canvas,
  },
});
