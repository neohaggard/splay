import { StyleSheet, View } from 'react-native';

import { findMember } from '@/data/members';
import type { Meet } from '@/data/meets';
import { useClub } from '@/state/club';
import { radius, space, useTheme } from '@/theme';
import { SwimmerStack } from './swimmer-stack';
import { PressableLink } from './pressable-link';
import { Text } from './text';

type Props = { meet: Meet; /** Tomorrow, or a date. */ when: string; ground: string };

/** The next meet at a glance: what, when, and the faces already going. */
export function MeetCard({ meet, when, ground }: Props) {
  const { colors } = useTheme();
  const { you, going } = useClub();

  const isGoing = going.includes(meet.id);
  const faces = [...(isGoing ? [you] : []), ...meet.going.map((id) => findMember(id)!)];

  return (
    <PressableLink href={`/meets/${meet.id}`} style={[styles.card, { backgroundColor: ground }]}>
      <View style={styles.words}>
        <Text variant="small" color={colors.muted}>
          {when}, {meet.time}
        </Text>
        <Text variant="title">{meet.title}</Text>
      </View>
      <View style={styles.faces}>
        <SwimmerStack looks={faces} size={38} edge={ground} />
        <Text variant="strong">{isGoing ? 'You’re in' : `${meet.going.length} going`}</Text>
      </View>
    </PressableLink>
  );
}

const styles = StyleSheet.create({
  card: {
    padding: space.lg,
    borderRadius: radius.lg,
    gap: space.md,
  },
  words: {
    gap: space.xs,
  },
  faces: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
});
