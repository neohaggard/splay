import { router } from 'expo-router';
import { useState } from 'react';
import { Pressable, StyleSheet, useWindowDimensions, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { CapShape } from '@/components/cap-shape';
import { Icon } from '@/components/icon';
import { IconButton } from '@/components/icon-button';
import { Screen } from '@/components/screen';
import { SeasonChart } from '@/components/season-chart';
import { Section } from '@/components/section';
import { PressableLink } from '@/components/pressable-link';
import { Text } from '@/components/text';
import { WaterLine } from '@/components/water-line';
import { distance, shortDate } from '@/data/format';
import { findSpot, spots } from '@/data/spots';
import { seasonName, seasonOf } from '@/data/swims';
import { useClub } from '@/state/club';
import { gutter, inks, space, useTheme } from '@/theme';

const latest = 2026;
const first = 2024;

export default function SeasonsScreen() {
  const { colors } = useTheme();
  const { width } = useWindowDimensions();
  const insets = useSafeAreaInsets();
  const { swims: allSwims } = useClub();
  const [season, setSeason] = useState(latest);
  const [spot, setSpot] = useState<string | null>(null);

  const swims = allSwims.filter((swim) => seasonOf(swim.date) === season);
  const metres = swims.reduce((total, swim) => total + swim.metres, 0);
  const longest = swims.reduce((best, swim) => (swim.metres > best.metres ? swim : best));
  const coldest = swims.reduce((best, swim) => (swim.water < best.water ? swim : best));
  const visited = spots.filter(({ id }) => swims.some((swim) => swim.spot === id));

  const showSeason = (next: number) => {
    setSeason(next);
    setSpot(null);
  };

  return (
    <Screen ground={inks.night} lightStatusBar>
      <View style={[styles.top, { paddingTop: Math.max(insets.top, space.md) }]}>
        <View style={styles.switcher}>
          <Text variant="heading" color={inks.foam} style={styles.season}>
            Season {seasonName(season)}
          </Text>
          <View style={season === first && styles.off}>
            <IconButton
              icon="back"
              label="Season before"
              color={inks.foam}
              disabled={season === first}
              onPress={() => showSeason(season - 1)}
            />
          </View>
          <View style={season === latest && styles.off}>
            <IconButton
              icon="forward"
              label="Season after"
              color={inks.foam}
              disabled={season === latest}
              onPress={() => showSeason(season + 1)}
            />
          </View>
        </View>

        <Text variant="hero" color={inks.foam}>
          {swims.length} swims,{'\n'}
          {Math.round(metres / 1000)} km
        </Text>

        <SeasonChart swims={swims} spot={spot} color={inks.foam} onPressSwim={(id) => router.push(`/swims/${id}`)} />

        <View style={styles.key}>
          {visited.map(({ id, name, ink }) => (
            <Pressable
              key={id}
              role="button"
              aria-selected={spot === id}
              onPress={() => setSpot(spot === id ? null : id)}
              style={[styles.keyItem, { opacity: spot && spot !== id ? 0.45 : 1 }]}>
              <CapShape color={inks[ink]} size={24} />
              <Text variant="small" color={inks.foam}>
                {name}
              </Text>
              <Text variant="label" color={inks.foam}>
                {swims.filter((swim) => swim.spot === id).length}
              </Text>
            </Pressable>
          ))}
        </View>
      </View>

      <View style={[styles.sheet, { backgroundColor: colors.background }]}>
        <Section title={`Coldest was ${coldest.water}°`}>
          <WaterLine swims={swims} width={width - gutter * 2} />
        </Section>

        <Section title="Longest">
          <Pressable style={styles.longest} onPress={() => router.push(`/swims/${longest.id}`)}>
            <Text variant="hero" style={styles.grow}>
              {distance(longest.metres)}
            </Text>
            <View style={styles.end}>
              <Text variant="strong">{findSpot(longest.spot)!.name}</Text>
              <Text variant="small" color={colors.muted}>
                {shortDate(longest.date)}
              </Text>
            </View>
          </Pressable>
        </Section>

        <Section title="Every swim">
          <View>
            {[...swims].reverse().map((swim) => (
              <PressableLink
                key={swim.id}
                href={`/swims/${swim.id}`}
                style={[styles.swim, { borderTopColor: colors.line }]}>
                <CapShape color={inks[findSpot(swim.spot)!.ink]} size={30} />
                <View style={styles.grow}>
                  <Text variant="strong">{findSpot(swim.spot)!.name}</Text>
                  <Text variant="small" color={colors.muted}>
                    {shortDate(swim.date)}
                  </Text>
                </View>
                <Text variant="strong">{distance(swim.metres)}</Text>
                <Icon name="forward" size={18} color={colors.muted} />
              </PressableLink>
            ))}
          </View>
        </Section>
      </View>
    </Screen>
  );
}

const styles = StyleSheet.create({
  top: {
    paddingHorizontal: gutter,
    paddingBottom: space.xl,
  },
  switcher: {
    minHeight: 48,
    flexDirection: 'row',
    alignItems: 'center',
    marginRight: -space.sm,
  },
  season: {
    flex: 1,
  },
  off: {
    opacity: 0.3,
  },
  key: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    columnGap: space.lg,
    rowGap: space.xs,
    marginTop: space.lg,
  },
  keyItem: {
    minHeight: 32,
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.xs,
  },
  sheet: {
    paddingVertical: space.xl,
    gap: space.xxl,
  },
  longest: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  end: {
    alignItems: 'flex-end',
  },
  grow: {
    flex: 1,
  },
  swim: {
    minHeight: 64,
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.md,
    borderTopWidth: 1,
  },
});
