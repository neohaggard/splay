import { Stack } from 'expo-router';

export const unstable_settings = { anchor: 'index' };

/** Logging a swim is three short steps, each with one question. */
export default function LogLayout() {
  return <Stack screenOptions={{ headerShown: false }} />;
}
