import { StrictMode } from "react"
import { createRoot } from "react-dom/client"

import { App } from "./App"
import { Crash } from "./components/Crash"
import { start } from "./state/project"
import { startTheme } from "./state/theme"
import "./styles/theme.css"

startTheme()
start()
createRoot(document.getElementById("root")!).render(<StrictMode><div className="titlebar" /><Crash><App /></Crash></StrictMode>)
