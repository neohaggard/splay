import { useFonts } from 'expo-font';
import { Stack } from 'expo-router';
import * as SplashScreen from 'expo-splash-screen';
import { useEffect } from 'react';
import { Platform } from 'react-native';
import { GestureHandlerRootView } from 'react-native-gesture-handler';

import { ClubProvider } from '@/state/club';
import { SettingsProvider } from '@/state/settings';

SplashScreen.preventAutoHideAsync();

/** Opening a modal from a link puts the tabs behind it. */
export const unstable_settings = { anchor: '(tabs)' };

export default function RootLayout() {
  const [ready] = useFonts({
    'DelaGothicOne-Regular': require('@/assets/fonts/DelaGothicOne-Regular.ttf'),
    'HankenGrotesk-Medium': require('@/assets/fonts/HankenGrotesk-Medium.ttf'),
    'HankenGrotesk-Bold': require('@/assets/fonts/HankenGrotesk-Bold.ttf'),
  });

  useEffect(() => {
    if (ready) SplashScreen.hideAsync();
  }, [ready]);

  if (!ready) return null;

  return (
    <GestureHandlerRootView style={{ flex: 1 }}>
      <SettingsProvider>
        <ClubProvider>
          <Stack screenOptions={{ headerShown: false }}>
            <Stack.Screen name="(tabs)" />
            {/* Full screen, so dragging the water down doesn’t drag the whole flow away. */}
            <Stack.Screen name="log" options={{ presentation: 'fullScreenModal' }} />
            <Stack.Screen
              name="check-in"
              options={{
                // On the web a form sheet fills the page, so the Sheet component draws its own over a see-through route.
                presentation: Platform.select({ web: 'transparentModal', default: 'formSheet' }),
                animation: Platform.select({ web: 'none', default: 'default' }),
                sheetAllowedDetents: 'fitToContents',
                sheetGrabberVisible: true,
                sheetCornerRadius: 28,
              }}
            />
          </Stack>
        </ClubProvider>
      </SettingsProvider>
    </GestureHandlerRootView>
  );
}
