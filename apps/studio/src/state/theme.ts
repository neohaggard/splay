import { get, set, type StudioState } from "./store"

const dark = matchMedia("(prefers-color-scheme: dark)")
const paint = () => { const { theme } = get(); document.documentElement.dataset.theme = theme === "system" ? (dark.matches ? "dark" : "light") : theme }

export const setTheme = (theme: StudioState["theme"]) => { localStorage.setItem("splay.theme", theme); set({ theme }); paint() }
export const startTheme = () => { paint(); dark.addEventListener("change", paint) }
