import { ReactNode } from 'react';
import { StyleProp, StyleSheet, View, ViewStyle } from 'react-native';

import { gutter, space } from '@/theme';
import { Text } from './text';

type Props = { title: string; children: ReactNode; style?: StyleProp<ViewStyle> };

export function Section({ title, children, style }: Props) {
  return (
    <View style={[styles.section, style]}>
      <Text variant="heading">{title}</Text>
      {children}
    </View>
  );
}

const styles = StyleSheet.create({
  section: {
    paddingHorizontal: gutter,
    gap: space.md,
  },
});
