import Svg, { Path } from 'react-native-svg';

type Props = { color: string; size?: number; opacity?: number };

/** One swim, as a cap. The app counts in these. */
export function CapShape({ color, size = 36, opacity = 1 }: Props) {
  return (
    <Svg width={size} height={size * 0.62} viewBox="0 0 36 22.4" opacity={opacity}>
      <Path d="M1 21C-0.500 8 7 1 18 1S36.500 8 35 21C30 17.500 24 16 18 16S6 17.500 1 21Z" fill={color} />
    </Svg>
  );
}
