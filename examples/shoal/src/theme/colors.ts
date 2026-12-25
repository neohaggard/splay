/** The inks every poster, cap and map is printed with. They are the same in light and dark. */
export const inks = {
  red: '#F4401F',
  yellow: '#FFC81F',
  pink: '#FFA9C6',
  cobalt: '#2743DB',
  green: '#00745A',
  mint: '#B9E6CB',
  night: '#0C1D22',
  foam: '#FFFFFF',
} as const;

export type Ink = keyof typeof inks;

/** The colour for words printed on each ink. */
export const onInk = {
  red: inks.night,
  yellow: inks.night,
  pink: inks.night,
  cobalt: inks.foam,
  green: inks.foam,
  mint: inks.night,
  night: inks.foam,
  foam: inks.night,
} as const satisfies Record<Ink, string>;

export const colors = {
  light: {
    background: '#FFFFFF',
    surface: '#F0F3F1',
    line: '#DCE3DF',
    text: '#0C1D22',
    muted: '#56686A',
    primary: '#0C1D22',
    onPrimary: '#FFFFFF',
    accent: '#D9300F',
    onAccent: '#FFFFFF',
    good: '#00745A',
    caution: '#94600A',
    poor: '#C42A0C',
    scrim: 'rgba(12, 29, 34, 0.45)',

    // The chart is printed like a paper one: buff land, tinted shallows, white deep water.
    chartLand: '#FFDB70',
    chartShore: '#0C1D22',
    chartShallow: '#8FB4F5',
    chartMiddle: '#C3D7FA',
    chartDeep: '#EEF3FC',
    chartInk: '#2743DB',
  },
  dark: {
    background: '#0A1518',
    surface: '#14242A',
    line: '#263A40',
    text: '#F1F6F3',
    muted: '#9DB0B0',
    primary: '#F1F6F3',
    onPrimary: '#0C1D22',
    accent: '#F4532F',
    onAccent: '#0C1D22',
    good: '#58CFA4',
    caution: '#FFC81F',
    poor: '#FF7F61',
    scrim: 'rgba(0, 0, 0, 0.6)',

    chartLand: '#4A4322',
    chartShore: '#FFDB70',
    chartShallow: '#2C4AA8',
    chartMiddle: '#1B3177',
    chartDeep: '#101F47',
    chartInk: '#A9BFFF',
  },
} as const;

export type Colors = { [name in keyof (typeof colors)['light']]: string };

/** A painted sea: flat sky, a sun or moon, and two inks of swell. */
export type Scene = { sky: string; sun: string; sea: string; crest: string; onSky: string; onSea: string };

export const scenes = {
  light: {
    dawn: { sky: inks.red, sun: inks.pink, sea: inks.cobalt, crest: inks.pink, onSky: inks.night, onSea: inks.foam },
    morning: {
      sky: inks.yellow,
      sun: inks.red,
      sea: inks.cobalt,
      crest: '#5E7BFF',
      onSky: inks.night,
      onSea: inks.foam,
    },
    tide: { sky: inks.mint, sun: inks.yellow, sea: inks.green, crest: '#2FA584', onSky: inks.night, onSea: inks.foam },
    dusk: { sky: inks.pink, sun: inks.red, sea: inks.night, crest: '#2C4C57', onSky: inks.night, onSea: inks.foam },
  },
  dark: {
    dawn: { sky: '#8E1D0B', sun: inks.pink, sea: '#111F7A', crest: '#D9799B', onSky: inks.foam, onSea: inks.foam },
    morning: { sky: '#0E1C5E', sun: inks.yellow, sea: '#1B31B5', crest: '#3F5CEB', onSky: inks.foam, onSea: inks.foam },
    tide: { sky: '#06352B', sun: inks.yellow, sea: '#005C48', crest: '#0B7F65', onSky: inks.foam, onSea: inks.foam },
    dusk: { sky: '#5B1F3A', sun: inks.pink, sea: '#0C1D22', crest: '#25434D', onSky: inks.foam, onSea: inks.foam },
  },
} as const;

export type SceneName = keyof (typeof scenes)['light'];
