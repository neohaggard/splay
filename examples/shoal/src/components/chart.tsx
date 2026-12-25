import Svg, { Circle, G, Path, Text as SvgText } from 'react-native-svg';

import { coast, soundings } from '@/drawing/coast';
import { Point, smoothPath } from '@/drawing/curve';
import { fonts, inks, useTheme } from '@/theme';

/** The part of the coast to show: its centre, and how many units wide it is. */
export type ChartView = { x: number; y: number; span: number };

type Props = {
  width: number;
  height: number;
  view: ChartView;
  course?: { points: Point[]; closed: boolean };
  courseColor?: string;
  /** Prints the land in one flat ink, so it runs into whatever the chart sits beside. */
  land?: string;
};

/** Turns a place on the coast into a place on the screen. */
export function project([x, y]: Point, view: ChartView, width: number, height: number): Point {
  const scale = width / view.span;
  return [(x - view.x) * scale + width / 2, (y - view.y) * scale + height / 2];
}

/**
 * The Merrin coast as a paper chart. The shallows are the shoreline drawn again as wider and wider strokes, so the
 * depth lines follow every bend of it.
 */
export function Chart({ width, height, view, course, courseColor = inks.red, land }: Props) {
  const { colors } = useTheme();
  const landInk = land ?? colors.chartLand;
  const shoreInk = land ? inks.night : colors.chartShore;
  const tall = view.span * (height / width);
  /** One point on the screen, in map units, so lines stay the same weight at any zoom. */
  const point = view.span / width;

  return (
    <Svg width={width} height={height} viewBox={`${view.x - view.span / 2} ${view.y - tall / 2} ${view.span} ${tall}`}>
      <Path d="M-900 -500H4000V1900H-900Z" fill={colors.chartDeep} />

      <G fill="none" strokeLinejoin="round">
        <Path d={coast.shoreline} stroke={colors.chartInk} strokeWidth={300 + point * 1.5} opacity={0.35} />
        <Path d={coast.shoreline} stroke={colors.chartDeep} strokeWidth={300} />
        <Path d={coast.shoreline} stroke={colors.chartInk} strokeWidth={170 + point * 1.5} opacity={0.5} />
        <Path d={coast.reef} stroke={colors.chartInk} strokeWidth={90 + point * 1.5} opacity={0.5} />
        <Path d={coast.shoreline} stroke={colors.chartMiddle} strokeWidth={170} />
        <Path d={coast.reef} stroke={colors.chartMiddle} strokeWidth={90} />
        <Path d={coast.shoreline} stroke={colors.chartShallow} strokeWidth={64} />
        <Path d={coast.reef} stroke={colors.chartShallow} strokeWidth={34} />
      </G>

      <Path
        d={coast.reef}
        fill={landInk}
        stroke={shoreInk}
        strokeWidth={point * 1.5}
        strokeDasharray={[point * 4, point * 3]}
      />

      <G fill={colors.chartInk}>
        {soundings.map(([x, y, metres]) => (
          <SvgText key={`${x}-${y}`} x={x} y={y} fontFamily={fonts.medium} fontSize={point * 11} textAnchor="middle">
            {metres}
          </SvgText>
        ))}
      </G>

      <Path d={coast.land} fill={landInk} stroke={shoreInk} strokeWidth={point * 1.75} />
      {!land && (
        <G stroke={shoreInk} strokeWidth={point * 1.25}>
          <Path d={coast.roads} fill="none" opacity={0.35} />
          <Path d={coast.lagoon} fill={colors.chartShallow} />
        </G>
      )}
      <Path d={coast.pool} fill={colors.chartInk} stroke={shoreInk} strokeWidth={point * 1.5} />
      {coast.rocks.map(([x, y, size]) => (
        <Circle key={x} cx={x} cy={y} r={size} fill={landInk} stroke={shoreInk} strokeWidth={point * 1.25} />
      ))}

      {course && (
        <G>
          <Path
            d={smoothPath(course.points, { closed: course.closed })}
            fill="none"
            stroke={courseColor}
            strokeWidth={point * 5}
            strokeLinecap="round"
            strokeDasharray={[point * 0.1, point * 10]}
          />
          {course.points.slice(1, -1).map(([x, y]) => (
            <Circle
              key={`${x}-${y}`}
              cx={x}
              cy={y}
              r={point * 5}
              fill={colors.chartDeep}
              stroke={courseColor}
              strokeWidth={point * 3}
            />
          ))}
          <Circle
            cx={course.points[0][0]}
            cy={course.points[0][1]}
            r={point * 9}
            fill={courseColor}
            stroke={colors.chartDeep}
            strokeWidth={point * 3}
          />
        </G>
      )}
    </Svg>
  );
}
