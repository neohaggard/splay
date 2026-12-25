import { Pressable, PressableProps, StyleSheet } from 'react-native';

import { Icon, IconName } from './icon';

type Props = Omit<PressableProps, 'style' | 'children'> & { icon: IconName; label: string; color?: string };

/** A bare icon with a full-size touch target around it. */
export function IconButton({ icon, label, color, ...props }: Props) {
  return (
    <Pressable
      role="button"
      aria-label={label}
      hitSlop={4}
      style={({ pressed }) => [styles.target, { opacity: pressed ? 0.5 : 1 }]}
      {...props}>
      <Icon name={icon} color={color} size={26} />
    </Pressable>
  );
}

const styles = StyleSheet.create({
  target: {
    width: 44,
    height: 44,
    alignItems: 'center',
    justifyContent: 'center',
  },
});
