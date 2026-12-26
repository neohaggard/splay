/** Where the source lives, and how to install and start Splay. `bun run test` checks that the README says the same. */
export const REPO = "https://github.com/neohaggard/splay"
/** npm 12 and newer only install from a web address when told to. `root` allows it for this file alone. */
export const INSTALL = `npm install -g --allow-remote=root ${REPO}/releases/latest/download/splay.tgz`
/** The desktop app. */
export const DMG = `${REPO}/releases/latest/download/Splay.dmg`
export const SAMPLE = "splay --sample"
