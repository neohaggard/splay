import { useSyncExternalStore } from "react"

/** Below this the panels lie over the canvas instead of beside it. */
export const NARROW = 900
export const isNarrow = () => innerWidth < NARROW
/** On a narrow window a panel would cover whatever comes up on the canvas, so it makes way. */
export const makeRoom = () => (isNarrow() ? { leftOpen: false, rightOpen: false } : {})

const onResize = (fn: () => void) => { addEventListener("resize", fn); return () => removeEventListener("resize", fn) }
export const useWindowWidth = () => useSyncExternalStore(onResize, () => innerWidth)
