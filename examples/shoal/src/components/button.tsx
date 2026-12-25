import { Pressable, PressableProps, StyleProp, StyleSheet, ViewStyle } from 'react-native';

import { inks, radius, space, useTheme } from '@/theme';
import { Text } from './text';

type Props = Omit<PressableProps, 'style' | 'children'> & {
  title: string;
  /** `foam` is the light button that sits on full-colour screens. */
  variant?: 'primary' | 'secondary' | 'accent' | 'foam';
  style?: StyleProp<ViewStyle>;
};

export function Button({ title, variant = 'primary', disabled, style, ...props }: Props) {
  const { colors } = useTheme();

  const looks = {
    primary: { ground: colors.primary, label: colors.onPrimary },
    secondary: { ground: colors.surface, label: colors.text },
    accent: { ground: colors.accent, label: colors.onAccent },
    foam: { ground: inks.foam, label: inks.night },
  };
  const { ground, label } = looks[variant];

  return (
    <Pressable
      role="button"
      disabled={disabled}
      style={({ pressed }) => [
        styles.button,
        { backgroundColor: ground, opacity: disabled ? 0.4 : 1, transform: [{ scale: pressed ? 0.97 : 1 }] },
        style,
      ]}
      {...props}>
      <Text variant="strong" color={label}>
        {title}
      </Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  button: {
    minHeight: 54,
    paddingHorizontal: space.xl,
    borderRadius: radius.full,
    alignItems: 'center',
    justifyContent: 'center',
  },
});
