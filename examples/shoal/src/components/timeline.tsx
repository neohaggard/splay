import { StyleSheet, View } from 'react-native';

import { space, useTheme } from '@/theme';
import { Text } from './text';

type Props = { steps: { at: string; text: string }[] };

/** What happens, in order, with the time or place each step happens at. */
export function Timeline({ steps }: Props) {
  const { colors } = useTheme();

  return (
    <View>
      {steps.map((step) => (
        <View key={step.at} style={[styles.step, { borderTopColor: colors.line }]}>
          <Text variant="strong" style={styles.at}>
            {step.at}
          </Text>
          <Text style={styles.text}>{step.text}</Text>
        </View>
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  step: {
    flexDirection: 'row',
    gap: space.md,
    paddingVertical: space.md,
    borderTopWidth: 1,
  },
  at: {
    width: 72,
  },
  text: {
    flex: 1,
  },
});
