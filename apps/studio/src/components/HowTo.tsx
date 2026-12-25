import { Command } from "./Command"

/** A sentence from the server. What it puts in backticks is code, so it's set as code. */
export const Words = ({ children }: { children: string }) => <>{children.split("`").map((part, i) => i % 2 ? <span key={i} className="code">{part}</span> : part)}</>

/** What to do next. A command to run becomes something to copy, with the rest of the sentence before it. */
export function HowTo({ children, className = "", box = "" }: { children: string; className?: string; box?: string }) {
  const [, command, after] = children.match(/^Run `([^`]+)`(.*)$/) ?? []
  return command ? <><p className={className}>Run this{after}</p><Command className={box}>{command}</Command></> : <p className={className}><Words>{children}</Words></p>
}
