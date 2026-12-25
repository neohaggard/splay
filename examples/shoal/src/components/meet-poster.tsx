import { StyleSheet, View } from 'react-native';

import { shortDate } from '@/data/format';
import { findMember } from '@/data/members';
import type { Meet } from '@/data/meets';
import { radius, space, useTheme } from '@/theme';
import { Sea } from './sea';
import { PressableLink } from './pressable-link';
import { Text } from './text';

type Props = { meet: Meet; width: number; height: number };

/** A meet as a small printed poster. */
export function MeetPoster({ meet, width, height }: Props) {
  const { scenes } = useTheme();
  const { sky, sun, sea, crest, onSky } = scenes[meet.scene];

  return (
    <PressableLink
      href={`/meets/${meet.id}`}
      label={`${meet.title}, ${shortDate(meet.date)}`}
      style={[styles.poster, { width, height, backgroundColor: sky }]}>
      <View style={[styles.sun, { top: height * 0.42, backgroundColor: sun }]} />
      <View style={styles.sea}>
        <Sea
          width={width}
          height={height * 0.36}
          bands={5}
          sea={sea}
          crest={crest}
          swimmers={[
            { look: findMember(meet.going[2])!, x: 0.7, band: 2, size: 32 },
            { look: findMember(meet.host)!, x: 0.3, band: 3, size: 48 },
          ]}
        />
      </View>
      <View style={styles.words}>
        <Text variant="label" color={onSky}>
          {shortDate(meet.date)}, {meet.time}
        </Text>
        <Text variant="heading" color={onSky}>
          {meet.title}
        </Text>
      </View>
    </PressableLink>
  );
}

const styles = StyleSheet.create({
  poster: {
    borderRadius: radius.lg,
    overflow: 'hidden',
  },
  words: {
    padding: space.lg,
    gap: space.xs,
  },
  sun: {
    position: 'absolute',
    right: 20,
    width: 84,
    height: 84,
    borderRadius: 42,
  },
  sea: {
    position: 'absolute',
    bottom: 0,
  },
});
