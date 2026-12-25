import { StyleSheet, View } from 'react-native';
import Svg, { Path } from 'react-native-svg';

import { distance } from '@/data/format';
import { Point, smoothPath } from '@/drawing/curve';
import { space, useTheme } from '@/theme';
import { Text } from './text';

type Props = { depths: number[]; length: number; width: number; height?: number };

/** What is under you, from the first step in to the last step out. */
export function DepthProfile({ depths, length, width, height = 120 }: Props) {
  const { colors } = useTheme();
  const deepest = Math.max(...depths);

  const floor: Point[] = depths.map((depth, i) => [
    (i / (depths.length - 1)) * width,
    6 + (depth / deepest) * (height - 34),
  ]);
  const line = smoothPath(floor);
  const [deepX, deepY] = floor[depths.indexOf(deepest)];

  return (
    <View style={styles.profile}>
      <Svg width={width} height={height}>
        <Path d={`M0 0H${width}V${height}H0Z`} fill={colors.chartShallow} />
        <Path d={`${line}V${height}H0Z`} fill={colors.chartLand} />
        <Path d={line} fill="none" stroke={colors.chartShore} strokeWidth={2} />
      </Svg>
      <Text
        variant="label"
        color={colors.chartShore}
        style={[styles.deepest, { left: Math.min(Math.max(deepX - 40, 0), width - 80), top: deepY + 6 }]}>
        {deepest} m
      </Text>
      <View style={styles.ends}>
        <Text variant="small" color={colors.muted}>
          In
        </Text>
        <Text variant="small" color={colors.muted}>
          {distance(length)}
        </Text>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  profile: {
    gap: space.xs,
  },
  deepest: {
    position: 'absolute',
    width: 80,
    textAlign: 'center',
  },
  ends: {
    flexDirection: 'row',
    justifyContent: 'space-between',
  },
});
