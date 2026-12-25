import { Link, router } from 'expo-router';
import { StyleSheet, useWindowDimensions, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Button } from '@/components/button';
import { Afloat, Sea } from '@/components/sea';
import { Text } from '@/components/text';
import { findMember, you } from '@/data/members';
import { fonts, gutter, space, useTheme } from '@/theme';

const swimmers: Afloat[] = [
  { look: findMember('lena')!, x: 0.62, band: 2, size: 34 },
  { look: findMember('jun')!, x: 0.24, band: 3, size: 44 },
  { look: findMember('hamish')!, x: 0.86, band: 4, size: 58 },
  { look: findMember('priya')!, x: 0.5, band: 5, size: 76 },
  { look: findMember('marg')!, x: 0.14, band: 6, size: 98 },
  { look: you, x: 0.76, band: 7, size: 132 },
];

export default function WelcomeScreen() {
  const { scenes } = useTheme();
  const { width, height } = useWindowDimensions();
  const insets = useSafeAreaInsets();
  const { sky, sun, sea, crest, onSky } = scenes.dawn;
  const horizon = Math.round(height * 0.4);
  const sunSize = Math.round(height * 0.3);
  const nameSize = Math.min(width - gutter * 2, 460) * 0.285;

  return (
    <View style={[styles.screen, { backgroundColor: sky }]}>
      <View
        style={[styles.sun, { top: horizon - sunSize / 2, width: sunSize, height: sunSize, backgroundColor: sun }]}
      />

      <View style={[styles.heading, { top: Math.max(insets.top, space.xl) }]}>
        <Text style={[styles.name, { fontSize: nameSize, lineHeight: nameSize }]} color={onSky}>
          Shoal
        </Text>
        <Text variant="heading" color={onSky} style={styles.line}>
          The ocean is better with people in it.
        </Text>
      </View>

      <View style={[styles.sea, { top: horizon }]}>
        <Sea width={width} height={height - horizon} sea={sea} crest={crest} reach={0.7} swimmers={swimmers} />
      </View>

      <View style={[styles.actions, { paddingBottom: Math.max(insets.bottom, space.xl) }]}>
        <Button title="Choose your cap" variant="foam" onPress={() => router.push('/cap')} />
        <Link href="/" style={styles.link}>
          <Text variant="strong" color={scenes.dawn.onSea}>
            I already swim here
          </Text>
        </Link>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  screen: {
    flex: 1,
    overflow: 'hidden',
  },
  sun: {
    position: 'absolute',
    right: -40,
    borderRadius: 999,
  },
  heading: {
    position: 'absolute',
    left: gutter,
    right: gutter,
  },
  name: {
    fontFamily: fonts.display,
    letterSpacing: -4,
  },
  line: {
    maxWidth: 230,
    marginTop: space.sm,
  },
  sea: {
    position: 'absolute',
  },
  actions: {
    flex: 1,
    justifyContent: 'flex-end',
    paddingHorizontal: gutter,
  },
  link: {
    alignSelf: 'center',
    padding: space.lg,
  },
});
