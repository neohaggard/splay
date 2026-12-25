import { router } from 'expo-router';
import { Pressable, ScrollView, StyleSheet, TextInput, View } from 'react-native';

import { Button } from '@/components/button';
import { FeelTile } from '@/components/feel-tile';
import { Screen } from '@/components/screen';
import { ScreenHeader } from '@/components/screen-header';
import { Section } from '@/components/section';
import { Swimmer } from '@/components/swimmer';
import { Text } from '@/components/text';
import { members } from '@/data/members';
import { Feel, feels } from '@/data/swims';
import { useClub } from '@/state/club';
import { gutter, radius, space, type, useTheme } from '@/theme';

export default function WaterScreen() {
  const { colors } = useTheme();
  const { draft, changeDraft, saveDraft } = useClub();

  const toggleCrew = (id: string) =>
    changeDraft({ crew: draft.crew.includes(id) ? draft.crew.filter((member) => member !== id) : [...draft.crew, id] });

  const save = () => {
    const id = saveDraft();
    router.dismissTo('/seasons');
    router.push(`/swims/${id}?fresh=1`);
  };

  return (
    <Screen footer={<Button title="Save swim" variant="accent" onPress={save} />}>
      <ScreenHeader title="3 of 3" />
      <View style={styles.steps}>
        <Text variant="display" style={styles.question}>
          How was the water?
        </Text>

        <View style={styles.feels}>
          {(Object.keys(feels) as Feel[]).map((feel) => (
            <FeelTile key={feel} feel={feel} selected={draft.feel === feel} onPress={() => changeDraft({ feel })} />
          ))}
        </View>

        <Section title="Who was in?" style={styles.bleed}>
          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.crew}>
            {members.map((member) => {
              const selected = draft.crew.includes(member.id);
              return (
                <Pressable
                  key={member.id}
                  role="checkbox"
                  aria-label={member.name}
                  aria-checked={selected}
                  onPress={() => toggleCrew(member.id)}
                  style={styles.member}>
                  <View style={[styles.face, { borderColor: selected ? colors.text : 'transparent' }]}>
                    <Swimmer look={member} size={58} />
                  </View>
                  <Text variant="label" color={selected ? colors.text : colors.muted}>
                    {member.name.split(' ')[0]}
                  </Text>
                </Pressable>
              );
            })}
          </ScrollView>
        </Section>

        <Section title="Anything to remember?">
          <TextInput
            aria-label="Note"
            value={draft.note}
            onChangeText={(note) => changeDraft({ note })}
            placeholder="Saw a turtle"
            placeholderTextColor={colors.muted}
            multiline
            style={[styles.note, { backgroundColor: colors.surface, color: colors.text }]}
          />
        </Section>
      </View>
    </Screen>
  );
}

const styles = StyleSheet.create({
  steps: {
    paddingBottom: space.lg,
    gap: space.xl,
  },
  question: {
    paddingHorizontal: gutter,
  },
  feels: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: space.md,
    paddingHorizontal: gutter,
  },
  bleed: {
    paddingRight: 0,
  },
  crew: {
    gap: space.sm,
    paddingRight: gutter,
  },
  member: {
    alignItems: 'center',
    gap: space.xs,
  },
  face: {
    padding: 3,
    borderWidth: 2.5,
    borderRadius: radius.full,
  },
  note: {
    ...type.body,
    minHeight: 64,
    padding: space.lg,
    borderRadius: radius.md,
  },
});
