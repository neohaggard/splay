import { cx } from "../lib/cx"

const mac = /Mac|iPhone|iPad/.test(navigator.platform)
const SYMBOLS: Record<string, string> = { mod: mac ? "⌘" : "Ctrl", shift: "⇧", alt: mac ? "⌥" : "Alt", enter: "↵", esc: "Esc", up: "↑", down: "↓", left: "←", right: "→", backspace: "⌫" }

/** A shortcut such as `mod+shift+z`, in the symbols of the machine it's on. */
export function Keys({ keys, onDark }: { keys: string; onDark?: boolean }) {
  return <kbd className={cx("font-sans text-xs tracking-wide whitespace-nowrap", onDark ? "opacity-65" : "text-ink-3")}>{keys.split("+").map(k => SYMBOLS[k] ?? k.toUpperCase()).join(mac ? "" : "+")}</kbd>
}
