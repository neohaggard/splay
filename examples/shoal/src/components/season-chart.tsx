import { Pressable, StyleSheet, View } from 'react-native';

import { findSpot } from '@/data/spots';
import { monthIndex, seasonMonths, Swim } from '@/data/swims';
import { inks, space } from '@/theme';
import { CapShape } from './cap-shape';
import { Text } from './text';

type Props = {
  swims: Swim[];
  color: string;
  /** Only this spot stays bright. */
  spot: string | null;
  onPressSwim: (id: string) => void;
};

/** A season as stacks of caps: one for every swim, piled up by month and coloured by where it was. */
export function SeasonChart({ swims, color, spot, onPressSwim }: Props) {
  return (
    <View style={styles.months}>
      {seasonMonths.map((month, index) => {
        const stack = swims.filter((swim) => monthIndex(swim.date) === index);

        return (
          <View key={month} style={styles.month}>
            <Text variant="label" color={color}>
              {stack.length || ''}
            </Text>
            <View style={styles.stack}>
              {[...stack].reverse().map((swim) => {
                const { name, ink } = findSpot(swim.spot)!;
                return (
                  <Pressable
                    key={swim.id}
                    aria-label={`${name}, ${swim.date}`}
                    onPress={() => onPressSwim(swim.id)}
                    style={styles.cap}>
                    <CapShape color={inks[ink]} opacity={spot && spot !== swim.spot ? 0.18 : 1} />
                  </Pressable>
                );
              })}
            </View>
            <Text variant="label" color={color}>
              {month}
            </Text>
          </View>
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  months: {
    flexDirection: 'row',
    alignItems: 'flex-end',
    justifyContent: 'space-between',
    minHeight: 250,
  },
  month: {
    alignItems: 'center',
    gap: space.xs,
  },
  stack: {
    width: 38,
    alignItems: 'center',
    paddingTop: space.xs,
  },
  cap: {
    // Caps nest, so each one hides the hollow of the one above it.
    height: 17,
  },
});
