import Svg, { Circle, ClipPath, Defs, G, Path } from 'react-native-svg';
import { useId } from 'react';

import type { Look } from '@/data/members';
import { useTheme } from '@/theme';
import { swellPath } from '@/drawing/swell';
import { SwimmerArt } from './swimmer-art';

type Props = { look: Look; size?: number; /** The colour behind them. */ ground?: string };

const water = swellPath({ width: 100, amplitude: 3, wavelength: 38, phase: 0.2, depth: 30 });

/** A person's picture: their own cap, bobbing in a round window. */
export function Swimmer({ look, size = 44, ground }: Props) {
  const { colors } = useTheme();
  const clip = useId();

  return (
    <Svg width={size} height={size} viewBox="0 0 100 100">
      <Defs>
        <ClipPath id={clip}>
          <Circle cx={50} cy={50} r={50} />
        </ClipPath>
      </Defs>
      <G clipPath={`url(#${clip})`}>
        <Circle cx={50} cy={50} r={50} fill={ground ?? colors.chartMiddle} />
        <G transform="translate(8 10) scale(0.84)">
          <SwimmerArt look={look} />
        </G>
        <G transform="translate(0 76)">
          <Path d={water} fill={colors.chartInk} />
        </G>
      </G>
    </Svg>
  );
}
