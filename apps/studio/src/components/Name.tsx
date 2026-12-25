import { Fragment } from "react"

/** A name from code that may go on to a second line, between its words: `foregroundMuted` breaks before Muted. */
export const Name = ({ children }: { children: string }) => children.split(/(?<=[a-z0-9])(?=[A-Z])|(?<=[-_./])/).map((part, i) => <Fragment key={i}>{i > 0 && <wbr />}{part}</Fragment>)
