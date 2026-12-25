import { useLocalSearchParams } from 'expo-router';
import { StyleSheet, useWindowDimensions, View } from 'react-native';

import { Chart } from '@/components/chart';
import { CrewFaces } from '@/components/crew-faces';
import { Metric } from '@/components/metric';
import { NotFound } from '@/components/not-found';
import { Screen } from '@/components/screen';
import { ScreenHeader } from '@/components/screen-header';
import { Section } from '@/components/section';
import { Text } from '@/components/text';
import { distance, duration, longDate } from '@/data/format';
import { findMember } from '@/data/members';
import { findSpot } from '@/data/spots';
import { feels, paceOf, splitsOf } from '@/data/swims';
import { useClub } from '@/state/club';
import { gutter, inks, onInk, radius, space, useTheme } from '@/theme';

export default function SwimScreen() {
  const { id, fresh } = useLocalSearchParams<{ id: string; fresh?: string }>();
  const { colors } = useTheme();
  const { width, height } = useWindowDimensions();
  const { swims, you } = useClub();

  const swim = swims.find((candidate) => candidate.id === id);
  if (!swim) return <NotFound what="swim" />;

  const spot = findSpot(swim.spot)!;
  const ink = onInk[spot.ink];
  const splits = splitsOf(swim);
  const slowest = Math.max(...splits.map((split) => split.pace));
  const crew = swim.crew.map((member) => findMember(member)!);

  return (
    <Screen above={inks[spot.ink]} lightStatusBar={ink === inks.foam}>
      <Chart
        width={width}
        height={Math.max(280, height * 0.4)}
        view={{ ...spot.view, span: spot.view.span * 1.15 }}
        course={spot.course}
        land={inks[spot.ink]}
      />
      <View style={styles.header}>
        <ScreenHeader color={ink} />
      </View>

      <View style={[styles.summary, { backgroundColor: inks[spot.ink] }]}>
        <Text variant="strong" color={ink}>
          {fresh ? `Saved. That’s swim ${swim.id}.` : longDate(swim.date)}
        </Text>
        <Text variant="hero" color={ink}>
          {distance(swim.metres)}
        </Text>
        <Text variant="heading" color={ink}>
          {spot.name}
        </Text>
        <View style={styles.metrics}>
          <Metric value={duration(swim.seconds)} label="Time" color={ink} />
          <Metric value={duration(paceOf(swim))} label="Per 100 m" color={ink} />
          <Metric value={`${swim.water}°`} label={feels[swim.feel].name} color={ink} />
        </View>
      </View>

      <View style={styles.details}>
        {swim.note && (
          <Text variant="heading" style={styles.note}>
            {swim.note}
          </Text>
        )}

        <Section title="Pace along the way">
          <View style={styles.splits}>
            {splits.map((split) => (
              <View key={split.to} style={styles.split}>
                <Text variant="small" color={colors.muted} style={styles.to}>
                  {split.to} m
                </Text>
                <View style={[styles.lane, { backgroundColor: colors.surface }]}>
                  <View
                    style={[
                      styles.pace,
                      { width: `${(split.pace / slowest) ** 3 * 100}%`, backgroundColor: colors.chartInk },
                    ]}
                  />
                </View>
                <Text variant="label" style={styles.time}>
                  {duration(split.pace)}
                </Text>
              </View>
            ))}
          </View>
        </Section>

        <Section title={crew.length ? 'In the water' : 'On your own'}>
          <CrewFaces crew={[you, ...crew]} />
        </Section>
      </View>
    </Screen>
  );
}

const styles = StyleSheet.create({
  header: {
    position: 'absolute',
    left: 0,
    right: 0,
  },
  summary: {
    padding: gutter,
    gap: space.xs,
  },
  metrics: {
    flexDirection: 'row',
    gap: space.md,
    marginTop: space.md,
  },
  details: {
    paddingVertical: space.xl,
    gap: space.xxl,
  },
  note: {
    paddingHorizontal: gutter,
  },
  splits: {
    gap: space.sm,
  },
  split: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.sm,
  },
  to: {
    width: 56,
  },
  lane: {
    flex: 1,
    height: 18,
    borderRadius: radius.full,
    overflow: 'hidden',
  },
  pace: {
    height: '100%',
    borderRadius: radius.full,
  },
  time: {
    width: 36,
    textAlign: 'right',
  },
});
