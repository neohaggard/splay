import { Text, View } from "react-native"

export default function Note() {
  return (
    <View style={{ padding: 24 }}>
      <Text testID="note">A note about the water</Text>
    </View>
  )
}
