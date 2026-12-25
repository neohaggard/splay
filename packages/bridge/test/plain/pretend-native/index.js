// Stands for a library that only has iOS and Android code
import { requireNativeComponent } from "react-native"
import missing from "react-native/Libraries/Renderer/shims/ReactNativeViewConfigRegistry"

export const PretendMap = requireNativeComponent("PretendMap")
export const registry = missing
