import { router } from 'expo-router';
import { ReactNode } from 'react';
import { StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { space } from '@/theme';
import { IconButton } from './icon-button';
import { Text } from './text';

type Props = {
  title?: string;
  color?: string;
  /** Modals close, everything else goes back. */
  dismiss?: 'back' | 'close';
  children?: ReactNode;
};

/** Leaves the screen, or goes home when it was opened straight from a link. */
export const leave = () => (router.canGoBack() ? router.back() : router.replace('/'));

export function ScreenHeader({ title, color, dismiss = 'back', children }: Props) {
  const insets = useSafeAreaInsets();

  return (
    <View style={[styles.header, { paddingTop: Math.max(insets.top, space.md) }]}>
      <View style={styles.side}>
        <IconButton icon={dismiss} label={dismiss === 'close' ? 'Close' : 'Back'} color={color} onPress={leave} />
      </View>
      {title && (
        <Text variant="strong" color={color}>
          {title}
        </Text>
      )}
      <View style={[styles.side, styles.end]}>{children}</View>
    </View>
  );
}

const styles = StyleSheet.create({
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: space.sm,
  },
  side: {
    flex: 1,
    minHeight: 44,
    flexDirection: 'row',
    alignItems: 'center',
  },
  end: {
    justifyContent: 'flex-end',
  },
});
