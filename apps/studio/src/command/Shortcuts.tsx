import { Dialog } from "@base-ui/react/dialog"
import { X } from "@phosphor-icons/react"

import { Keys } from "../components/Keys"
import { set, useStudio } from "../state/store"

const GROUPS: { name: string; keys: [string, string][] }[] = [
  { name: "Select", keys: [["Go inside", "enter"], ["Go out", "shift+enter"], ["Next beside it", "tab"], ["Back out, step by step", "esc"]] },
  { name: "Change", keys: [["Nudge size or space", "up"], ["Nudge by eight", "shift+up"], ["Duplicate", "mod+d"], ["Remove", "backspace"], ["Undo", "mod+z"], ["Redo", "mod+shift+z"]] },
  { name: "Look around", keys: [["Every screen", "shift+1"], ["Zoom to selection", "shift+2"], ["Real size", "mod+0"], ["Hold to move the canvas", "space"], ["Hide the panels", "mod+\\"]] },
  { name: "Do", keys: [["Find anything", "mod+k"], ["Use the app", "p"], ["Design the app", "v"], ["Changes", "c"], ["Open in your editor", "mod+o"]] },
]

export function Shortcuts() {
  const open = useStudio(s => s.helpOpen)
  return (
    <Dialog.Root open={open} onOpenChange={helpOpen => set({ helpOpen })}>
      <Dialog.Portal>
        <Dialog.Backdrop className="fixed inset-0 z-50 bg-ink/20 transition-opacity duration-150 data-[ending-style]:opacity-0 data-[starting-style]:opacity-0 dark:bg-desk/60" />
        <Dialog.Popup className="afloat pop fixed top-1/2 left-1/2 z-50 max-h-[calc(100vh-24px)] w-[600px] max-w-[calc(100vw-24px)] -translate-1/2 overflow-y-auto rounded-xl bg-raise p-5 shadow-lift outline-none">
          <div className="mb-4 flex items-center justify-between"><Dialog.Title className="text-xl font-bold tracking-tight">Shortcuts</Dialog.Title><Dialog.Close aria-label="Close" className="tap grid size-7 place-items-center rounded-md text-ink-2 hover:bg-well"><X size={15} /></Dialog.Close></div>
          <div className="grid gap-x-10 gap-y-6 sm:grid-cols-2">{GROUPS.map(g => <section key={g.name}><h3 className="mb-1.5 text-sm font-bold">{g.name}</h3><dl>{g.keys.map(([what, keys]) => <div key={what} className="flex h-7 items-center justify-between text-sm"><dt className="text-ink-2">{what}</dt><dd><Keys keys={keys} /></dd></div>)}</dl></section>)}</div>
        </Dialog.Popup>
      </Dialog.Portal>
    </Dialog.Root>
  )
}
