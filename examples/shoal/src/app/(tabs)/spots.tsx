import { useState } from 'react';
import { StyleSheet, useWindowDimensions, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Chart, project } from '@/components/chart';
import { Chips } from '@/components/chips';
import { Screen } from '@/components/screen';
import { PressableLink } from '@/components/pressable-link';
import { Text } from '@/components/text';
import { distance } from '@/data/format';
import { Spot, spots } from '@/data/spots';
import { gutter, inks, onInk, radius, space, useTheme } from '@/theme';

const filters = [
  { value: 'all', label: 'All' },
  { value: 'today', label: 'Good today' },
  { value: 'easy', label: 'Easy' },
  { value: 'long', label: 'Over 1.5 km' },
] as const;

type Filter = (typeof filters)[number]['value'];

const matches: Record<Filter, (spot: Spot) => boolean> = {
  all: () => true,
  today: (spot) => spot.verdict === 'good',
  easy: (spot) => spot.level === 'Easy',
  long: (spot) => spot.distance > 1500,
};

export default function SpotsScreen() {
  const { colors } = useTheme();
  const { width, height } = useWindowDimensions();
  const insets = useSafeAreaInsets();
  const [filter, setFilter] = useState<Filter>('all');

  const shown = spots.filter(matches[filter]);
  const mapHeight = Math.round(Math.max(330, height * 0.5));

  // Zoom out until every pin fits, and keep some land on the left for the title.
  const span = Math.max(960, (1010 * width) / mapHeight);
  const coastView = { x: span / 2 - 40, y: 572, span };

  return (
    <Screen above={colors.chartLand}>
      <View style={{ height: mapHeight }}>
        <Chart width={width} height={mapHeight} view={coastView} />
        <Text variant="display" color={colors.text} style={[styles.title, { top: Math.max(insets.top, space.lg) }]}>
          Spots
        </Text>
        {shown.map((spot) => {
          const [x, y] = project(spot.pin, coastView, width, mapHeight);
          return (
            <PressableLink
              key={spot.id}
              href={`/spots/${spot.id}`}
              label={spot.name}
              style={[
                styles.pin,
                { left: x - 17, top: y - 17, backgroundColor: inks[spot.ink], borderColor: colors.text },
              ]}>
              <Text variant="label" color={onInk[spot.ink]}>
                {spots.indexOf(spot) + 1}
              </Text>
            </PressableLink>
          );
        })}
      </View>

      <View style={styles.list}>
        <Chips options={filters} value={filter} onChange={setFilter} />
        <View>
          {shown.map((spot) => (
            <SpotRow key={spot.id} spot={spot} number={spots.indexOf(spot) + 1} />
          ))}
        </View>
      </View>
    </Screen>
  );
}

function SpotRow({ spot, number }: { spot: Spot; number: number }) {
  const { colors } = useTheme();
  const verdicts = { good: colors.good, caution: colors.caution, poor: colors.poor };

  return (
    <PressableLink href={`/spots/${spot.id}`} style={[styles.row, { borderBottomColor: colors.line }]}>
      <Text variant="title" style={styles.number}>
        {number}
      </Text>
      <View style={styles.about}>
        <Text variant="strong">{spot.name}</Text>
        <Text variant="small" color={verdicts[spot.verdict]}>
          {spot.call}
        </Text>
      </View>
      <Text variant="strong">{distance(spot.distance)}</Text>
    </PressableLink>
  );
}

const styles = StyleSheet.create({
  title: {
    position: 'absolute',
    left: gutter,
  },
  pin: {
    position: 'absolute',
    width: 34,
    height: 34,
    borderWidth: 2,
    borderRadius: radius.full,
    alignItems: 'center',
    justifyContent: 'center',
  },
  list: {
    padding: gutter,
    gap: space.sm,
  },
  row: {
    minHeight: 68,
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.md,
    borderBottomWidth: 1,
  },
  number: {
    width: 30,
  },
  about: {
    flex: 1,
    gap: 2,
  },
});
