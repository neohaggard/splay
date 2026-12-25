import { StyleSheet, View } from 'react-native';

import { gutter, space } from '@/theme';
import { Button } from './button';
import { leave, ScreenHeader } from './screen-header';
import { Screen } from './screen';
import { Text } from './text';

/** For links to something that isn’t there any more. */
export function NotFound({ what }: { what: string }) {
  return (
    <Screen footer={<Button title="Go back" onPress={leave} />}>
      <ScreenHeader />
      <View style={styles.words}>
        <Text variant="display">Drifted off</Text>
        <Text>We can’t find that {what}. It may have been removed.</Text>
      </View>
    </Screen>
  );
}

const styles = StyleSheet.create({
  words: {
    padding: gutter,
    gap: space.md,
  },
});
