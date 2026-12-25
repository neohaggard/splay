import { Pressable, StyleSheet, View } from 'react-native';
import Animated from 'react-native-reanimated';

import { inks, radius, space, useTheme } from '@/theme';
import { Icon, IconName } from './icon';
import { Text } from './text';

type Props = { icon: IconName; label: string; about: string; value: boolean; onToggle: () => void };

export function Toggle({ icon, label, about, value, onToggle }: Props) {
  const { colors } = useTheme();

  return (
    <Pressable
      role="switch"
      aria-label={label}
      aria-checked={value}
      onPress={onToggle}
      style={[styles.row, { borderTopColor: colors.line }]}>
      <Icon name={icon} />
      <View style={styles.words}>
        <Text variant="strong">{label}</Text>
        <Text variant="small" color={colors.muted}>
          {about}
        </Text>
      </View>
      <View style={[styles.track, { backgroundColor: value ? colors.good : colors.line }]}>
        <Animated.View style={[styles.thumb, { transform: [{ translateX: value ? 20 : 0 }] }]} />
      </View>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  row: {
    minHeight: 68,
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.md,
    paddingVertical: space.md,
    borderTopWidth: 1,
  },
  words: {
    flex: 1,
  },
  track: {
    width: 50,
    height: 30,
    padding: 3,
    borderRadius: radius.full,
  },
  thumb: {
    width: 24,
    height: 24,
    borderRadius: radius.full,
    backgroundColor: inks.foam,
    transitionProperty: 'transform',
    transitionDuration: 160,
  },
});
