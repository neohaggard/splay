import { TextStyle } from 'react-native';

export const fonts = {
  display: 'DelaGothicOne-Regular',
  medium: 'HankenGrotesk-Medium',
  bold: 'HankenGrotesk-Bold',
} as const;

export const type = {
  hero: { fontFamily: fonts.display, fontSize: 52, lineHeight: 52, letterSpacing: -1.5 },
  display: { fontFamily: fonts.display, fontSize: 38, lineHeight: 40, letterSpacing: -1 },
  title: { fontFamily: fonts.display, fontSize: 28, lineHeight: 32, letterSpacing: -0.6 },
  heading: { fontFamily: fonts.display, fontSize: 19, lineHeight: 24, letterSpacing: -0.2 },
  body: { fontFamily: fonts.medium, fontSize: 16, lineHeight: 23 },
  strong: { fontFamily: fonts.bold, fontSize: 16, lineHeight: 22 },
  small: { fontFamily: fonts.medium, fontSize: 14, lineHeight: 19 },
  label: { fontFamily: fonts.bold, fontSize: 13, lineHeight: 17 },
} as const satisfies Record<string, TextStyle>;

export type TextVariant = keyof typeof type;
