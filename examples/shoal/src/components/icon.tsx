import Svg, { Path } from 'react-native-svg';

import { useTheme } from '@/theme';

/** Line icons on a 24 point grid. */
const paths = {
  today:
    'M12 3V5M5 7L6.4 8.4M19 7L17.6 8.4M2.5 14H4.5M19.5 14H21.5M7.5 14A4.5 4.5 0 0 1 16.5 14M2.5 18.5C4.5 18.5 4.5 17.5 6.5 17.5S8.5 19 12 19S15.5 17.5 17.5 17.5S19.5 18.5 21.5 18.5',
  spots:
    'M12 21.5C12 21.5 19 15.3 19 10A7 7 0 0 0 5 10C5 15.3 12 21.5 12 21.5ZM12 12.5A2.5 2.5 0 1 0 12 7.5A2.5 2.5 0 0 0 12 12.5Z',
  crew: 'M4.5 14C4 8.5 7 4.5 12 4.5S20 8.5 19.5 14C17.5 12 14.8 11.2 12 11.2S6.5 12 4.5 14ZM2.5 19C4.5 19 4.5 17.8 6.5 17.8S8.5 19.4 12 19.4S15.5 17.8 17.5 17.8S19.5 19 21.5 19',
  seasons: 'M4 20V13M9.3 20V8M14.7 20V11M20 20V4',
  back: 'M15 5L8 12L15 19',
  forward: 'M9 5L16 12L9 19',
  close: 'M6 6L18 18M18 6L6 18',
  check: 'M5 12.5L10 17.5L19.5 7',
  settings: 'M4 8H13M19 8H20M4 16H5M11 16H20M16 11A3 3 0 1 0 16 5A3 3 0 0 0 16 11ZM8 19A3 3 0 1 0 8 13A3 3 0 0 0 8 19Z',
  water: 'M14 14.5V5A2 2 0 0 0 10 5V14.5A4 4 0 1 0 14 14.5ZM12 10V17',
  swell:
    'M2.5 9C5.5 9 5.5 5.5 9 5.5C13 5.5 13.5 9 16.5 9C18.8 9 19.5 7.5 21.5 7.5M2.5 17C5.5 17 5.5 13.5 9 13.5C13 13.5 13.5 17 16.5 17C18.8 17 19.5 15.5 21.5 15.5',
  wind: 'M3 9H14.5A3 3 0 1 0 11.5 6M3 13.5H18.5A3 3 0 1 1 15.5 16.5M3 18H10',
  up: 'M12 19V5M6 11L12 5L18 11',
  down: 'M12 5V19M6 13L12 19L18 13',
  minus: 'M5 12H19',
  plus: 'M5 12H19M12 5V19',
  clock: 'M12 21A9 9 0 1 0 12 3A9 9 0 0 0 12 21ZM12 7.5V12L15 14',
  warning: 'M12 4L21 19.5H3ZM12 10V14M12 16.7V17',
  sun: 'M12 16A4 4 0 1 0 12 8A4 4 0 0 0 12 16ZM12 2.5V4.5M12 19.5V21.5M2.5 12H4.5M19.5 12H21.5M5.3 5.3L6.7 6.7M17.3 17.3L18.7 18.7M5.3 18.7L6.7 17.3M17.3 6.7L18.7 5.3',
  moon: 'M20 14.5A8.5 8.5 0 1 1 9.5 4A7 7 0 0 0 20 14.5Z',
  phone:
    'M7.5 2.5H16.5A1.5 1.5 0 0 1 18 4V20A1.5 1.5 0 0 1 16.5 21.5H7.5A1.5 1.5 0 0 1 6 20V4A1.5 1.5 0 0 1 7.5 2.5ZM11 18.5H13',
  bell: 'M6 16.5V10.5A6 6 0 0 1 18 10.5V16.5L19.5 18H4.5ZM10 21H14',
} as const;

export type IconName = keyof typeof paths;

type Props = { name: IconName; size?: number; color?: string };

export function Icon({ name, size = 24, color }: Props) {
  const { colors } = useTheme();

  return (
    <Svg width={size} height={size} viewBox="0 0 24 24">
      <Path
        d={paths[name]}
        fill="none"
        stroke={color ?? colors.text}
        strokeWidth={1.9}
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </Svg>
  );
}
