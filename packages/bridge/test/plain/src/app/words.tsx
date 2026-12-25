import { Fragment } from "react"
import { View } from "react-native"
import { Big, Echo, Stat, Title } from "@/title"

const swimmers = ["Marg", "Teo", "Priya"]

export default function Words() {
  const count = 3
  return (
    <View style={{ flex: 1, padding: 20, gap: 8 }}>
      <Title>First</Title>
      <Title>Second</Title>
      <Big>Two levels</Big>
      <Stat label="Swims" value="3" />
      <Echo>Again</Echo>
      <Title>{count} swims today</Title>
      <Title>
        New here? <Title>Restore</Title> your swims
      </Title>
      {swimmers.map((name) => (
        <Title key={name}>{name} is in</Title>
      ))}
      {swimmers.map((name) => (
        <Fragment key={name}>
          <Title>Pair {name}</Title>
        </Fragment>
      ))}
    </View>
  )
}
