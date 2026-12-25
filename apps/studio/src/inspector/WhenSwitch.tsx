import { CaretUpDown, GitFork } from "@phosphor-icons/react"

import { Menu, MenuItem, MenuLabel } from "../components/Menu"
import { conditionWords } from "../lib/conditions"
import { useConditions, viewWhen } from "../state/conditions"
import { useStudio } from "../state/store"

/** Some values only hold in one state: selected, open, dark. This picks which state the controls below read and write. */
export function WhenSwitch() {
  const all = useConditions(), when = useStudio(s => s.when)
  if (!all.length) return null
  return (
    <div className="mt-2.5 grid grid-cols-[64px_1fr] items-center gap-x-1.5">
      <span className="text-sm">Editing</span>
      <Menu align="end" trigger={<button className="tap flex h-7 w-full min-w-0 items-center gap-2 rounded-md bg-well px-2 text-sm font-semibold hover:bg-well-2"><GitFork size={14} className={when ? "text-pick-ink" : "text-ink-2"} /><span className="min-w-0 flex-1 truncate text-left">{when ? <>when <span className="code">{conditionWords(when)}</span></> : "how it is normally"}</span><CaretUpDown size={12} className="shrink-0 text-ink-3" /></button>}>
        <MenuLabel>This element looks different in some states</MenuLabel>
        <MenuItem icon={<GitFork size={15} />} checked={!when} onClick={() => viewWhen(undefined)}>How it is normally</MenuItem>
        {all.map(c => <MenuItem key={c} icon={<GitFork size={15} />} checked={c === when} onClick={() => viewWhen(c)}><>When <span className="code">{conditionWords(c)}</span></></MenuItem>)}
      </Menu>
    </div>
  )
}
