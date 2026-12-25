import { Link, useLocalSearchParams } from 'expo-router';
import { StyleSheet, useWindowDimensions, View } from 'react-native';

import { Chart } from '@/components/chart';
import { Metric } from '@/components/metric';
import { NotFound } from '@/components/not-found';
import { Screen } from '@/components/screen';
import { ScreenHeader } from '@/components/screen-header';
import { Sea } from '@/components/sea';
import { PressableLink } from '@/components/pressable-link';
import { Text } from '@/components/text';
import { groundFor } from '@/data/caps';
import { distance } from '@/data/format';
import { findMember } from '@/data/members';
import { findSpot } from '@/data/spots';
import { useClub } from '@/state/club';
import { gutter, inks, onInk, radius, space, useTheme } from '@/theme';

export default function MemberScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const { colors, scenes } = useTheme();
  const { width, height } = useWindowDimensions();
  const { you } = useClub();

  const member = id === you.id ? you : findMember(id);
  if (!member) return <NotFound what="swimmer" />;

  const ground = groundFor(member);
  const ink = onInk[ground];
  const spot = findSpot(member.spot)!;
  const face = Math.round(Math.min(height * 0.25, width * 0.5));
  const [first, last] = member.name.split(' ');

  return (
    <Screen ground={scenes.morning.sea} above={inks[ground]} lightStatusBar={ink === inks.foam}>
      <View style={[styles.poster, { backgroundColor: inks[ground] }]}>
        <ScreenHeader color={ink}>
          {member.id === 'you' && (
            <Link href="/cap" style={styles.edit}>
              <Text variant="strong" color={ink}>
                Change cap
              </Text>
            </Link>
          )}
        </ScreenHeader>
        <View style={[styles.name, { paddingBottom: face * 0.6 }]}>
          <Text variant="hero" color={ink}>
            {first}
            {'\n'}
            {last}
          </Text>
          <Text variant="heading" color={ink}>
            {member.role ? `${member.role}, since ${member.joined}` : `Since ${member.joined}`}
          </Text>
        </View>
        <Sea
          width={width}
          height={face}
          bands={4}
          reach={1.1}
          sea={scenes.morning.sea}
          crest={scenes.morning.crest}
          swimmers={[{ look: member, x: 0.68, band: 1, size: face }]}
        />
      </View>

      <View style={styles.below}>
        <Text variant="title" color={inks.foam}>
          {member.about}
        </Text>
        <View style={styles.metrics}>
          <Metric value={member.swims.toLocaleString('en-AU')} label="Swims" color={inks.foam} />
          <Metric value={distance(member.longest)} label="Longest" color={inks.foam} />
        </View>
        <PressableLink href={`/spots/${spot.id}`} style={[styles.spot, { backgroundColor: colors.background }]}>
          <View style={styles.map}>
            <Chart width={104} height={84} view={spot.view} />
          </View>
          <View style={styles.usually}>
            <Text variant="small" color={colors.muted}>
              Usually at
            </Text>
            <Text variant="heading">{spot.name}</Text>
          </View>
        </PressableLink>
      </View>
    </Screen>
  );
}

const styles = StyleSheet.create({
  poster: {
    overflow: 'hidden',
  },
  edit: {
    padding: space.md,
  },
  name: {
    paddingHorizontal: gutter,
    gap: space.sm,
  },
  below: {
    paddingHorizontal: gutter,
    paddingBottom: space.xl,
    gap: space.xl,
  },
  metrics: {
    flexDirection: 'row',
  },
  spot: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.lg,
    borderRadius: radius.lg,
    overflow: 'hidden',
  },
  map: {
    width: 104,
    height: 84,
  },
  usually: {
    flex: 1,
  },
});
