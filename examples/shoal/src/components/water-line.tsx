import { StyleSheet, View } from 'react-native';
import Svg, { Circle, Path } from 'react-native-svg';

import { monthIndex, seasonMonths, Swim } from '@/data/swims';
import { Point, smoothPath } from '@/drawing/curve';
import { inks, space, useTheme } from '@/theme';
import { Text } from './text';

type Props = { swims: Swim[]; width: number; height?: number };

const coldest = 14;
const warmest = 25;
const scale = 34;

/** How the water warmed up over a season, with the coldest swim marked. */
export function WaterLine({ swims, width, height = 150 }: Props) {
  const { colors } = useTheme();
  const plot = width - scale;

  const xAt = (date: string) => ((monthIndex(date) + Number(date.slice(8)) / 31) / seasonMonths.length) * plot;
  const yAt = (degrees: number) => height - ((degrees - coldest) / (warmest - coldest)) * height;

  const months = seasonMonths
    .map((_, index) => swims.filter((swim) => monthIndex(swim.date) === index))
    .map((month, index): Point | null =>
      month.length
        ? [
            ((index + 0.5) / seasonMonths.length) * plot,
            yAt(month.reduce((sum, swim) => sum + swim.water, 0) / month.length),
          ]
        : null,
    )
    .filter((point) => point !== null);
  const lowest = swims.reduce((best, swim) => (swim.water < best.water ? swim : best));

  return (
    <View>
      <Svg width={width} height={height}>
        {[16, 20, 24].map((degrees) => (
          <Path key={degrees} d={`M0 ${yAt(degrees)}H${plot}`} stroke={colors.line} strokeWidth={1} />
        ))}
        {swims.map((swim) => (
          <Circle key={swim.id} cx={xAt(swim.date)} cy={yAt(swim.water)} r={3} fill={colors.muted} opacity={0.45} />
        ))}
        <Path d={smoothPath(months)} fill="none" stroke={colors.chartInk} strokeWidth={5} strokeLinecap="round" />
        <Circle
          cx={xAt(lowest.date)}
          cy={yAt(lowest.water)}
          r={7}
          fill={inks.red}
          stroke={colors.background}
          strokeWidth={3}
        />
      </Svg>
      {[16, 20, 24].map((degrees) => (
        <Text key={degrees} variant="small" color={colors.muted} style={[styles.degrees, { top: yAt(degrees) - 10 }]}>
          {degrees}°
        </Text>
      ))}
      <View style={[styles.months, { width: plot }]}>
        {seasonMonths.map((month) => (
          <Text key={month} variant="small" color={colors.muted}>
            {month}
          </Text>
        ))}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  degrees: {
    position: 'absolute',
    right: 0,
  },
  months: {
    flexDirection: 'row',
    justifyContent: 'space-around',
    marginTop: space.xs,
  },
});
