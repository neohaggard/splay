import { StyleSheet, View } from 'react-native';

import type { Member } from '@/data/members';
import { space } from '@/theme';
import { PressableLink } from './pressable-link';
import { Swimmer } from './swimmer';
import { Text } from './text';

/** Everyone involved, by face and first name. Each one opens their page. */
export function CrewFaces({ crew }: { crew: Member[] }) {
  return (
    <View style={styles.faces}>
      {crew.map((member) => (
        <PressableLink key={member.id} href={`/crew/${member.id}`} label={member.name} style={styles.face}>
          <Swimmer look={member} size={56} />
          <Text variant="label">{member.id === 'you' ? 'You' : member.name.split(' ')[0]}</Text>
        </PressableLink>
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  faces: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: space.md,
  },
  face: {
    width: 60,
    alignItems: 'center',
    gap: space.xs,
  },
});
