import { PretendMap } from "pretend-native"
import { Text, View } from "react-native"

export default function Native() {
  return (
    <View style={{ flex: 1, padding: 20, gap: 12 }}>
      <Text testID="caption">Above the map</Text>
      <PretendMap style={{ height: 200 }} />
    </View>
  )
}
