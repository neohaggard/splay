import { cx } from "../lib/cx"

/** A path that is too long loses its start: where the folder is matters less than which one it is. */
export function PathText({ path, className }: { path: string; className?: string }) {
  // Right to left moves the dots to the start; the inner part keeps the path itself in order
  return <span dir="rtl" title={path} className={cx("block truncate text-left", className)}><bdi dir="ltr">{path.replace(/^\/Users\/[^/]+/, "~")}</bdi></span>
}
