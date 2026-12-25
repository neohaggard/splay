import { mkdirSync, openSync } from "node:fs"
import { join } from "node:path"
import { app, BrowserWindow, session, shell } from "electron"
import { node } from "./command.ts"
import { setMenu } from "./menu.ts"
import { loginEnvironment } from "./shell.ts"
import { StudioWindow, type Surroundings } from "./window.ts"

/** What the studio may use of what a browser would ask about. The app being shown gets no more than that either. */
const ALLOWED = new Set(["clipboard-sanitized-write", "fullscreen"])

/** The app: its windows, its menu, and leaving nothing behind. */
class Desktop {
  /** Windows, and closed ones whose `splay` hasn't ended yet. */
  private readonly studios = new Set<StudioWindow>()
  private readonly log = join(app.getPath("logs"), "splay.log")
  private readonly surroundings: Surroundings

  constructor() {
    mkdirSync(app.getPath("logs"), { recursive: true })
    this.surroundings = { env: loginEnvironment(node), log: openSync(this.log, "w", 0o600) }
    // It would fetch its dictionaries from Google, and Splay goes online for npm only
    session.defaultSession.setSpellCheckerEnabled(false)
    session.defaultSession.setPermissionRequestHandler((_page, permission, answer) => answer(ALLOWED.has(permission)))
    setMenu({
      newWindow: () => this.open(),
      openApp: () => void (this.current ?? this.open()).choose(),
      showLog: () => shell.showItemInFolder(this.log),
    })

    app.on("activate", (_event, hasWindows) => { if (!hasWindows) this.open() })
    app.on("second-instance", () => (this.current ?? this.open()).focus())
    // On a Mac an app stays in the Dock without windows
    app.on("window-all-closed", () => { if (process.platform !== "darwin") app.quit() })
    app.on("will-quit", (event) => {
      if (!this.studios.size) return
      event.preventDefault()
      void Promise.all([...this.studios].map((studio) => studio.ended)).then(() => app.quit())
    })
    this.open()
  }

  private get visible(): StudioWindow[] { return [...this.studios].filter((studio) => !studio.window.isDestroyed()) }

  /** The window in use, or else the newest. */
  private get current(): StudioWindow | undefined {
    const focused = BrowserWindow.getFocusedWindow()
    return this.visible.find((studio) => studio.window === focused) ?? this.visible.at(-1)
  }

  private open(): StudioWindow {
    const taken = new Set(this.visible.map((studio) => studio.place))
    let place = 1
    while (taken.has(place)) place++
    const studio = new StudioWindow(place, this.surroundings)
    this.studios.add(studio)
    void studio.ended.then(() => this.studios.delete(studio))
    return studio
  }
}

// Another home for Splay's memory gets an app of its own, so a test never meets the real one
if (process.env.SPLAY_HOME) {
  app.setPath("userData", join(process.env.SPLAY_HOME, "app"))
  app.setAppLogsPath(join(process.env.SPLAY_HOME, "app/logs"))
}
if (app.requestSingleInstanceLock()) void app.whenReady().then(() => new Desktop())
else app.quit()
