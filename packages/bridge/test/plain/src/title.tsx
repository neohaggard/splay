import type { ReactNode } from "react"
import { Text as NativeText, View, type TextProps } from "react-native"

/** The wrapper nearly every app has. */
export function Title({ style, ...props }: TextProps) {
  return <NativeText style={[{ fontSize: 17, lineHeight: 24 }, style]} {...props} />
}

/** A wrapper around the wrapper. */
export function Big({ children }: { children: ReactNode }) {
  return <Title style={{ fontSize: 24, lineHeight: 32 }}>{children}</Title>
}

/** Two texts, neither of them its children. */
export function Stat({ label, value }: { label: string; value: string }) {
  return (
    <View>
      <Title>{label}</Title>
      <Title>{value}</Title>
    </View>
  )
}

/** Shows its children twice, so nobody can say which one a person means. */
export function Echo({ children }: { children: ReactNode }) {
  return (
    <View>
      <Title>{children}</Title>
      <Title>{children}</Title>
    </View>
  )
}
