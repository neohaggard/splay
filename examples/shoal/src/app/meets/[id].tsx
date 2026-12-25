import { router, useLocalSearchParams } from 'expo-router';
import { StyleSheet, useWindowDimensions, View } from 'react-native';

import { Button } from '@/components/button';
import { CrewFaces } from '@/components/crew-faces';
import { Icon } from '@/components/icon';
import { NotFound } from '@/components/not-found';
import { Screen } from '@/components/screen';
import { ScreenHeader } from '@/components/screen-header';
import { Afloat, Sea } from '@/components/sea';
import { Section } from '@/components/section';
import { PressableLink } from '@/components/pressable-link';
import { Text } from '@/components/text';
import { Timeline } from '@/components/timeline';
import { distance, longDate } from '@/data/format';
import { findMeet } from '@/data/meets';
import { findMember } from '@/data/members';
import { findSpot } from '@/data/spots';
import { useClub } from '@/state/club';
import { gutter, space, useTheme } from '@/theme';

/** Room in the water for the first six people going, and a place at the front for you. */
const places = [
  { x: 0.7, band: 4, size: 72 },
  { x: 0.58, band: 2, size: 38 },
  { x: 0.2, band: 5, size: 94 },
  { x: 0.42, band: 3, size: 52 },
  { x: 0.92, band: 3, size: 54 },
  { x: 0.14, band: 2, size: 36 },
];
const yourPlace = { x: 0.62, band: 6, size: 118 };

export default function MeetScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const { colors, scenes } = useTheme();
  const { width, height } = useWindowDimensions();
  const { you, going } = useClub();

  const meet = findMeet(id);
  if (!meet) return <NotFound what="meet" />;

  const { sky, sun, sea, crest, onSky, onSea } = scenes[meet.scene];
  const spot = findSpot(meet.spot)!;
  const isGoing = going.includes(meet.id);
  const others = meet.going.map((member) => findMember(member)!);
  const everyone = isGoing ? [you, ...others] : others;
  const seaHeight = Math.max(230, height * 0.33);

  const swimmers: Afloat[] = others.slice(0, places.length).map((look, index) => ({ look, ...places[index] }));
  if (isGoing) swimmers.push({ look: you, ...yourPlace });

  return (
    <Screen
      above={sky}
      lightStatusBar={onSky === onSea}
      footer={
        <Button
          title={isGoing ? 'You’re in' : 'I’m in'}
          variant={isGoing ? 'secondary' : 'accent'}
          onPress={() => router.push(`/check-in?meet=${meet.id}`)}
        />
      }>
      <View style={[styles.poster, { backgroundColor: sky }]}>
        <View style={[styles.sun, { backgroundColor: sun, bottom: seaHeight - 116 }]} />
        <ScreenHeader color={onSky} />
        <View style={styles.title}>
          <Text variant="strong" color={onSky}>
            {longDate(meet.date)}, {meet.time}
          </Text>
          <Text variant="hero" color={onSky}>
            {meet.title}
          </Text>
        </View>
        <Sea width={width} height={seaHeight} bands={7} sea={sea} crest={crest} swimmers={swimmers} />
      </View>

      <View style={styles.details}>
        <View style={styles.about}>
          <Text>{meet.about}</Text>
          <PressableLink href={`/spots/${spot.id}`} style={styles.where}>
            <Icon name="spots" />
            <Text variant="strong" style={styles.grow}>
              {spot.name}, {distance(meet.distance)}
            </Text>
            <Icon name="forward" size={20} color={colors.muted} />
          </PressableLink>
        </View>

        <Section title="The plan">
          <Timeline steps={meet.plan.map(({ time, text }) => ({ at: time, text }))} />
        </Section>

        <Section title="Bring">
          {meet.bring.map((item) => (
            <View key={item} style={styles.item}>
              <Icon name="check" size={20} color={colors.good} />
              <Text>{item}</Text>
            </View>
          ))}
        </Section>

        <Section title={`${everyone.length} going`}>
          <CrewFaces crew={everyone} />
        </Section>
      </View>
    </Screen>
  );
}

const styles = StyleSheet.create({
  poster: {
    overflow: 'hidden',
  },
  sun: {
    position: 'absolute',
    right: -30,
    width: 180,
    height: 180,
    borderRadius: 90,
  },
  title: {
    paddingHorizontal: gutter,
    paddingBottom: 72,
    gap: space.sm,
  },
  details: {
    paddingVertical: space.xl,
    gap: space.xxl,
  },
  about: {
    paddingHorizontal: gutter,
    gap: space.sm,
  },
  where: {
    minHeight: 48,
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.sm,
  },
  grow: {
    flex: 1,
  },
  item: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.sm,
  },
});
