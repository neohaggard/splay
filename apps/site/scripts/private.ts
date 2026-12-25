/**
 * Fails when something about to be published names this computer. Every build of the site looks for paths from someone's
 * disk. `--all`, for before the source is published, looks through every file that would be committed, and for the names
 * of other projects on this computer too.
 */
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs"
import { homedir, userInfo } from "node:os"
import { dirname, join, relative } from "node:path"
import { fileURLToPath } from "node:url"

const site = join(dirname(fileURLToPath(import.meta.url)), "..")
const repo = join(site, "../..")

/** Names that are ours to publish. */
const OURS = new Set(["splay", "shoal"])

/** Looks through files for anything that belongs to one machine. */
export class PrivacyCheck {
  /** What to look for, with words for the report that don't repeat it. */
  private readonly patterns: [RegExp, string][]

  constructor({ projects }: { projects: boolean }) {
    this.patterns = [
      // Noor is made up, for the studio's mock data
      [/\/(Users|home)\/(?!noor\/)[a-z][\w.-]*\/|[A-Z]:\\+Users\\+/i, "a path from someone's home folder"],
      [/\/(private\/)?(var\/folders|tmp\/)[\w/-]{4,}/, "a path from a temporary folder"],
      [new RegExp(escape(homedir())), "this computer's home folder"],
      ...(projects ? PrivacyCheck.projects() : []).map((name): [RegExp, string] => [PrivacyCheck.naming(name), "the name of another project on this computer"]),
    ]
  }

  /** Checks files and folders, and returns what was found. */
  run(paths: string[]): string[] {
    const found: string[] = []
    for (const path of paths.filter((one) => existsSync(one))) {
      const files = statSync(path).isDirectory() ? readdirSync(path, { recursive: true, encoding: "utf8" }).map((file) => join(path, file)).filter((file) => statSync(file).isFile()) : [path]
      for (const file of files) {
        const text = readFileSync(file).toString("latin1")
        for (const [pattern, what] of this.patterns) {
          const match = pattern.exec(`${file.slice(path.length)}\n${text}`)
          if (match) found.push(`${relative(repo, file)}: ${what}, near character ${match.index}`)
        }
      }
    }
    return found
  }

  /** Finds a name in any case. When it is also an ordinary word, only where it is clearly a name: as written, or in a path. */
  private static naming(name: string): RegExp {
    const word = escape(name)
    if (PrivacyCheck.words.has(name.toLowerCase()) && name !== name.toLowerCase()) return new RegExp(`(?<![A-Za-z0-9])${word}(?![A-Za-z0-9])|/${word.toLowerCase()}/`)
    return new RegExp(`(?<![a-z0-9])${word}(?![a-z0-9])`, "i")
  }

  /** The computer's own word list, when it has one. */
  private static readonly words = new Set(existsSync("/usr/share/dict/words") ? readFileSync("/usr/share/dict/words", "utf8").toLowerCase().split("\n").flatMap((word) => [word, `${word}d`, `${word}ed`]) : [])

  /** The folders beside other people's work. `SPLAY_PRIVATE_FOLDER` says where they are when it isn't the usual place. */
  private static projects(): string[] {
    const folder = process.env.SPLAY_PRIVATE_FOLDER ?? join(homedir(), "Documents/Projects")
    if (!existsSync(folder)) return []
    return readdirSync(folder).filter((name) => !name.startsWith(".") && name.length > 3 && !OURS.has(name.toLowerCase()) && name !== userInfo().username)
  }
}

function escape(text: string): string { return text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&") }

/** Every file that would be committed: all but what .gitignore names. Splay's own only name files and folders, by extension at most. */
function committed(): string[] {
  const ignored = readFileSync(join(repo, ".gitignore"), "utf8").split("\n").filter(Boolean).map((line) => new RegExp(`^${escape(line.replace(/\/$/, "")).replaceAll("\\*", ".*")}$`))
  const walk = (folder: string): string[] => readdirSync(folder, { withFileTypes: true }).filter((entry) => entry.name !== ".git" && !ignored.some((one) => one.test(entry.name))).flatMap((entry) => (entry.isDirectory() ? walk(join(folder, entry.name)) : entry.isFile() ? [join(folder, entry.name)] : []))
  return walk(repo)
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const all = process.argv.includes("--all")
  const found = new PrivacyCheck({ projects: all }).run([join(site, "dist"), ...(all ? committed() : [join(site, "public")])])
  if (found.length) {
    console.error(`Not safe to publish:\n${found.map((line) => `  ${line}`).join("\n")}`)
    process.exit(1)
  }
  console.log(all ? "Nothing that would be published names this computer or its other projects." : "Nothing on the site names this computer.")
}
