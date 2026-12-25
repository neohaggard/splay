import { router } from 'expo-router';
import type { BottomTabBarProps } from 'expo-router/js-tabs';
import { Fragment } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { radius, space, useTheme } from '@/theme';
import { Icon, IconName } from './icon';
import { Text } from './text';

const tabs: Record<string, { label: string; icon: IconName }> = {
  '(today)': { label: 'Today', icon: 'today' },
  spots: { label: 'Spots', icon: 'spots' },
  crew: { label: 'Crew', icon: 'crew' },
  seasons: { label: 'Seasons', icon: 'seasons' },
};

export function TabBar({ state, emitter, navigateToTab }: BottomTabBarProps) {
  const { colors } = useTheme();
  const insets = useSafeAreaInsets();

  return (
    <View
      style={[
        styles.bar,
        {
          backgroundColor: colors.background,
          borderTopColor: colors.line,
          paddingBottom: Math.max(insets.bottom, space.sm),
        },
      ]}>
      {state.routes.map((route, index) => {
        const { label, icon } = tabs[route.name];
        const selected = state.index === index;
        const color = selected ? colors.text : colors.muted;

        const select = () => {
          const event = emitter.emit({ type: 'tabPress', target: route.key, canPreventDefault: true });
          if (!selected && !event.defaultPrevented) navigateToTab(route.key);
        };

        return (
          <Fragment key={route.key}>
            {index === 2 && <LogButton />}
            <Pressable role="tab" aria-label={label} aria-selected={selected} onPress={select} style={styles.tab}>
              <Icon name={icon} color={color} />
              <Text variant="label" color={color} style={styles.label}>
                {label}
              </Text>
            </Pressable>
          </Fragment>
        );
      })}
    </View>
  );
}

function LogButton() {
  const { colors } = useTheme();

  return (
    <Pressable
      role="button"
      aria-label="Log a swim"
      onPress={() => router.push('/log')}
      style={({ pressed }) => [
        styles.log,
        { backgroundColor: colors.accent, transform: [{ scale: pressed ? 0.94 : 1 }] },
      ]}>
      <Text variant="heading" color={colors.onAccent}>
        Log
      </Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  bar: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingTop: space.sm,
    paddingHorizontal: space.sm,
    borderTopWidth: 1,
  },
  tab: {
    flex: 1,
    minHeight: 48,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 2,
  },
  label: {
    fontSize: 12,
    lineHeight: 15,
  },
  log: {
    width: 68,
    height: 46,
    marginHorizontal: space.xs,
    borderRadius: radius.full,
    alignItems: 'center',
    justifyContent: 'center',
  },
});
