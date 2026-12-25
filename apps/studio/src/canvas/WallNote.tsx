import { Button } from "../components/Button"
import { Fan } from "../components/Fan"
import { goThrough, useEverywhere, useWall } from "../state/seed"
import { useStudio } from "../state/store"

/** Shown when the app keeps sending its screens to the same place, with the one step that fixes it for all of them. */
export function WallNote() {
  const wall = useWall(), using = useStudio(s => s.mode === "use" && !!s.wall)
  if (!wall) return null
  return (
    <div role="status" className="afloat flex max-w-[600px] animate-[rise_220ms_var(--ease-out)] items-center gap-3.5 rounded-xl bg-raise py-2.5 pr-2.5 pl-3.5 shadow-lift" data-solid>
      <Fan count={wall.boards.length || 4} open size={30} />
      {wall.through
        ? <><p className="text-base"><b className="font-bold">You’re past it.</b> Start every screen from here?</p><Button look="solid" size="lg" onClick={() => void useEverywhere(wall.through!)}>Use everywhere</Button></>
        : using ? <p className="py-1.5 text-base"><b className="font-bold">Go through it as a user would.</b> The other screens will follow.</p>
        : <><p className="text-base text-balance"><b className="font-bold">{wall.boards.length} screens all open <span className="code text-[13px]!">{wall.path}</span>.</b> Get past it once and they’ll all follow.</p><Button look="solid" size="lg" onClick={() => goThrough(wall)}>Go through it</Button></>}
    </div>
  )
}
