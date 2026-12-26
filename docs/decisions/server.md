# Server and command line

**The launch token travels in the address's `#` part, not in a cookie.** Browsers share cookies between ports, so the
previewed app (another port on the same machine) would have sent ours along. A `#` part is never sent anywhere. Requests
must also come from the studio's own address, and name 127.0.0.1 as their host, which stops other pages and DNS rebinding.
*Turned down:* writing the token into the page, which any program on the computer could then fetch. *Cost:* a bookmarked
address without its token doesn't work; running `splay` again reopens the right one.

**The browser is opened through a small private file.** On a command line, every user of the computer could read the token.

**An edited sample is never deleted.** When Splay ships a newer one, yours is kept beside it and listed under recent projects.

**Splay only uses simulators it booted.** One that is already running belongs to someone's work. It shuts down its own after
ten idle minutes or when it quits. *Cost:* you can't aim it at a simulator you already have open. It installs an existing
development build from this Mac if the simulator lacks it, and never downloads or builds one.

**A watchdog cleans up after a crash.** A tiny process holds a pipe from Splay. When the pipe closes, for any reason, it ends
Metro and our simulators. *Turned down:* cleaning up at the next start, which leaves Metro running until then.

**An app that stops by itself is started again, once.** Metro runs out of memory on big apps, and a canvas that silently stopped updating
looks like lost work. If the new one ends within 20 seconds, Splay says so instead of trying forever.

**The command is installed from a file on GitHub, not from npm.** The name `splay` on npm belongs to another project. Everything is bundled, so the
file needs no other package and npm installs it straight from its address. *Turned down:* a longer name on npm, which people
would have to look up. *Cost:* updating means running the install line again, and nothing says when there's a new version. npm 12 also wants `--allow-remote=root` in that line.
