import { StyleSheet, View } from 'react-native';
import { GestureDetector, usePanGesture } from 'react-native-gesture-handler';
import Svg, { Path, Rect } from 'react-native-svg';

import type { Look } from '@/data/members';
import { clock } from '@/data/format';
import { swimWindow, tideAt } from '@/data/tides';
import { Point, smoothPath } from '@/drawing/curve';
import { fonts } from '@/theme';
import { SwimmerArt } from './swimmer-art';
import { Text } from './text';

type Props = {
  width: number;
  height: number;
  /** The hour the swimmer is floating at. */
  hour: number;
  onChangeHour: (hour: number) => void;
  look: Look;
  water: string;
  crest: string;
  /** Marks the best hours to swim. */
  highlight: string;
  ink: string;
};

const highest = 1.7;
const float = 84;
const layers = 6;

/** Today’s tide as the surface of the water. Drag along it and the swimmer rides up and down. */
export function TideCurve({ width, height, hour, onChangeHour, look, water, crest, highlight, ink }: Props) {
  const xAt = (at: number) => (at / 24) * width;
  const yAt = (at: number) => height - (tideAt(at).metres / highest) * (height - 84);

  /** The surface, or a band of water under it. Each band is flatter than the one above, until the bottom is still. */
  const layer = (depth: number) => {
    const calm = 1 - depth / layers;
    const points = Array.from({ length: 49 }, (_, i): Point => {
      const y = yAt(i / 2) * calm + height * (1 - calm);
      return [xAt(i / 2), Math.round(y * 10) / 10];
    });
    return `${smoothPath(points)}V${height}H0Z`;
  };

  const pan = usePanGesture({
    runOnJS: true,
    activeOffsetX: [-6, 6],
    failOffsetY: [-12, 12],
    onUpdate: ({ x }) => onChangeHour(Math.min(23.75, Math.max(0.25, (x / width) * 24))),
  });

  return (
    <GestureDetector gesture={pan}>
      <View
        role="slider"
        aria-label="Time of day"
        aria-valuetext={`${clock(hour)}, ${tideAt(hour).metres.toFixed(1)} metres`}
        accessibilityActions={[{ name: 'increment' }, { name: 'decrement' }]}
        onAccessibilityAction={({ nativeEvent }) =>
          onChangeHour(nativeEvent.actionName === 'increment' ? Math.min(23.5, hour + 0.5) : Math.max(0.5, hour - 0.5))
        }
        style={{ width, height }}>
        <Svg width={width} height={height}>
          <Rect
            x={xAt(swimWindow.from)}
            width={xAt(swimWindow.to) - xAt(swimWindow.from)}
            height={height}
            fill={highlight}
          />
        </Svg>
        <Text style={[styles.best, { left: xAt(swimWindow.from) + 8 }]} color={ink}>
          Best
        </Text>

        <View style={[styles.swimmer, { left: xAt(hour) - float / 2, top: yAt(hour) - float * 0.78 }]}>
          <Svg width={float} height={float} viewBox="0 0 100 100">
            <SwimmerArt look={look} />
          </Svg>
        </View>

        <Svg width={width} height={height} style={StyleSheet.absoluteFill}>
          {Array.from({ length: layers }, (_, depth) => (
            <Path key={depth} d={layer(depth)} fill={depth % 2 ? crest : water} />
          ))}
        </Svg>
      </View>
    </GestureDetector>
  );
}

const styles = StyleSheet.create({
  best: {
    position: 'absolute',
    top: 8,
    fontFamily: fonts.bold,
    fontSize: 13,
    lineHeight: 17,
  },
  swimmer: {
    position: 'absolute',
  },
});
