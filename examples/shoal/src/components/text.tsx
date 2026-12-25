import { Text as NativeText, TextProps } from 'react-native';

import { TextVariant, type, useTheme } from '@/theme';

type Props = TextProps & { variant?: TextVariant; color?: string };

export function Text({ variant = 'body', color, style, ...props }: Props) {
  const { colors } = useTheme();
  return <NativeText style={[type[variant], { color: color ?? colors.text }, style]} {...props} />;
}
