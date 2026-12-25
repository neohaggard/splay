import { Pressable, StyleSheet, View } from 'react-native';

import { radius, space, useTheme } from '@/theme';
import { Icon, IconName } from './icon';
import { Text } from './text';

type Props<Value extends string> = {
  options: readonly { value: Value; label: string; icon?: IconName }[];
  value: Value;
  onChange: (value: Value) => void;
};

/** A row of choices where one is always picked. */
export function Chips<Value extends string>({ options, value, onChange }: Props<Value>) {
  const { colors } = useTheme();

  return (
    <View style={styles.row} role="radiogroup">
      {options.map((option) => {
        const selected = option.value === value;
        const ink = selected ? colors.onPrimary : colors.text;

        return (
          <Pressable
            key={option.value}
            role="radio"
            aria-checked={selected}
            onPress={() => onChange(option.value)}
            style={[styles.chip, { backgroundColor: selected ? colors.primary : colors.surface }]}>
            {option.icon && <Icon name={option.icon} color={ink} size={18} />}
            <Text variant="label" color={ink}>
              {option.label}
            </Text>
          </Pressable>
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  row: {
    flexDirection: 'row',
    gap: space.sm,
  },
  chip: {
    minHeight: 40,
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.xs,
    paddingHorizontal: space.lg,
    borderRadius: radius.full,
  },
});
