import { Fragment } from 'react';
import { StyleSheet, View } from 'react-native';
import Animated, { useReducedMotion } from 'react-native-reanimated';
import Svg, { Path } from 'react-native-svg';

import type { Look } from '@/data/members';
import { swellPath } from '@/drawing/swell';
import { SwimmerArt } from './swimmer-art';

/** Someone in the water: how far across from 0 to 1, how big, and which band of swell hides their shoulders. */
export type Afloat = { look: Look; x: number; band: number; size: number };

type Props = {
  width: number;
  height: number;
  sea: string;
  crest: string;
  /** How many bands of swell sit between the horizon and the open water in front. */
  bands?: number;
  /** The fraction of the height the swell takes up. Below it the water is one flat colour. */
  reach?: number;
  swimmers?: Afloat[];
};

const overhang = 16;

/**
 * Bands of swell that get taller, longer and further apart as they come towards you, with swimmers between them. Heads
 * can rise above the horizon, so whatever holds the sea should clip its sides.
 */
export function Sea({ width, height, sea, crest, bands = 9, reach = 1, swimmers = [] }: Props) {
  const still = useReducedMotion();

  return (
    <View style={{ width, height }} pointerEvents="none">
      {Array.from({ length: bands }, (_, band) => {
        const { top, amplitude, wavelength } = measure(band, bands, height * reach);
        const depth = height - top;

        return (
          <Fragment key={band}>
            {swimmers
              .filter((swimmer) => swimmer.band === band)
              .map((swimmer, index) => (
                <Animated.View
                  key={index}
                  style={[
                    styles.layer,
                    { left: swimmer.x * width - swimmer.size / 2, top: top + amplitude - swimmer.size * 0.74 },
                    !still && bob,
                    { animationDelay: `${-1.7 * (index + band)}s` },
                  ]}>
                  <Svg width={swimmer.size} height={swimmer.size} viewBox="0 0 100 100">
                    <SwimmerArt look={swimmer.look} />
                  </Svg>
                </Animated.View>
              ))}

            <Animated.View
              style={[
                styles.layer,
                { left: -overhang, top },
                !still && (band % 2 ? driftLeft : driftRight),
                { animationDuration: `${6 + band * 0.7}s` },
              ]}>
              <Svg width={width + overhang * 2} height={depth + amplitude}>
                <Path
                  d={swellPath({ width: width + overhang * 2, amplitude, wavelength, phase: (band * 0.37) % 1, depth })}
                  fill={(bands - band) % 2 ? sea : crest}
                />
              </Svg>
            </Animated.View>
          </Fragment>
        );
      })}
    </View>
  );
}

/** The nearer the band, the bigger everything about it. */
function measure(band: number, bands: number, reach: number) {
  const near = band / bands;
  return {
    top: reach * Math.pow(near, 1.55),
    amplitude: 2.5 + 11 * near,
    wavelength: 44 + 150 * near,
  };
}

const drift = {
  animationDirection: 'alternate',
  animationIterationCount: 'infinite',
  animationTimingFunction: 'ease-in-out',
} as const;

const driftLeft = {
  ...drift,
  animationName: { from: { transform: [{ translateX: -10 }] }, to: { transform: [{ translateX: 10 }] } },
} as const;

const driftRight = {
  ...drift,
  animationName: { from: { transform: [{ translateX: 10 }] }, to: { transform: [{ translateX: -10 }] } },
} as const;

const bob = {
  ...drift,
  animationDuration: '2.6s',
  animationName: {
    from: { transform: [{ translateY: -2 }, { rotate: '-3deg' }] },
    to: { transform: [{ translateY: 3 }, { rotate: '3deg' }] },
  },
} as const;

const styles = StyleSheet.create({
  layer: {
    position: 'absolute',
  },
});
