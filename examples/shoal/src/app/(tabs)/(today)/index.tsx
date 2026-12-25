import { router } from 'expo-router';
import { Pressable, StyleSheet, useWindowDimensions, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Icon } from '@/components/icon';
import { MeetCard } from '@/components/meet-card';
import { Metric } from '@/components/metric';
import { Screen } from '@/components/screen';
import { Afloat, Sea } from '@/components/sea';
import { Swimmer } from '@/components/swimmer';
import { PressableLink } from '@/components/pressable-link';
import { Text } from '@/components/text';
import { clock, longDate } from '@/data/format';
import { meets } from '@/data/meets';
import { findMember } from '@/data/members';
import { findSpot } from '@/data/spots';
import { nowHour, tideAt, today } from '@/data/tides';
import { useClub } from '@/state/club';
import { gutter, space, useTheme } from '@/theme';

const swimmers: Afloat[] = [
  { look: findMember('hamish')!, x: 0.26, band: 3, size: 44 },
  { look: findMember('marg')!, x: 0.46, band: 4, size: 60 },
];

export default function TodayScreen() {
  const { colors, scenes } = useTheme();
  const { width } = useWindowDimensions();
  const insets = useSafeAreaInsets();
  const { you } = useClub();

  const { sky, sun, sea, crest, onSky, onSea } = scenes.morning;
  const spot = findSpot(you.spot)!;
  const tide = tideAt(nowHour);

  return (
    <Screen ground={sea} above={sky} lightStatusBar={onSky === onSea}>
      <View style={[styles.sky, { backgroundColor: sky, paddingTop: Math.max(insets.top, space.md) }]}>
        <View style={[styles.sun, { backgroundColor: sun }]} />

        <View style={styles.top}>
          <PressableLink href={`/spots/${spot.id}`}>
            <Text variant="strong" color={onSky}>
              {spot.name}
            </Text>
            <Text variant="small" color={onSky}>
              {longDate(today)}, {clock(nowHour)}
            </Text>
          </PressableLink>
          <Pressable role="link" aria-label="You and settings" onPress={() => router.push('/settings')}>
            <Swimmer look={you} size={46} />
          </Pressable>
        </View>

        <Text variant="hero" color={onSky} style={styles.call}>
          Get in before nine
        </Text>
      </View>

      <Sea width={width} height={220} bands={7} reach={0.86} sea={sea} crest={crest} swimmers={swimmers} />

      <View style={styles.below}>
        <View style={styles.metrics}>
          <Metric icon="water" value={`${spot.water}°`} label="Water" color={onSea} />
          <Metric icon="swell" value={`${spot.swell} m`} label={`Swell, ${spot.period} s`} color={onSea} />
          <Metric icon="wind" value={spot.wind} label="Turns at 9" color={onSea} />
        </View>

        <PressableLink href="/tides" style={[styles.tide, { borderTopColor: crest }]}>
          <Icon name={tide.rising ? 'up' : 'down'} color={onSea} />
          <Text variant="strong" color={onSea} style={styles.grow}>
            Tide {tide.metres.toFixed(1)} m, high at {clock(tide.next.hour)}
          </Text>
          <Icon name="forward" color={onSea} size={20} />
        </PressableLink>

        <MeetCard meet={meets[0]} when="Tomorrow" ground={colors.background} />
      </View>
    </Screen>
  );
}

const styles = StyleSheet.create({
  sky: {
    paddingHorizontal: gutter,
    overflow: 'hidden',
  },
  sun: {
    position: 'absolute',
    right: 28,
    bottom: -78,
    width: 156,
    height: 156,
    borderRadius: 78,
  },
  top: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  call: {
    maxWidth: 300,
    marginTop: space.xl,
    marginBottom: space.xxl,
  },
  below: {
    paddingHorizontal: gutter,
    paddingBottom: space.xl,
    gap: space.lg,
  },
  metrics: {
    flexDirection: 'row',
    gap: space.md,
  },
  tide: {
    minHeight: 48,
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.sm,
    borderTopWidth: 1,
    paddingTop: space.md,
  },
  grow: {
    flex: 1,
  },
});
