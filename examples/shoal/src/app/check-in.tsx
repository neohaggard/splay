import { useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';

import { Button } from '@/components/button';
import { Icon } from '@/components/icon';
import { leave } from '@/components/screen-header';
import { Sheet } from '@/components/sheet';
import { SwimmerStack } from '@/components/swimmer-stack';
import { Text } from '@/components/text';
import { longWeekday } from '@/data/format';
import { findMeet, meets } from '@/data/meets';
import { findMember } from '@/data/members';
import { useClub } from '@/state/club';
import { radius, space, useTheme } from '@/theme';

const groups = [
  { id: 'easy', name: 'Easy', about: 'About 2:30 per 100 m' },
  { id: 'middle', name: 'Middle', about: 'About 2:00 per 100 m' },
  { id: 'fast', name: 'Fast', about: 'Under 1:40 per 100 m' },
];

export default function CheckInSheet() {
  const { meet: id } = useLocalSearchParams<{ meet?: string }>();
  const { colors } = useTheme();
  const { going, toggleGoing } = useClub();
  const [group, setGroup] = useState('middle');

  const meet = findMeet(id ?? '') ?? meets[0];
  const isGoing = going.includes(meet.id);

  /** Three or so faces to each group, so you can see who you would be with. */
  const inGroup = (index: number) => meet.going.filter((_, i) => i % 3 === index).map((member) => findMember(member)!);

  const answer = () => {
    toggleGoing(meet.id);
    leave();
  };

  return (
    <Sheet>
      <View style={styles.title}>
        <Text variant="title">{isGoing ? 'Can’t make it?' : 'Which group?'}</Text>
        <Text color={colors.muted}>
          {meet.title}, {longWeekday(meet.date)} {meet.time}
        </Text>
      </View>

      <View style={styles.groups} role="radiogroup">
        {groups.map(({ id: groupId, name, about }, index) => {
          const selected = group === groupId;
          return (
            <Pressable
              key={groupId}
              role="radio"
              aria-checked={selected}
              onPress={() => setGroup(groupId)}
              style={[
                styles.group,
                { backgroundColor: colors.surface, borderColor: selected ? colors.text : 'transparent' },
              ]}>
              <View style={styles.words}>
                <Text variant="heading">{name}</Text>
                <Text variant="small" color={colors.muted}>
                  {about}
                </Text>
              </View>
              {selected ? (
                <Icon name="check" />
              ) : (
                <SwimmerStack looks={inGroup(index)} size={32} max={3} edge={colors.surface} />
              )}
            </Pressable>
          );
        })}
      </View>

      <Button
        title={isGoing ? 'Take me off the list' : 'Count me in'}
        variant={isGoing ? 'secondary' : 'accent'}
        onPress={answer}
      />
    </Sheet>
  );
}

const styles = StyleSheet.create({
  title: {
    gap: space.xs,
  },
  groups: {
    gap: space.sm,
  },
  group: {
    minHeight: 76,
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.md,
    paddingHorizontal: space.lg,
    borderWidth: 2.5,
    borderRadius: radius.md,
  },
  words: {
    flex: 1,
  },
});
