import { BrowserWindow, Menu, shell, type BaseWindow, type KeyboardEvent, type MenuItemConstructorOptions } from "electron"

/** What the menu asks of the app. */
export interface Actions { newWindow(): void; openApp(): void; showLog(): void }

/**
 * The menu bar. The studio has keys of its own, and the menu leaves them alone: ⌘O opens the code in an editor, so Open
 * App has none, and ⌘+, ⌘− and ⌘0 zoom the canvas, so there are no zoom items.
 */
export function setMenu({ newWindow, openApp, showLog }: Actions): void {
  const isMac = process.platform === "darwin"
  Menu.setApplicationMenu(Menu.buildFromTemplate([
    ...(isMac ? [{ role: "appMenu" as const }] : []),
    { label: "File", submenu: [
      { label: "New Window", accelerator: "CmdOrCtrl+N", click: newWindow },
      { label: "Open App…", click: openApp },
      { type: "separator" },
      isMac ? { role: "close" } : { role: "quit" },
    ] },
    { label: "Edit", submenu: [history("Undo", "CmdOrCtrl+Z"), history("Redo", "CmdOrCtrl+Shift+Z"), { type: "separator" }, { role: "cut" }, { role: "copy" }, { role: "paste" }, { role: "selectAll" }] },
    { label: "View", submenu: [{ role: "reload" }, { role: "toggleDevTools" }, { type: "separator" }, { role: "togglefullscreen" }] },
    { role: "windowMenu" },
    { role: "help", submenu: [
      { label: "Show Log", click: showLog },
      { label: "Splay on GitHub", click: () => void shell.openExternal("https://github.com/neohaggard/splay") },
    ] },
  ]))
}

/**
 * Undo or Redo. The studio undoes edits to the code, and a text field undoes typing. With the keyboard the page has had
 * the key first, and only left it to the menu if it had no use for it. With the mouse it hasn't, so it is given the key.
 */
function history(label: "Undo" | "Redo", accelerator: string): MenuItemConstructorOptions {
  const isRedo = label === "Redo"
  const key = `new KeyboardEvent("keydown", { key: "z", metaKey: true, shiftKey: ${isRedo}, bubbles: true, cancelable: true })`
  return {
    label, accelerator,
    click: async (_item, window: BaseWindow | undefined, { triggeredByAccelerator }: KeyboardEvent) => {
      if (!(window instanceof BrowserWindow)) return
      const page = window.webContents
      const isTaken = !triggeredByAccelerator && (await page.executeJavaScript(`!(document.activeElement ?? document.body).dispatchEvent(${key})`))
      if (isTaken) return
      if (isRedo) page.redo()
      else page.undo()
    },
  }
}
