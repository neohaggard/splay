import { StyleSheet, View } from 'react-native';

import type { Look } from '@/data/members';
import { useTheme } from '@/theme';
import { Swimmer } from './swimmer';

type Props = {
  looks: (Look & { id: string })[];
  size?: number;
  max?: number;
  /** Matches what is behind the stack. */ edge?: string;
};

/** Overlapping faces, for showing who is in at a glance. */
export function SwimmerStack({ looks, size = 36, max = 6, edge }: Props) {
  const { colors } = useTheme();

  return (
    <View style={styles.row}>
      {looks.slice(0, max).map((look, index) => (
        <View
          key={look.id}
          style={[styles.ring, { borderColor: edge ?? colors.background, marginLeft: index ? -size * 0.28 : -2 }]}>
          <Swimmer look={look} size={size} />
        </View>
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  row: {
    flexDirection: 'row',
  },
  ring: {
    borderWidth: 2,
    borderRadius: 999,
  },
});
