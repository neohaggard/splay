import { useColorScheme } from 'react-native';

import { useSettings } from '@/state/settings';
import { colors, Colors, Scene, SceneName, scenes } from './colors';

export { colors, inks, onInk, scenes } from './colors';
export type { Colors, Ink, Scene, SceneName } from './colors';
export { gutter, radius, space } from './spacing';
export { fonts, type } from './typography';
export type { TextVariant } from './typography';

type Theme = { mode: 'light' | 'dark'; colors: Colors; scenes: Record<SceneName, Scene> };

/** The colours for the current appearance: the person's choice in Settings, or whatever the phone is using. */
export function useTheme(): Theme {
  const system = useColorScheme();
  const { appearance } = useSettings();
  const mode = (appearance === 'system' ? system : appearance) === 'dark' ? 'dark' : 'light';

  return { mode, colors: colors[mode], scenes: scenes[mode] };
}
