import { useLocalSearchParams } from "expo-router"
import { createElement, useEffect, useState } from "react"
import { Image, Text, TextInput, View } from "react-native"

const PIXEL = "data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7"

/** Screens that show little or nothing, for telling a blank one from the rest. */
export default function Quiet() {
  const { show, from } = useLocalSearchParams<{ show: string; from: string }>()
  const [words, setWords] = useState("")

  useEffect(() => {
    if (show === "slow") void fetch(from).then((response) => response.text()).then(setWords)
    if (show === "later") Object.assign(window, { appear: () => setWords("Here now") })
  }, [show, from])

  if (show === "null") return null
  return (
    <View style={{ flex: 1, backgroundColor: "#fdf6ec" }}>
      {show === "faded" && <Text style={{ opacity: 0 }}>Never faded in</Text>}
      {show === "parked" && <TextInput placeholder="Search" style={{ position: "absolute", top: 4, left: 16, right: 16, height: 51 }} />}
      {show === "picture" && <Image source={{ uri: PIXEL }} style={{ width: 200, height: 200 }} />}
      {show === "canvas" && createElement("canvas", { width: 100, height: 100 })}
      {show === "box" && <View style={{ width: 90, height: 90, backgroundColor: "#ffffff" }} />}
      {show === "colours" && (
        <View testID="colours" style={{ backgroundColor: "#d92d10", borderBottomWidth: 2, borderColor: "#00000080", borderTopColor: "#123456" }}>
          {createElement("svg", { width: 20, height: 20 }, createElement("path", { d: "M0 0h9v9z", fill: "none", stroke: "#0a7f3f" }))}
          <Text style={{ color: "#334455" }}>Mine</Text>
        </View>
      )}
      {words ? <Text style={{ marginTop: 120 }}>{words}</Text> : null}
    </View>
  )
}
