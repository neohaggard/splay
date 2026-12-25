import type { ComponentProps } from "react"

/**
 * What a phone app needs from a browser and no more: its own storage and sign-in, forms, dialogs, a sign-in window and
 * files to keep. Left out on purpose is the tab itself, so code in the app can't send the studio to another address.
 */
const ALLOWED = "allow-scripts allow-same-origin allow-forms allow-modals allow-popups allow-popups-to-escape-sandbox allow-downloads"

/** A page of the app being designed. Every one is made here, so none has more freedom than another. */
export function AppFrame(props: Omit<ComponentProps<"iframe">, "sandbox">) {
  return <iframe {...props} sandbox={ALLOWED} />
}
