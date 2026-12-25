import { ScrollView, StyleSheet, useWindowDimensions, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { MeetPoster } from '@/components/meet-poster';
import { Screen } from '@/components/screen';
import { Afloat, Sea } from '@/components/sea';
import { Section } from '@/components/section';
import { Swimmer } from '@/components/swimmer';
import { PressableLink } from '@/components/pressable-link';
import { Text } from '@/components/text';
import { meets } from '@/data/meets';
import { findMember, members } from '@/data/members';
import { findSpot } from '@/data/spots';
import { useClub } from '@/state/club';
import { gutter, space, useTheme } from '@/theme';

/** Where each of us floats at the top of the screen: across, band of swell, size. */
const places: Record<string, [x: number, band: number, size: number]> = {
  tom: [0.2, 1, 30],
  dev: [0.42, 1, 32],
  anwen: [0.66, 1, 30],
  ollie: [0.88, 1, 32],
  jun: [0.1, 2, 42],
  saoirse: [0.32, 2, 44],
  lena: [0.56, 2, 42],
  kofi: [0.78, 2, 44],
  hamish: [0.2, 3, 62],
  rosa: [0.48, 3, 60],
  priya: [0.75, 3, 62],
  teo: [0.05, 4, 84],
  marg: [0.93, 4, 86],
};

export default function CrewScreen() {
  const { colors, scenes } = useTheme();
  const { width } = useWindowDimensions();
  const insets = useSafeAreaInsets();
  const { you } = useClub();

  const { sky, sea, crest, onSky, onSea } = scenes.dusk;
  const shoal: Afloat[] = [
    ...Object.entries(places).map(([id, [x, band, size]]) => ({ look: findMember(id)!, x, band, size })),
    { look: you, x: 0.5, band: 5, size: 112 },
  ];

  return (
    <Screen above={sky} lightStatusBar={onSky === onSea}>
      <View style={[styles.sky, { backgroundColor: sky, paddingTop: Math.max(insets.top, space.lg) }]}>
        <Text variant="hero" color={onSky}>
          {members.length + 1} of us
        </Text>
        <Text variant="heading" color={onSky}>
          Merrin Coast crew
        </Text>
      </View>
      <View style={[styles.water, { backgroundColor: sky }]}>
        <Sea width={width} height={264} bands={6} sea={sea} crest={crest} swimmers={shoal} />
      </View>

      <View style={styles.sections}>
        <Section title="Coming up" style={styles.bleed}>
          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.posters}>
            {meets.map((meet) => (
              <MeetPoster key={meet.id} meet={meet} width={186} height={250} />
            ))}
          </ScrollView>
        </Section>

        <Section title="Everyone">
          <View>
            {[you, ...members].map((member) => (
              <PressableLink
                key={member.id}
                href={`/crew/${member.id}`}
                style={[styles.member, { borderTopColor: colors.line }]}>
                <Swimmer look={member} size={48} />
                <View style={styles.about}>
                  <Text variant="strong">{member.id === 'you' ? 'You' : member.name}</Text>
                  <Text variant="small" color={colors.muted}>
                    {member.role ?? findSpot(member.spot)!.name}
                  </Text>
                </View>
                <Text variant="strong">{member.swims.toLocaleString('en-AU')}</Text>
              </PressableLink>
            ))}
          </View>
        </Section>
      </View>
    </Screen>
  );
}

const styles = StyleSheet.create({
  sky: {
    paddingHorizontal: gutter,
    paddingBottom: space.xxl,
    gap: space.xs,
  },
  water: {
    overflow: 'hidden',
  },
  sections: {
    paddingVertical: space.xl,
    gap: space.xxl,
  },
  bleed: {
    paddingRight: 0,
  },
  posters: {
    gap: space.md,
    paddingRight: gutter,
  },
  member: {
    minHeight: 72,
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.md,
    borderTopWidth: 1,
  },
  about: {
    flex: 1,
  },
});
