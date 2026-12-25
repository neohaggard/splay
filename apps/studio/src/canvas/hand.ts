/**
 * The hand on the start page and the hand on the canvas are the same cards, so the canvas starts from exactly where the
 * start page held them. Positions are on the window; angles go from the front card, on the right, to the back.
 */
export const CARD_WIDTH = 248
export const STEP = 9.6
/** How far below its top a sheet turns, as a share of its height. */
export const PIVOT = 1.28

export const heldAngle = (i: number, n: number) => ((n - 1) / 2 - i) * STEP

let held: { x: number; y: number } | null = null
export const rememberHand = (pivot: { x: number; y: number }) => { held = pivot }
export const takeHand = () => { const was = held; held = null; return was }
