import { StatusBar } from 'expo-status-bar';
import { ReactNode } from 'react';
import { ScrollView, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { gutter, space, useTheme } from '@/theme';

type Props = {
  children: ReactNode;
  /** The colour behind everything. Calm screens leave it out. */
  ground?: string;
  /** The colour that shows when the screen is pulled down, to match what is at the top. */
  above?: string;
  /** Light text in the status bar, for dark or saturated colours at the top. */
  lightStatusBar?: boolean;
  /** Buttons that stay at the bottom while the rest scrolls. */
  footer?: ReactNode;
};

export function Screen({ children, ground, above, lightStatusBar, footer }: Props) {
  const { colors, mode } = useTheme();
  const insets = useSafeAreaInsets();
  const background = ground ?? colors.background;

  return (
    <View style={[styles.screen, { backgroundColor: background }]}>
      <StatusBar style={(lightStatusBar ?? mode === 'dark') ? 'light' : 'dark'} />
      <ScrollView
        contentContainerStyle={[styles.content, { paddingBottom: footer ? 0 : insets.bottom }]}
        showsVerticalScrollIndicator={false}
        keyboardShouldPersistTaps="handled">
        {above && <View style={[styles.above, { backgroundColor: above }]} />}
        {children}
      </ScrollView>
      {footer && (
        <View
          style={[styles.footer, { paddingBottom: Math.max(insets.bottom, space.lg), backgroundColor: background }]}>
          {footer}
        </View>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  screen: {
    flex: 1,
  },
  content: {
    flexGrow: 1,
  },
  above: {
    position: 'absolute',
    top: -600,
    left: 0,
    right: 0,
    height: 600,
  },
  footer: {
    paddingTop: space.md,
    paddingHorizontal: gutter,
    gap: space.sm,
  },
});
