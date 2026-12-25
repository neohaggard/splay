import { client } from "../client"
import { fileName } from "../lib/ids"
import { get, report, toast } from "./store"

/** Opens the selected element's line in whatever editor the user has. */
export const openInEditor = () => {
  const { info } = get()
  if (info) void client.call("element.open", { ref: info.ref }).then(() => toast(`Opened ${fileName(info.ref.file)}, line ${info.line}`), report)
}
