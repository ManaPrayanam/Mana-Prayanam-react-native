import { useFonts } from 'expo-font';
import { SplashScreen, Stack } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { useEffect } from 'react';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { C } from '@/theme/brand';
import { FONT_FILES } from '@/theme/fonts';
import { ApplicationProvider } from '@/state/application';

// Keep the splash up until DM Sans is ready, so text never flashes in the system font.
SplashScreen.preventAutoHideAsync();

export default function Layout() {
  const [loaded, error] = useFonts(FONT_FILES);
  const ready = loaded || !!error;
  useEffect(() => { if (ready) SplashScreen.hideAsync(); }, [ready]);
  if (!ready) return null;
  return <SafeAreaProvider><ApplicationProvider><StatusBar style="dark" /><Stack screenOptions={{ headerShown: false, contentStyle: { backgroundColor: C.canvas } }} /></ApplicationProvider></SafeAreaProvider>;
}
