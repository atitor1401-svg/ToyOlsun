import { DarkTheme, DefaultTheme, ThemeProvider } from '@react-navigation/native';
import { Stack } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import 'react-native-reanimated';
import { SafeAreaProvider } from 'react-native-safe-area-context';

import { useColorScheme } from '@/hooks/use-color-scheme';
import { initMetaSdk } from '@/lib/metaSdk';
import * as Sentry from '@sentry/react-native';
import { useEffect, useState } from 'react';
import { useFonts } from 'expo-font';
import * as SplashScreen from 'expo-splash-screen';
import { fontAssets } from '@/lib/typography';
import { AuthProvider } from '@/lib/auth/AuthProvider';
import AppErrorBoundary from '@/components/AppErrorBoundary';

// Keep the splash screen up until the premium fonts are ready, so text
// doesn't jump from the system font to the real one on first frame.
SplashScreen.preventAutoHideAsync().catch((e: unknown) => console.warn('_layout:', e));

Sentry.init({
  dsn: 'https://83214329125c99254d7f8a563e3deaaa@o4512069923307520.ingest.de.sentry.io/4512069926912080',

  // No IP address, cookies or user data is attached to events.
  // For more information, visit: https://docs.sentry.io/platforms/react-native/data-management/data-collected/
  sendDefaultPii: false,

  // Enable Logs
  enableLogs: true,

  // Configure Session Replay
  replaysSessionSampleRate: 0,
  replaysOnErrorSampleRate: 0,
  integrations: [Sentry.mobileReplayIntegration(), Sentry.feedbackIntegration()],

  // uncomment the line below to enable Spotlight (https://spotlightjs.com)
  // spotlight: __DEV__,
});

export const unstable_settings = {
  anchor: '(tabs)',
};

export default Sentry.wrap(function RootLayout() {
  const colorScheme = useColorScheme();
  const [fontsLoaded, fontError] = useFonts(fontAssets);
  // Never block the app on fonts: after 3 s show it with system fonts.
  const [fontTimeout, setFontTimeout] = useState(false);
  const ready = fontsLoaded || !!fontError || fontTimeout;

  useEffect(() => {
    initMetaSdk();
    const timer = setTimeout(() => setFontTimeout(true), 3000);
    return () => clearTimeout(timer);
  }, []);

  useEffect(() => {
    if (ready) SplashScreen.hideAsync().catch((e: unknown) => console.warn('_layout:', e));
  }, [ready]);

  if (!ready) return null;

    return (
    <SafeAreaProvider>
      <AppErrorBoundary>
      <AuthProvider>
      <ThemeProvider value={colorScheme === 'dark' ? DarkTheme : DefaultTheme}>
        <Stack>
          <Stack.Screen name="(tabs)" options={{ headerShown: false }} />
          <Stack.Screen name="modal" options={{ presentation: 'modal', title: 'Modal' }} />
        </Stack>
        <StatusBar style="auto" />
      </ThemeProvider>
      </AuthProvider>
      </AppErrorBoundary>
    </SafeAreaProvider>
  );
});
