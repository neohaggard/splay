import { Link } from 'expo-router';
import { StyleSheet, View } from 'react-native';

import { Chips } from '@/components/chips';
import { Icon } from '@/components/icon';
import { Screen } from '@/components/screen';
import { ScreenHeader } from '@/components/screen-header';
import { Section } from '@/components/section';
import { Swimmer } from '@/components/swimmer';
import { PressableLink } from '@/components/pressable-link';
import { Text } from '@/components/text';
import { Toggle } from '@/components/toggle';
import { findSpot } from '@/data/spots';
import { useClub } from '@/state/club';
import { useSettings } from '@/state/settings';
import { gutter, space, useTheme } from '@/theme';

const appearances = [
  { value: 'system', label: 'Phone', icon: 'phone' },
  { value: 'light', label: 'Light', icon: 'sun' },
  { value: 'dark', label: 'Dark', icon: 'moon' },
] as const;

export default function SettingsScreen() {
  const { colors } = useTheme();
  const { you } = useClub();
  const { appearance, setAppearance, alerts, toggleAlert } = useSettings();

  return (
    <Screen>
      <ScreenHeader />
      <View style={styles.sections}>
        <PressableLink href="/crew/you" style={styles.you}>
          <Swimmer look={you} size={88} />
          <View style={styles.words}>
            <Text variant="title">{you.name}</Text>
            <Text color={colors.muted}>Swimming since {you.joined}</Text>
          </View>
          <Icon name="forward" size={20} color={colors.muted} />
        </PressableLink>

        <Section title="Look">
          <Chips options={appearances} value={appearance} onChange={setAppearance} />
          <View>
            <LinkRow href="/cap" icon="crew" label="Your cap" />
            <LinkRow href={`/spots/${you.spot}`} icon="spots" label="Home spot" value={findSpot(you.spot)!.name} />
          </View>
        </Section>

        <Section title="Tell me when">
          <View>
            <Toggle
              icon="sun"
              label="It’s going to be good"
              about="The night before, if the morning looks calm"
              value={alerts.conditions}
              onToggle={() => toggleAlert('conditions')}
            />
            <Toggle
              icon="clock"
              label="A meet changes"
              about="New time, new spot, or called off"
              value={alerts.meets}
              onToggle={() => toggleAlert('meets')}
            />
            <Toggle
              icon="bell"
              label="A friend is getting in"
              about="People you have swum with this season"
              value={alerts.crew}
              onToggle={() => toggleAlert('crew')}
            />
          </View>
        </Section>

        <LinkRow href="/welcome" icon="swell" label="See the welcome again" inset />
      </View>
    </Screen>
  );
}

type LinkRowProps = {
  href: React.ComponentProps<typeof Link>['href'];
  icon: React.ComponentProps<typeof Icon>['name'];
  label: string;
  value?: string;
  /** For a row that is not inside a section. */
  inset?: boolean;
};

function LinkRow({ href, icon, label, value, inset }: LinkRowProps) {
  const { colors } = useTheme();

  return (
    <PressableLink href={href} style={[styles.row, { borderTopColor: colors.line }, inset && styles.inset]}>
      <Icon name={icon} />
      <Text variant="strong" style={styles.words}>
        {label}
      </Text>
      {value && <Text color={colors.muted}>{value}</Text>}
      <Icon name="forward" size={20} color={colors.muted} />
    </PressableLink>
  );
}

const styles = StyleSheet.create({
  sections: {
    paddingTop: space.sm,
    paddingBottom: space.xxl,
    gap: space.xxl,
  },
  you: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.lg,
    paddingHorizontal: gutter,
  },
  words: {
    flex: 1,
  },
  row: {
    minHeight: 56,
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.md,
    borderTopWidth: 1,
  },
  inset: {
    marginHorizontal: gutter,
  },
});
