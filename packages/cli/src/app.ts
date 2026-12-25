import type { FromCommand, ToCommand } from "@splay/protocol"

/**
 * The desktop app that started this `splay`, when one did. It shows the studio in its own window and reads the address and
 * any problem from here, because nobody sees what is printed. The token must never be printed: the app keeps it as a log.
 */
export class App {
  /** The app has a channel to every `splay` it starts. A terminal has none. */
  static ofThisProcess(): App | undefined {
    return process.send ? new App() : undefined
  }

  tell(message: FromCommand): void {
    if (process.connected) process.send!(message)
  }

  /** Hears which folder to open next, and that the app has closed the window or has gone. */
  listen(open: (folder: string) => void, gone: () => void): void {
    process.on("message", (message: ToCommand) => open(message.open))
    process.once("disconnect", gone)
  }
}
