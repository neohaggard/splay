import { BrowserWindow, dialog, nativeTheme, shell } from "electron"
import { Command, type Problem } from "./command.ts"

/** How long a closed page's last edit has to reach `splay`. The studio sends it as it goes. */
const LAST_EDIT = 500

/** The studio's own background, so nothing flashes before it draws. */
const DESK = { light: "#e0e4e1", dark: "#0b0e0d" }

/** No bar of its own: the window's buttons lie in the studio's top bar, which is this high, and `theme.css` makes room for them. */
const TOP_BAR = 44
const IN_ONE_PIECE = { titleBarStyle: "hidden", titleBarOverlay: { height: TOP_BAR }, trafficLightPosition: { x: 16, y: 15 } } as const

/** Links the app hands to the browser or the mail app. Anything else could start any program. */
const OUTSIDE = /^(https?|mailto):/

/** What every window needs from the app. */
export interface Surroundings { /** The environment of the person's own terminal. */ env: Promise<NodeJS.ProcessEnv>; /** An open file for what each `splay` prints. */ log: number }

/** One window with a `splay` of its own, so it holds one project, and closing it ends everything that came with it. */
export class StudioWindow {
  readonly window: BrowserWindow
  /** Remembers where the window was. Two open windows can't share one. */
  readonly place: number
  /** Settled when the window has closed and nothing it started is left. */
  readonly ended: Promise<void>
  private readonly surroundings: Surroundings
  private readonly closed: Promise<void>
  private command?: Command

  constructor(place: number, surroundings: Surroundings) {
    this.place = place
    this.surroundings = surroundings
    this.window = new BrowserWindow({
      name: `studio-${place}`, windowStatePersistence: true, title: "Splay",
      width: 1440, height: 900, minWidth: 800, minHeight: 480,
      ...(process.platform === "darwin" && IN_ONE_PIECE),
      backgroundColor: nativeTheme.shouldUseDarkColors ? DESK.dark : DESK.light,
      webPreferences: { sandbox: true, contextIsolation: true, nodeIntegration: false, spellcheck: false },
    })
    this.keepInside()
    this.closed = new Promise((done) => this.window.once("closed", () => done()))
    void this.closed.then(() => setTimeout(() => void this.command?.stop(), LAST_EDIT))
    this.ended = this.run()
  }

  /** Lets the person pick a folder, and opens it here. */
  async choose(): Promise<void> {
    const { filePaths: [folder] } = await dialog.showOpenDialog(this.window, { message: "Choose the folder that holds your app’s package.json", buttonLabel: "Open", properties: ["openDirectory"] })
    if (!folder) return
    // A window that has only just opened has its `splay` once this is known
    await this.surroundings.env
    await this.command?.open(folder)
  }

  focus(): void {
    if (this.window.isMinimized()) this.window.restore()
    this.window.focus()
  }

  /** Runs one `splay` after another, until the window is closed or the person has had enough. */
  private async run(): Promise<void> {
    const env = await this.surroundings.env
    while (!this.window.isDestroyed()) {
      const command = (this.command = new Command(env, this.surroundings.log, (problem) => void this.explain(problem)))
      const url = await command.url
      if (url) await this.show(url)
      await command.ended
      if (!this.window.isDestroyed() && !(await this.again(command.failure))) this.window.destroy()
    }
  }

  /** Shows the studio. A page that differs only after the `#` wouldn't load again, so the old one goes first. */
  private async show(url: string): Promise<void> {
    try {
      if (this.window.webContents.getURL()) await this.window.loadURL("about:blank")
      await this.window.loadURL(url)
    } catch {
      // Closed meanwhile, or `splay` ended: `run` sees to both
    }
  }

  private async explain({ message, hint }: Problem): Promise<void> {
    if (!this.window.isDestroyed()) await dialog.showMessageBox(this.window, { type: "warning", message, detail: hint })
  }

  /** Says that `splay` ended by itself, and asks whether to start another. */
  private again(problem?: Problem): Promise<boolean> {
    const answer = dialog.showMessageBox(this.window, {
      type: "error", buttons: ["Open Again", "Close"], defaultId: 0, cancelId: 1,
      message: problem?.message ?? "Splay ran into a bug and has stopped.",
      detail: problem ? problem.hint : "Your files are safe: every change was already saved. Help → Show Log has the details.",
    })
    // Quitting closes the window under the question, which may then never be answered
    return Promise.race([answer.then(({ response }) => response === 0), this.closed.then(() => false)])
  }

  /** Keeps the window on the studio. Links to anywhere else open where links usually do. */
  private keepInside(): void {
    const page = this.window.webContents
    const outside = (url: string) => { if (OUTSIDE.test(url)) void shell.openExternal(url) }
    page.setWindowOpenHandler(({ url }) => {
      outside(url)
      return { action: "deny" }
    })
    page.on("will-navigate", (event) => {
      if (new URL(event.url).origin === new URL(page.getURL()).origin) return
      event.preventDefault()
      outside(event.url)
    })
  }
}
