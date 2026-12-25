import { Tabs } from 'expo-router/js-tabs';

import { TabBar } from '@/components/tab-bar';

export const unstable_settings = { anchor: '(today)' };

export default function TabsLayout() {
  return (
    <Tabs backBehavior="initialRoute" screenOptions={{ headerShown: false }} tabBar={(props) => <TabBar {...props} />}>
      <Tabs.Screen name="(today)" options={{ title: 'Today' }} />
      <Tabs.Screen name="spots" options={{ title: 'Spots' }} />
      <Tabs.Screen name="crew" options={{ title: 'Crew' }} />
      <Tabs.Screen name="seasons" options={{ title: 'Seasons' }} />
    </Tabs>
  );
}
