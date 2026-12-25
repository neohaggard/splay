import type { ReactNode } from 'react';
import { StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { gutter, space, useTheme } from '@/theme';

/** The inside of a sheet. The phone draws the sheet itself; see sheet.web.tsx for browsers. */
export function Sheet({ children }: { children: ReactNode }) {
  const { colors } = useTheme();
  const insets = useSafeAreaInsets();
  return (
    <View
      style={[styles.sheet, { backgroundColor: colors.background, paddingBottom: Math.max(insets.bottom, gutter) }]}>
      {children}
    </View>
  );
}

const styles = StyleSheet.create({
  sheet: {
    padding: gutter,
    paddingTop: space.xxl,
    gap: space.xl,
  },
});
