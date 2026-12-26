import { useEffect, useRef, useState } from "react"

import type { Api } from "@splay/protocol"
import { Dialog } from "@base-ui/react/dialog"
import { ArrowUp, CaretRight, Folder, X } from "@phosphor-icons/react"

import { client } from "../client"
import { Button, IconButton } from "../components/Button"
import { Fan } from "../components/Fan"
import { TextField } from "../components/TextField"
import { open as openProject } from "../state/project"

type Listing = Api["projects.browse"]["out"]

export function FolderPicker({ open, onClose }: { open: boolean; onClose: () => void }) {
  return (
    <Dialog.Root open={open} onOpenChange={o => { if (!o) onClose() }}>
      <Dialog.Portal>
        <Dialog.Backdrop className="fixed inset-0 z-50 bg-ink/20 transition-opacity duration-150 data-[ending-style]:opacity-0 data-[starting-style]:opacity-0 dark:bg-desk/60" />
        <Dialog.Popup className="afloat pop fixed top-1/2 left-1/2 z-50 flex h-[min(560px,calc(100vh-24px))] w-[560px] max-w-[calc(100vw-24px)] -translate-1/2 flex-col rounded-xl bg-raise shadow-lift outline-none"><Picker onClose={onClose} /></Dialog.Popup>
      </Dialog.Portal>
    </Dialog.Root>
  )
}

/** Folders on this machine, with the ones that are Expo apps ready to open. */
function Picker({ onClose }: { onClose: () => void }) {
  const [at, setAt] = useState<Listing | null>(null), [problem, setProblem] = useState<string>(), [typed, setTyped] = useState<string>()
  const asked = useRef(0)
  const go = async (path?: string) => {
    // A folder can take longer to read than the one asked for after it
    const turn = ++asked.current, answer = await client.call("projects.browse", { path }).then(listing => ({ listing }), e => ({ problem: (e as Error).message }))
    if (turn !== asked.current) return
    if ("listing" in answer) { setAt(answer.listing); setProblem(undefined) } else { setAt(null); setProblem(answer.problem); setTyped(path) }
  }
  useEffect(() => { void go() }, [])
  const pick = (root: string) => { onClose(); void openProject({ root }) }, sorted = at?.entries.toSorted((a, b) => Number(b.isExpo) - Number(a.isExpo) || a.name.localeCompare(b.name))
  return (
    <>
      <div className="flex items-center justify-between px-4 pt-4 pb-3"><Dialog.Title className="text-xl font-bold tracking-tight">Open your app</Dialog.Title><Dialog.Close aria-label="Close" className="tap grid size-7 place-items-center rounded-md text-ink-2 hover:bg-well"><X size={15} /></Dialog.Close></div>
      <div className="flex items-center gap-1.5 px-4 pb-3"><IconButton label="Up one folder" disabled={!at?.parent && !problem} onClick={() => void go(at?.parent)}><ArrowUp size={15} /></IconButton><TextField label="Folder" /* What is typed before the first folder is there would be mixed up with it */ disabled={!at && !problem} value={at?.path ?? typed ?? ""} onCommit={v => void go(v)} className="flex-1" /></div>
      <div className="min-h-0 flex-1 overflow-y-auto border-t border-line p-2">
        {problem && <p role="alert" className="px-2.5 py-3 text-base text-bad">{problem}</p>}
        {sorted?.map(e => e.isExpo
          ? <button key={e.path} onClick={() => pick(e.path)} className="tap flex h-12 w-full items-center gap-3 rounded-lg px-2.5 text-left hover:bg-well"><Fan count={4} open colours size={24} /><span className="min-w-0 flex-1 truncate text-base font-bold">{e.name}</span><span className="text-sm font-semibold text-ink-2">Open</span></button>
          : <button key={e.path} onClick={() => void go(e.path)} className="tap flex h-9 w-full items-center gap-3 rounded-lg px-2.5 text-left hover:bg-well"><span className="grid w-6 place-items-center text-ink-3"><Folder size={17} /></span><span className="min-w-0 flex-1 truncate text-base">{e.name}</span><CaretRight size={12} className="text-ink-3" /></button>)}
        {sorted && !sorted.length && <p className="px-2.5 py-3 text-base text-ink-2">There are no folders in here.</p>}
      </div>
      <div className="flex items-center justify-between gap-3 border-t border-line px-4 py-3"><p className="text-sm text-ink-2">Splay opens Expo apps that use Expo Router.</p>{at && <Button onClick={() => pick(at.path)}>Open this folder</Button>}</div>
    </>
  )
}
