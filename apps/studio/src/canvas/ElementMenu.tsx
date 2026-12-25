import { ContextMenu } from "@base-ui/react/context-menu"
import { ArrowBendLeftUp, ArrowSquareOut, Columns, Copy, CornersOut, Rows, Trash } from "@phosphor-icons/react"

import { itemClass, popupClass } from "../components/Menu"
import { Keys } from "../components/Keys"
import { cx } from "../lib/cx"
import { duplicate, remove, wrap } from "../state/edit"
import { openInEditor } from "../state/editor"
import { selectParent } from "../state/selection"
import { useStudio } from "../state/store"
import { showSelection } from "./Canvas"

/** Right-click: the things you do to an element rather than to its look. */
export function ElementMenu() {
  const chosen = useStudio(s => s.selection.length > 0), one = useStudio(s => s.selection.length === 1)
  const items = [
    { icon: <CornersOut size={15} />, label: "Zoom to it", keys: "shift+2", run: showSelection, show: true },
    { icon: <ArrowBendLeftUp size={15} />, label: "Select what holds it", keys: "shift+enter", run: selectParent, show: chosen },
    { icon: <ArrowSquareOut size={15} />, label: "Open in your editor", keys: "mod+o", run: openInEditor, show: one }, null,
    { icon: <Copy size={15} />, label: "Duplicate", keys: "mod+d", run: duplicate, show: chosen },
    { icon: <Columns size={15} />, label: "Wrap in a row", run: () => wrap("row"), show: one },
    { icon: <Rows size={15} />, label: "Wrap in a column", run: () => wrap("column"), show: one },
    { icon: <Trash size={15} />, label: "Remove", keys: "backspace", run: remove, show: chosen, danger: true },
  ]
  return (
    <ContextMenu.Portal>
      <ContextMenu.Positioner className="z-50">
        <ContextMenu.Popup className={cx(popupClass, "min-w-56")}>
          {items.map((x, i) => x === null ? (chosen ? <ContextMenu.Separator key={i} className="mx-2 my-1 h-px bg-line" /> : null) : x.show && (
            <ContextMenu.Item key={x.label} onClick={x.run} className={cx(itemClass, x.danger && "text-bad")}><span className={x.danger ? "" : "text-ink-2"}>{x.icon}</span><span className="flex-1">{x.label}</span>{x.keys && <Keys keys={x.keys} />}</ContextMenu.Item>
          ))}
        </ContextMenu.Popup>
      </ContextMenu.Positioner>
    </ContextMenu.Portal>
  )
}
