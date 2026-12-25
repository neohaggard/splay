import { useId } from 'react';
import { Circle, ClipPath, Defs, Ellipse, G, Path, Rect } from 'react-native-svg';

import type { Look } from '@/data/members';
import { inks } from '@/theme';

const cap = 'M22 53C20 24 34 9 50 9C66 9 80 24 78 53C70 46 60 43 50 43C40 43 30 46 22 53Z';

function CapPattern({ pattern, trim }: Pick<Look, 'pattern' | 'trim'>) {
  switch (pattern) {
    case 'stripe':
      return <Path d="M42 0H58V60H42Z" fill={trim} />;
    case 'halves':
      return <Path d="M50 0H90V60H50Z" fill={trim} />;
    case 'hoops':
      return <Path d="M10 17H90V25H10ZM10 33H90V41H10Z" fill={trim} />;
    case 'chevron':
      return <Path d="M50 14L84 40V54L50 28L16 54V40Z" fill={trim} />;
    case 'spots':
      return (
        <G fill={trim}>
          {[
            [50, 17],
            [36, 25],
            [64, 25],
            [50, 33],
            [28, 39],
            [72, 39],
          ].map(([x, y]) => (
            <Circle key={`${x}-${y}`} cx={x} cy={y} r={4.5} />
          ))}
        </G>
      );
    default:
      return null;
  }
}

/** A swimmer from the shoulders up, drawn in a 100 × 100 box. The water should cover everything below 80. */
export function SwimmerArt({ look }: { look: Look }) {
  const capClip = useId();

  return (
    <G>
      <Path d="M36 78H64V104H36Z" fill={look.skin} />
      <Path d="M24 48C24 72 34 88 50 88C66 88 76 72 76 48C76 34 24 34 24 48Z" fill={look.skin} />
      <Path d="M36 82C40 86 45 88 50 88C55 88 60 86 64 82V88C60 92 40 92 36 88Z" fill={inks.night} opacity={0.18} />

      <Defs>
        <ClipPath id={capClip}>
          <Path d={cap} />
        </ClipPath>
      </Defs>
      <Path d={cap} fill={look.cap} />
      <G clipPath={`url(#${capClip})`}>
        <CapPattern pattern={look.pattern} trim={look.trim} />
      </G>

      <Rect x={23} y={53} width={54} height={5} fill={look.goggles} />
      <Ellipse cx={38} cy={56} rx={10.5} ry={8} fill={look.goggles} />
      <Ellipse cx={62} cy={56} rx={10.5} ry={8} fill={look.goggles} />
      <Path d="M32 55A6.5 5 0 0 1 40 51.5" stroke={inks.foam} strokeWidth={2.2} strokeLinecap="round" fill="none" />
      <Path d="M56 55A6.5 5 0 0 1 64 51.5" stroke={inks.foam} strokeWidth={2.2} strokeLinecap="round" fill="none" />

      <Path d="M43 72C46 76 54 76 57 72" stroke={inks.night} strokeWidth={2.4} strokeLinecap="round" fill="none" />
    </G>
  );
}
