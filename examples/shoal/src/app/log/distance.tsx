import { router } from 'expo-router';
import { useRef } from 'react';
import { StyleSheet, useWindowDimensions, View } from 'react-native';
import { GestureDetector, usePanGesture } from 'react-native-gesture-handler';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Button } from '@/components/button';
import { IconButton } from '@/components/icon-button';
import { ScreenHeader } from '@/components/screen-header';
import { Sea } from '@/components/sea';
import { Text } from '@/components/text';
import { distance, duration } from '@/data/format';
import { paceOf } from '@/data/swims';
import { useClub } from '@/state/club';
import { fonts, gutter, space, useTheme } from '@/theme';

const furthest = 5000;
const step = 50;
/** The water behind the controls stays flat, so they are easy to read. */
const controlsHeight = 216;

const clamp = (value: number, low: number, high: number) => Math.min(high, Math.max(low, value));

export default function DistanceScreen() {
  const { scenes } = useTheme();
  const { width, height } = useWindowDimensions();
  const insets = useSafeAreaInsets();
  const { you, draft, changeDraft } = useClub();
  const start = useRef(draft.metres);

  const { sky, sea, crest, onSky, onSea } = scenes.dusk;
  const lowest = height * 0.4;
  const highest = height * 0.6;
  const level = lowest + (draft.metres / furthest) * (highest - lowest);

  /** Changing how far also changes how long, at the same pace, until the time is set by hand. */
  const setMetres = (metres: number) => {
    const next = clamp(Math.round(metres / step) * step, step, furthest);
    changeDraft({ metres: next, seconds: Math.round((next / 100) * paceOf(draft)) });
  };
  const setMinutes = (minutes: number) => changeDraft({ seconds: clamp(Math.round(minutes), 1, 300) * 60 });

  const pan = usePanGesture({
    runOnJS: true,
    onActivate: () => {
      start.current = draft.metres;
    },
    onUpdate: ({ translationY }) => setMetres(start.current - (translationY / (height * 0.4)) * furthest),
  });

  const minutes = Math.round(draft.seconds / 60);

  return (
    <GestureDetector gesture={pan}>
      <View style={[styles.screen, { backgroundColor: sky }]}>
        <ScreenHeader title="2 of 3" color={onSky} />
        <View style={styles.question}>
          <Text variant="heading" color={onSky}>
            How far?
          </Text>
          <Text style={styles.metres} color={onSky} numberOfLines={1} adjustsFontSizeToFit>
            {distance(draft.metres)}
          </Text>
        </View>

        <View style={styles.sea}>
          <Sea
            width={width}
            height={level}
            bands={7}
            reach={1 - controlsHeight / level}
            sea={sea}
            crest={crest}
            swimmers={[{ look: you, x: 0.5, band: 1, size: 116 }]}
          />
        </View>

        <View style={[styles.controls, { paddingBottom: Math.max(insets.bottom, space.lg) }]}>
          <View style={styles.stepper}>
            <IconButton
              icon="minus"
              label="50 metres less"
              color={onSea}
              onPress={() => setMetres(draft.metres - step)}
            />
            <Text variant="strong" color={onSea}>
              Drag the water, or tap for 50 m
            </Text>
            <IconButton
              icon="plus"
              label="50 metres more"
              color={onSea}
              onPress={() => setMetres(draft.metres + step)}
            />
          </View>
          <View style={[styles.stepper, styles.time, { borderTopColor: crest }]}>
            <IconButton icon="minus" label="One minute less" color={onSea} onPress={() => setMinutes(minutes - 1)} />
            <View style={styles.minutes}>
              <Text variant="title" color={onSea}>
                {minutes} min
              </Text>
              <Text variant="small" color={onSea}>
                {duration(paceOf(draft))} per 100 m
              </Text>
            </View>
            <IconButton icon="plus" label="One minute more" color={onSea} onPress={() => setMinutes(minutes + 1)} />
          </View>
          <Button title="Next" variant="foam" onPress={() => router.push('/log/water')} />
        </View>
      </View>
    </GestureDetector>
  );
}

const styles = StyleSheet.create({
  screen: {
    flex: 1,
    overflow: 'hidden',
  },
  question: {
    paddingHorizontal: gutter,
  },
  metres: {
    fontFamily: fonts.display,
    fontSize: 76,
    lineHeight: 84,
    letterSpacing: -3,
  },
  sea: {
    position: 'absolute',
    bottom: 0,
  },
  controls: {
    flex: 1,
    justifyContent: 'flex-end',
    paddingHorizontal: gutter,
    gap: space.md,
  },
  stepper: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  time: {
    borderTopWidth: 1,
    paddingTop: space.md,
  },
  minutes: {
    alignItems: 'center',
  },
});
