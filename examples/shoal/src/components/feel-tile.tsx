import { Pressable, StyleSheet, View } from 'react-native';
import Svg, { Path } from 'react-native-svg';

import { Feel, feels } from '@/data/swims';
import { swellPath } from '@/drawing/swell';
import { inks, radius, space, useTheme } from '@/theme';
import { Text } from './text';

/** How rough each one looks from the water: wave height, wave length, and how far each band is shifted. */
const water: Record<Feel, { amplitude: number; wavelength: number; shift: number }> = {
  glassy: { amplitude: 0.6, wavelength: 90, shift: 0.1 },
  bumpy: { amplitude: 3, wavelength: 34, shift: 0.5 },
  choppy: { amplitude: 6, wavelength: 30, shift: 0.35 },
  wild: { amplitude: 12, wavelength: 52, shift: 0.62 },
};

type Props = { feel: Feel; selected: boolean; onPress: () => void };

export function FeelTile({ feel, selected, onPress }: Props) {
  const { colors } = useTheme();
  const { amplitude, wavelength, shift } = water[feel];

  return (
    <Pressable
      role="radio"
      aria-checked={selected}
      onPress={onPress}
      style={[styles.tile, { backgroundColor: colors.surface, borderColor: selected ? colors.text : 'transparent' }]}>
      <View style={styles.sea}>
        <Svg width="100%" height={72} viewBox="0 0 170 72" preserveAspectRatio="xMidYMax slice">
          {[0, 1, 2, 3].map((band) => (
            <Path
              key={band}
              transform={`translate(0 ${26 - amplitude + band * 13})`}
              d={swellPath({ width: 170, amplitude, wavelength, phase: (band * shift) % 1, depth: 60 })}
              fill={band % 2 ? inks.pink : inks.cobalt}
            />
          ))}
        </Svg>
      </View>
      <View style={styles.words}>
        <Text variant="strong">{feels[feel].name}</Text>
        <Text variant="small" color={colors.muted}>
          {feels[feel].about}
        </Text>
      </View>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  tile: {
    flexBasis: '47%',
    flexGrow: 1,
    borderWidth: 2.5,
    borderRadius: radius.md,
    overflow: 'hidden',
  },
  sea: {
    height: 72,
  },
  words: {
    padding: space.md,
  },
});
