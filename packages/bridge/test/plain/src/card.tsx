import { StyleSheet, Text, View } from "react-native"

/** Used three times, so one element in the source is three on screen. */
export function Card({ title, count }: { title: string; count: number }) {
  return (
    <View style={styles.card} testID="card">
      <Text style={styles.title}>{title}</Text>
      <Text>{count} swims</Text>
    </View>
  )
}

const styles = StyleSheet.create({
  card: { padding: 16, borderRadius: 12, backgroundColor: "#eef2ff", gap: 4 },
  title: { fontSize: 17, fontWeight: "600", color: "#111827" },
})
