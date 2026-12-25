import { useLocalSearchParams } from "expo-router"
import { Text, View } from "react-native"

export default function Details() {
  const { id } = useLocalSearchParams<{ id: string }>()
  return (
    <View style={{ flex: 1, padding: 20 }}>
      <Text testID="id">Swim {id}</Text>
    </View>
  )
}
