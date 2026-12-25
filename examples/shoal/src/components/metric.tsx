import { StyleSheet, View } from 'react-native';

import { space } from '@/theme';
import { Icon, IconName } from './icon';
import { Text } from './text';

type Props = { value: string; label: string; icon?: IconName; color?: string; quiet?: string };

/** One number worth reading, with what it measures underneath. */
export function Metric({ value, label, icon, color, quiet }: Props) {
  return (
    <View style={styles.metric}>
      {icon && <Icon name={icon} color={color} />}
      <Text variant="heading" color={color}>
        {value}
      </Text>
      <Text variant="small" color={quiet ?? color}>
        {label}
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  metric: {
    flex: 1,
    gap: space.xs / 2,
  },
});
