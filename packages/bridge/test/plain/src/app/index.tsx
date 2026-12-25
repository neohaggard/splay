import { useRouter } from "expo-router"
import { useState } from "react"
import { Pressable, ScrollView, StyleSheet, Text, TextInput, useColorScheme, View } from "react-native"
import { Card } from "@/card"

export default function Home() {
  const router = useRouter()
  const isDark = useColorScheme() === "dark"
  const [count, setCount] = useState(0)
  const [name, setName] = useState("")

  return (
    <ScrollView testID="page" style={{ backgroundColor: isDark ? "#0b1020" : "#ffffff" }} contentContainerStyle={styles.page}>
      <Text testID="heading" style={[styles.heading, { color: isDark ? "#ffffff" : "#111827" }]}>Morning swims</Text>
      <Pressable testID="counter" style={styles.button} onPress={() => setCount(count + 1)}>
        <Text style={styles.label}>Pressed {count}</Text>
      </Pressable>
      <TextInput testID="name" placeholder="Your name" value={name} onChangeText={setName} style={styles.input} />
      {["Monday", "Tuesday", "Wednesday"].map((day, index) => (
        <Card key={day} title={day} count={index + 1} />
      ))}
      <Pressable testID="open" style={styles.button} onPress={() => router.push("/details/7")}>
        <Text style={styles.label}>Open details</Text>
      </Pressable>
      <View style={{ height: 900 }} />
    </ScrollView>
  )
}

const styles = StyleSheet.create({
  page: { padding: 20, gap: 12 },
  heading: { fontSize: 32, fontWeight: "700" },
  button: { height: 48, borderRadius: 24, backgroundColor: "#1d4ed8", alignItems: "center", justifyContent: "center" },
  label: { color: "#ffffff", fontWeight: "600" },
  input: { height: 44, borderWidth: 1, borderColor: "#9ca3af", borderRadius: 8, paddingHorizontal: 12 },
})
