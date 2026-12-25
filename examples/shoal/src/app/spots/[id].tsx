import { router, useLocalSearchParams } from 'expo-router';
import { StyleSheet, useWindowDimensions, View } from 'react-native';

import { Button } from '@/components/button';
import { Chart } from '@/components/chart';
import { CrewFaces } from '@/components/crew-faces';
import { DepthProfile } from '@/components/depth-profile';
import { Icon } from '@/components/icon';
import { Metric } from '@/components/metric';
import { NotFound } from '@/components/not-found';
import { Screen } from '@/components/screen';
import { ScreenHeader } from '@/components/screen-header';
import { Section } from '@/components/section';
import { Text } from '@/components/text';
import { Timeline } from '@/components/timeline';
import { distance } from '@/data/format';
import { findMember } from '@/data/members';
import { findSpot } from '@/data/spots';
import { useClub } from '@/state/club';
import { gutter, inks, onInk, radius, space, useTheme } from '@/theme';

export default function SpotScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const { colors } = useTheme();
  const { width, height } = useWindowDimensions();
  const { you, chooseSpot } = useClub();

  const spot = findSpot(id);
  if (!spot) return <NotFound what="spot" />;

  const ink = onInk[spot.ink];
  const mapHeight = Math.round(Math.max(260, height * 0.36));

  const logHere = () => {
    chooseSpot(spot.id);
    router.push('/log/distance');
  };

  return (
    <Screen
      above={inks[spot.ink]}
      lightStatusBar={ink === inks.foam}
      footer={<Button title="Log a swim here" variant="accent" onPress={logHere} />}>
      <View style={[styles.poster, { backgroundColor: inks[spot.ink] }]}>
        <ScreenHeader color={ink} />
        <View style={styles.name}>
          <Text variant="hero" color={ink}>
            {spot.name}
          </Text>
          <Text color={ink}>{spot.summary}</Text>
        </View>
        <View style={styles.metrics}>
          <Metric value={distance(spot.distance)} label={spot.level} color={ink} />
          <Metric value={spot.swell ? `${spot.swell} m` : 'Flat'} label="Swell" color={ink} />
          <Metric value={`${spot.water}°`} label="Water" color={ink} />
        </View>
      </View>

      <Chart width={width} height={mapHeight} view={spot.view} course={spot.course} land={inks[spot.ink]} />

      <View style={styles.details}>
        <Section title="How to swim it">
          <Timeline steps={spot.steps} />
        </Section>

        <Section title="What’s under you">
          <DepthProfile depths={spot.depths} length={spot.distance} width={width - gutter * 2} />
        </Section>

        <View style={[styles.watch, { backgroundColor: colors.surface }]}>
          <Icon name="warning" />
          <Text style={styles.watchText}>{spot.watch}</Text>
        </View>

        <Section title="Regulars">
          <CrewFaces crew={spot.regulars.map((regular) => (regular === 'you' ? you : findMember(regular)!))} />
        </Section>
      </View>
    </Screen>
  );
}

const styles = StyleSheet.create({
  poster: {
    paddingBottom: space.lg,
  },
  name: {
    paddingHorizontal: gutter,
    gap: space.sm,
  },
  metrics: {
    flexDirection: 'row',
    gap: space.md,
    paddingHorizontal: gutter,
    paddingTop: space.lg,
  },
  details: {
    paddingVertical: space.xl,
    gap: space.xxl,
  },
  watch: {
    flexDirection: 'row',
    gap: space.md,
    marginHorizontal: gutter,
    padding: space.lg,
    borderRadius: radius.md,
  },
  watchText: {
    flex: 1,
  },
});
