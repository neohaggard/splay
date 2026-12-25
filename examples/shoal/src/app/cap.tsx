import { router } from 'expo-router';
import { Pressable, StyleSheet, useWindowDimensions, View } from 'react-native';
import Svg from 'react-native-svg';

import { Button } from '@/components/button';
import { Screen } from '@/components/screen';
import { ScreenHeader } from '@/components/screen-header';
import { Sea } from '@/components/sea';
import { SwimmerArt } from '@/components/swimmer-art';
import { Text } from '@/components/text';
import { capInks, capPatterns, goggleInks, groundFor } from '@/data/caps';
import { useClub } from '@/state/club';
import { gutter, Ink, inks, onInk, radius, space, useTheme } from '@/theme';

export default function CapScreen() {
  const { colors, scenes } = useTheme();
  const { width, height } = useWindowDimensions();
  const { you, changeLook } = useClub();

  const ground = groundFor(you);
  const stage = Math.round(Math.max(380, height * 0.5));

  return (
    <Screen
      above={inks[ground]}
      lightStatusBar={onInk[ground] === inks.foam}
      footer={<Button title="Pull it on" onPress={() => router.dismissTo('/')} />}>
      <View style={[styles.stage, { height: stage, backgroundColor: inks[ground] }]}>
        <ScreenHeader color={onInk[ground]} />
        <Text variant="display" color={onInk[ground]} style={styles.title}>
          Pick a cap we can spot
        </Text>
        <View style={styles.water}>
          <Sea
            width={width}
            height={stage * 0.36}
            bands={3}
            reach={1.1}
            sea={scenes.morning.sea}
            crest={scenes.morning.crest}
            swimmers={[{ look: you, x: 0.5, band: 1, size: stage * 0.4 }]}
          />
        </View>
      </View>

      <View style={styles.choices}>
        <Text variant="heading">Cap</Text>
        <Swatches
          inks={capInks}
          value={you.cap}
          onChange={(cap) => changeLook({ cap, trim: you.trim === cap ? you.cap : you.trim })}
        />

        <Text variant="heading">Pattern</Text>
        <View style={styles.row}>
          {capPatterns.map((pattern) => (
            <Pressable
              key={pattern}
              role="radio"
              aria-label={pattern}
              aria-checked={you.pattern === pattern}
              onPress={() => changeLook({ pattern })}
              style={[
                styles.pattern,
                { backgroundColor: colors.surface, borderColor: you.pattern === pattern ? colors.text : 'transparent' },
              ]}>
              <Svg width="100%" height={36} viewBox="16 4 68 52">
                <SwimmerArt look={{ ...you, pattern, skin: colors.surface, goggles: colors.surface }} />
              </Svg>
            </Pressable>
          ))}
        </View>

        <Text variant="heading">Goggles</Text>
        <Swatches inks={goggleInks} value={you.goggles} onChange={(goggles) => changeLook({ goggles })} />
      </View>
    </Screen>
  );
}

type SwatchesProps = { inks: Ink[]; value: string; onChange: (color: string) => void };

function Swatches({ inks: choices, value, onChange }: SwatchesProps) {
  const { colors } = useTheme();

  return (
    <View style={styles.row} role="radiogroup">
      {choices.map((ink) => (
        <Pressable
          key={ink}
          role="radio"
          aria-label={ink}
          aria-checked={value === inks[ink]}
          onPress={() => onChange(inks[ink])}
          style={[styles.swatch, { borderColor: value === inks[ink] ? colors.text : 'transparent' }]}>
          <View style={[styles.ink, { backgroundColor: inks[ink], borderColor: colors.line }]} />
        </Pressable>
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  stage: {
    overflow: 'hidden',
  },
  title: {
    maxWidth: 300,
    paddingHorizontal: gutter,
  },
  water: {
    position: 'absolute',
    bottom: 0,
  },
  choices: {
    padding: gutter,
    gap: space.md,
  },
  row: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    marginBottom: space.sm,
  },
  swatch: {
    padding: 3,
    borderWidth: 2,
    borderRadius: radius.full,
  },
  ink: {
    width: 32,
    height: 32,
    borderWidth: 1,
    borderRadius: radius.full,
  },
  pattern: {
    width: 54,
    height: 54,
    justifyContent: 'center',
    borderWidth: 2,
    borderRadius: radius.md,
    overflow: 'hidden',
  },
});
