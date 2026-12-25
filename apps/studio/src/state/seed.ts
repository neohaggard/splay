import { useMemo } from "react"

import { client } from "../client"
import { showBoard } from "../canvas/Canvas"
import { frames } from "./frames"
import { select, selectBoard } from "./selection"
import { setMode } from "./shortcuts"
import { boardOf, get, report, set, toast, useStudio } from "./store"

/** Fewer than this and it's just a screen or two that move on by themselves. */
const ENOUGH = 3
const plain = (path = "") => path.replace(/[?#].*/, "").replace(/\/+$/, "") || "/"

export interface Wall { path: string; boards: string[]; /** The one the user is getting past it in, once they are through. */ through?: string }

/** Many apps send every screen to onboarding or sign-in until there is a user. Then the canvas is the same screen many times over. */
export const useWall = (): Wall | null => {
  const boards = useStudio(s => s.boards), states = useStudio(s => s.frames), tried = useStudio(s => s.wall)
  return useMemo(() => {
    const landed = new Map<string, string[]>()
    for (const b of boards) { const at = states[b.id]; if (at?.status !== "ready" || !at.path || plain(at.path) === plain(b.path)) continue; landed.set(plain(at.path), [...(landed.get(plain(at.path)) ?? []), b.id]) }
    const [path, stuck] = [...landed].sort((a, b) => b[1].length - a[1].length)[0] ?? [], now = tried && states[tried.board]?.path
    if (tried && now && plain(now) !== tried.path) return { path: tried.path, boards: stuck ?? [], through: tried.board }
    return path && stuck!.length >= Math.max(ENOUGH, boards.length * 0.4) ? { path, boards: stuck! } : null
  }, [boards, states, tried])
}

/** One empty screen waits for another; most of them empty means the app itself is broken, which needs saying once and not on each. */
export const useAllBlank = () => {
  const boards = useStudio(s => s.boards), states = useStudio(s => s.frames)
  return useMemo(() => { const up = boards.filter(b => states[b.id]?.status === "ready"), blank = up.filter(b => states[b.id]!.blank); return blank.some(b => states[b.id]!.blankApp) || (blank.length > 1 && blank.length > up.length / 2) ? { blank: blank.length, of: boards.length, app: blank.length === up.length || blank.some(b => states[b.id]!.blankApp) } : null }, [boards, states])
}

/** Opens one screen for real use, so the user can finish onboarding or sign in there. */
export const goThrough = (wall: Wall) => {
  const board = wall.boards.find(id => id === get().active) ?? wall.boards[0]
  if (!board) return
  set({ wall: { board, path: wall.path } })
  startFrom(board)
}

/** Opens one screen up close, to use it as the app it is. */
export const startFrom = (board: string) => { selectBoard(board); showBoard(board); setMode("use") }

export const restartAll = () => { for (const b of get().boards) frames.reload(b.id) }

/** Hands what the app saved in one screen to all of them. It can hold a session, so it goes straight through unread. */
export const useEverywhere = async (from: string) => {
  try {
    const state = await frames.get(from)?.capture()
    if (state === undefined || state === null) return toast(`${boardOf(from)?.path ?? "That screen"} didn’t answer. Try once more.`, { bad: true })
    await client.call("preview.state", { state })
    set({ wall: undefined })
    setMode("design")
    select(undefined, [])
    restartAll()
    showBoard()
    toast("Every screen now starts from there.")
  } catch (e) { report(e) }
}

export const startFresh = async () => {
  try { await client.call("preview.state", { state: null }); set({ wall: undefined }); restartAll(); toast("Every screen starts as a new user again.") } catch (e) { report(e) }
}
