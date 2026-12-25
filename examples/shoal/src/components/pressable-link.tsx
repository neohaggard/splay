import { Link, LinkProps } from 'expo-router';
import { ReactNode, useState } from 'react';
import { Pressable, StyleProp, StyleSheet, ViewStyle } from 'react-native';

type Props = {
  href: LinkProps['href'];
  children: ReactNode;
  /** Read out instead of the words inside. */
  label?: string;
  style?: StyleProp<ViewStyle>;
};

/** Anything tappable that goes somewhere. It dims while held, and is a real link in a browser. */
export function PressableLink({ href, children, label, style }: Props) {
  const [pressed, setPressed] = useState(false);

  return (
    <Link href={href} asChild>
      <Pressable
        aria-label={label}
        onPressIn={() => setPressed(true)}
        onPressOut={() => setPressed(false)}
        style={StyleSheet.flatten([style, pressed && styles.pressed])}>
        {children}
      </Pressable>
    </Link>
  );
}

const styles = StyleSheet.create({
  pressed: {
    opacity: 0.6,
  },
});
