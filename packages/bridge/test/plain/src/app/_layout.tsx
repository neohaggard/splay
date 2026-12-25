import { Stack } from "expo-router"

export default function Layout() {
  return (
    <Stack>
      <Stack.Screen name="index" options={{ title: "Plain" }} />
      <Stack.Screen name="details/[id]" options={{ title: "Details" }} />
      <Stack.Screen name="note" options={{ presentation: "formSheet", sheetAllowedDetents: [0.5], headerShown: false }} />
      <Stack.Screen name="quiet" options={{ headerShown: false }} />
      <Stack.Screen name="native" options={{ title: "Native parts" }} />
    </Stack>
  )
}
