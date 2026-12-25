import { router } from 'expo-router';
import { Pressable, StyleSheet, useWindowDimensions, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Button } from '@/components/button';
import { Chart, ChartView } from '@/components/chart';
import { ScreenHeader } from '@/components/screen-header';
import { Text } from '@/components/text';
import { distance } from '@/data/format';
import { spots } from '@/data/spots';
import { useClub } from '@/state/club';
import { gutter, inks, onInk, space, useTheme } from '@/theme';

/** Moves the coast over to the right, so the name has the land to itself. */
const beside = ({ x, y, span }: ChartView): ChartView => ({ x: x - span * 0.72, y, span: span * 2.3 });

export default function WhereScreen() {
  const { colors } = useTheme();
  const { width } = useWindowDimensions();
  const insets = useSafeAreaInsets();
  const { draft, chooseSpot } = useClub();

  return (
    <View style={[styles.screen, { backgroundColor: colors.background }]}>
      <ScreenHeader dismiss="close" title="1 of 3" />
      <Text variant="display" style={styles.question}>
        Where did you swim?
      </Text>

      <View style={styles.spots}>
        {spots.map((spot) => {
          const selected = draft.spot === spot.id;
          const ink = onInk[spot.ink];

          return (
            <Pressable
              key={spot.id}
              role="radio"
              aria-checked={selected}
              onPress={() => chooseSpot(spot.id)}
              style={[styles.spot, { backgroundColor: inks[spot.ink], flex: selected ? 3.2 : 1 }]}>
              {selected && (
                <View style={styles.map}>
                  <Chart
                    width={width}
                    height={280}
                    view={beside(spot.view)}
                    course={spot.course}
                    land={inks[spot.ink]}
                  />
                </View>
              )}
              <View style={styles.words}>
                <Text variant={selected ? 'title' : 'heading'} color={ink}>
                  {spot.name}
                </Text>
                {selected && (
                  <Text variant="strong" color={ink}>
                    {spot.id === 'old-baths' ? '50 m pool' : `Usually ${distance(spot.distance)}`}
                  </Text>
                )}
              </View>
            </Pressable>
          );
        })}
      </View>

      <View style={[styles.footer, { paddingBottom: Math.max(insets.bottom, space.lg) }]}>
        <Button title="Next" onPress={() => router.push('/log/distance')} />
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  screen: {
    flex: 1,
  },
  question: {
    paddingHorizontal: gutter,
    paddingBottom: space.lg,
  },
  spots: {
    flex: 1,
  },
  spot: {
    minHeight: 44,
    justifyContent: 'center',
    overflow: 'hidden',
  },
  words: {
    maxWidth: 230,
    paddingLeft: gutter,
    gap: space.xs,
  },
  map: {
    ...StyleSheet.absoluteFill,
    justifyContent: 'center',
  },
  footer: {
    paddingHorizontal: gutter,
    paddingTop: space.lg,
  },
});
