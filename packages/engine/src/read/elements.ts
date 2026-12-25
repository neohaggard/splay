import type * as t from "@babel/types"
import type { ElementInfo, PropEntry, TextInfo } from "@splay/protocol"
import { attribute, attributeValue, calleeName, isFunction, tagName, unwrap, type Node } from "../source/ast.ts"
import type { SourceFile } from "../source/source-file.ts"
import type { Workspace } from "../source/workspace.ts"
import { short, type Evaluator } from "./evaluator.ts"
import { FIXED_PROPS, PropTypes } from "./prop-types.ts"
import { textPieces } from "./text.ts"

/** What a component's name resolves to. */
export interface ComponentTarget {
  /** Same for every use of the same component. */
  key: string
  name: string
  /** Where it is defined. Absent for installed packages. */
  file?: string
  node?: Node
}

/** What the built-in and well-known tags are. */
const KINDS: Record<string, ElementInfo["kind"]> = {}
for (const name of ["View", "SafeAreaView", "ScrollView", "KeyboardAvoidingView", "KeyboardAwareScrollView", "Pressable", "TouchableOpacity", "TouchableHighlight", "TouchableWithoutFeedback", "TouchableNativeFeedback", "FlatList", "SectionList", "VirtualizedList", "FlashList", "LegendList", "ImageBackground", "Modal", "LinearGradient", "BlurView", "GlassView", "GlassContainer", "MaskedView", "GestureHandlerRootView", "BottomSheetView", "BottomSheetScrollView", "RectButton", "BorderlessButton", "Link"]) KINDS[name] = "container"
for (const name of ["Text", "RNText", "Label"]) KINDS[name] = "text"
for (const name of ["Image", "FastImage", "SymbolView", "SvgUri"]) KINDS[name] = "image"
for (const name of ["TextInput", "Switch", "Slider", "BottomSheetTextInput"]) KINDS[name] = "input"

/** Attributes shown elsewhere, or that aren't settings. */
const HIDDEN_PROPS = new Set(["style", "className", "key", "ref", "children"])

/** Answers what an element is: its kind, text, props, place in the tree and component. */
export class ElementReader {
  private readonly workspace: Workspace
  private readonly evaluator: Evaluator
  private readonly types: PropTypes

  /** Reads through `workspace`, following imports with `evaluator`. */
  constructor(workspace: Workspace, evaluator: Evaluator) {
    this.workspace = workspace
    this.evaluator = evaluator
    this.types = new PropTypes(workspace, evaluator)
  }

  /** The component a tag names. Null for host tags such as `div`. */
  component(file: SourceFile, element: t.JSXElement, tag: string): ComponentTarget | null {
    const [root = "", ...rest] = tag.split(".")
    const bound = file.lookup(root, element)
    if (!bound) return null
    if (rest.length || bound.kind === "param") {
      // Animated.View, Stack.Screen, or a component passed in as a prop
      const source = bound.kind === "import" ? bound.source : file.file
      return { key: `${source}#${tag}`, name: tag }
    }
    const place = this.evaluator.bindingPlace(bound, file)
    if (place) return { key: `${place.file.file}#${place.node.start}`, name: tag, file: place.file.file, node: place.node }
    return bound.kind === "import" ? { key: `${bound.source}#${bound.imported}`, name: tag } : { key: `${file.file}#${tag}`, name: tag }
  }

  /** What sort of thing an element is. */
  kind(file: SourceFile, element: t.JSXElement, tag: string): ElementInfo["kind"] {
    const target = this.component(file, element, tag)
    if (target?.node) {
      // const AnimatedPressable = Animated.createAnimatedComponent(Pressable) is still a Pressable
      const made = unwrap(target.node)
      const inner = made.type === "CallExpression" && /^(createAnimatedComponent|withUniwind|styled|cssInterop)$/.test(calleeName(made) ?? "") ? made.arguments[0] : undefined
      return (inner?.type === "Identifier" && KINDS[inner.name]) || "component"
    }
    // import { Text as RNText }
    const bound = file.lookup(tag, element)
    const name = bound?.kind === "import" && bound.imported !== "default" ? bound.imported : (tag.split(".").at(-1) as string)
    const known = KINDS[name]
    if (known) return known
    return tag.startsWith("Animated.") ? "container" : "other"
  }

  /** The text an element shows, and whether it can be typed over. */
  text(file: SourceFile, element: t.JSXElement): TextInfo | undefined {
    const pieces = textPieces(file, element)
    if (!pieces) return undefined
    const value = pieces.map((piece) => piece.value).join("")
    if (pieces.some((piece) => piece.kind !== "hole" && piece.value.trim())) return { value, editable: true }

    // Nothing but computed parts
    const only = element.children.find((child): child is t.JSXExpressionContainer => child.type === "JSXExpressionContainer" && child.expression.type !== "JSXEmptyExpression")
    const expression = only?.expression as Node
    const result = this.evaluator.evaluate(expression, file)
    const reason = result.kind === "unknown" ? result.reason : `It comes from \`${short(file.raw(expression))}\``
    return { value: result.kind === "scalar" && result.value !== null && result.value !== undefined ? String(result.value) : value, editable: false, reason: `${reason}.` }
  }

  /** The element's settings, as written, then the ones its component offers besides. */
  props(file: SourceFile, element: t.JSXElement): PropEntry[] {
    const props: PropEntry[] = []
    for (const attr of element.openingElement.attributes) {
      if (attr.type !== "JSXAttribute") continue
      const name = attr.name.type === "JSXIdentifier" ? attr.name.name : `${attr.name.namespace.name}:${attr.name.name.name}`
      if (HIDDEN_PROPS.has(name)) continue
      if (!attr.value) {
        props.push({ name, raw: "true", value: true, editable: true })
        continue
      }
      const written = attributeValue(attr)
      const plain = written && plainValue(written)
      const choices = typeof plain?.value === "string" ? this.choices(file, element, name) : null
      props.push({ name, raw: written ? file.raw(written) : "", value: plain ? plain.value : null, editable: Boolean(plain), ...(choices ? { choices } : {}) })
    }
    return [...props, ...this.unset(file, element)]
  }

  /** Props an element leaves out, from the type of the app's own component. None when `{...rest}` could be setting them. */
  private unset(file: SourceFile, element: t.JSXElement): PropEntry[] {
    const { attributes } = element.openingElement
    const target = this.component(file, element, tagName(element))
    const component = target && this.functionOf(target)
    const home = target?.file ? this.workspace.source(target.file) : null
    if (!component || !home || attributes.some((attr) => attr.type === "JSXSpreadAttribute")) return []
    return this.types.settings(home, component)
      .filter(({ name }) => !HIDDEN_PROPS.has(name) && name !== "testID" && !attribute(element, name))
      .map(({ name, kind, choices }) => ({ name, raw: "", value: null, editable: true, unset: kind, ...(choices ? { choices } : {}) }))
  }

  /** The elements directly inside an element, looking through fragments, conditions and lists but not into props. */
  children(element: t.JSXElement): t.JSXElement[] {
    const found: t.JSXElement[] = []
    for (const child of element.children) nearestElements(child, found)
    return found
  }

  /** True when an element is drawn once per item of a list. */
  repeated(file: SourceFile, element: t.JSXElement): boolean {
    for (const above of file.ancestors(element)) {
      if (!isFunction(above)) continue
      const user = file.parent(above)
      if (user?.type === "CallExpression" && /^(map|flatMap|from)$/.test(calleeName(user) ?? "")) return true
      const holder = user?.type === "JSXExpressionContainer" ? file.parent(user) : undefined
      if (holder?.type === "JSXAttribute" && holder.name.type === "JSXIdentifier" && /^render(Item|SectionHeader|SectionFooter)$/.test(holder.name.name)) return true
      if (above.type === "FunctionDeclaration") return false
    }
    return false
  }

  /** Whether an element is a drawing or inside one, where only shapes can go. */
  drawing(file: SourceFile, element: t.JSXElement): boolean {
    for (let at: t.JSXElement | undefined = element; at; at = file.enclosingElement(at) ?? undefined) {
      const bound = file.lookup(tagName(at).split(".")[0] ?? "", at)
      if (bound?.kind === "import" && (bound.source === "react-native-svg" || bound.source === "@shopify/react-native-skia")) return true
    }
    return false
  }

  /** Whether an element can be styled at all. Shapes on a canvas, navigators and providers can't, whatever their props say. */
  styleable(file: SourceFile, element: t.JSXElement, tag: string): boolean {
    const [root = "", part] = tag.split(".")
    // const AnimatedCircle = Animated.createAnimatedComponent(Circle)
    const made = part ? null : this.component(file, element, tag)?.node
    const inner = made && unwrap(made).type === "CallExpression" && calleeName(unwrap(made)) === "createAnimatedComponent" ? (unwrap(made) as t.CallExpression).arguments[0] : undefined
    // <SettingsContext value={…}>
    if (made && calleeName(unwrap(made)) === "createContext") return false
    if (inner?.type === "Identifier" && inner.name !== tag && !this.styleable(file, element, inner.name)) return false
    if (/(Provider|Boundary|Effect|Detector|Config|Variables)$/.test(tag) || /^(Fragment|Suspense|Redirect|Slot|Head|StatusBar|FullWindowOverlay)$/.test(root) || (part && (part === "Provider" || /^(Stack|Tabs|NativeTabs|Drawer|Link|React)$/.test(root)))) return false
    // On a Skia shape, `style="stroke"` is something else
    const style = attribute(element, "style")
    if (style?.value?.type === "StringLiteral") return false
    const bound = file.lookup(root, element)
    const source = bound?.kind === "import" ? bound.source : ""
    // Tabs, Stack and the rest lay out whole screens; what they take isn't a style
    if (/^(expo-router|@react-navigation\/)/.test(source) && !(bound?.kind === "import" && bound.imported === "Link")) return false
    return !(source === "react-native-svg" && !/^(Svg|SvgUri|SvgXml)$/.test(bound?.kind === "import" && bound.imported !== "default" ? bound.imported : "Svg")) && !(source === "@shopify/react-native-skia" && root !== "Canvas")
  }

  /** The function behind a component, looking inside `memo(…)` and `forwardRef(…)`. Null for anything else, wrapped library components included. */
  functionOf(target: ComponentTarget): Node | null {
    const file = target.file ? this.workspace.source(target.file) : null
    if (!file || !target.node) return null
    let node = unwrap(target.node)
    for (let depth = 0; node.type === "CallExpression" && depth < 4; depth++) {
      const inner = node.arguments[0]
      if (!inner || /^(createAnimatedComponent|styled|withUniwind|cssInterop)$/.test(calleeName(node) ?? "")) return null
      node = unwrap(inner as Node)
      const bound = node.type === "Identifier" ? file.lookup(node.name, node) : undefined
      const place = bound ? this.evaluator.bindingPlace(bound, file) : null
      if (place) node = unwrap(place.node)
    }
    return isFunction(node) ? node : null
  }

  /** Whether an element's component takes a value for a prop. Null when its type can't be read, as for most props of installed components. */
  takes(file: SourceFile, element: t.JSXElement, name: string, value: string | number | boolean): boolean | null {
    const target = this.component(file, element, tagName(element))
    const component = target && this.functionOf(target)
    const home = target?.file ? this.workspace.source(target.file) : null
    const answer = component && home ? this.types.takes(home, component, name, value) : null
    return answer ?? FIXED_PROPS[name]?.includes(String(value)) ?? null
  }

  /** The words an element's component takes for a prop, when it only takes a few. */
  private choices(file: SourceFile, element: t.JSXElement, name: string): string[] | null {
    const target = this.component(file, element, tagName(element))
    const component = target && this.functionOf(target)
    const home = target?.file ? this.workspace.source(target.file) : null
    return (component && home ? this.types.choices(home, component, name) : null) ?? FIXED_PROPS[name] ?? null
  }

  /** Whether an element's component may not work without a prop. Installed components nobody knows here are assumed to need their children. */
  needs(file: SourceFile, element: t.JSXElement, name: string): boolean {
    const target = this.component(file, element, tagName(element))
    if (target && !target.file) return name === "children" && this.kind(file, element, tagName(element)) === "other"
    const component = target && this.functionOf(target)
    const home = target?.file ? this.workspace.source(target.file) : null
    return Boolean(component && home && this.types.needs(home, component, name))
  }

  /**
   * Whether a component does something with a prop such as `className`. Installed components are assumed to;
   * the project's own are checked, because a style they ignore would change nothing on screen.
   */
  accepts(target: ComponentTarget | null, prop: string): boolean {
    const node = target && this.functionOf(target)
    if (!node || !isFunction(node)) return true
    const home = this.workspace.source(target?.file ?? "")
    if (home && (this.types.has(home, node, prop) === false || (prop === "style" && this.types.animatedOnly(home, node)))) return false
    const param = node.params[0]
    if (!param) return false
    const pattern = param.type === "AssignmentPattern" ? param.left : param
    if (pattern.type !== "ObjectPattern") return true
    const names = pattern.properties.map((property) => (property.type === "ObjectProperty" && property.key.type === "Identifier" ? property.key.name : null))
    if (names.includes(prop)) return true
    // `...rest` only helps when the component's props allow it
    const rest = pattern.properties.some((property) => property.type === "RestElement")
    return rest && prop === "style"
  }
}

/** The elements nearest to a node, itself included. */
export function nearestElements(node: Node, found: t.JSXElement[] = []): t.JSXElement[] {
  if (node.type === "JSXElement") found.push(node)
  else if (node.type === "JSXFragment") for (const child of node.children) nearestElements(child, found)
  else if (node.type === "JSXExpressionContainer") nearestElements(node.expression, found)
  else if (node.type === "ConditionalExpression") [node.consequent, node.alternate].forEach((branch) => nearestElements(branch, found))
  else if (node.type === "LogicalExpression") [node.left, node.right].forEach((side) => nearestElements(side, found))
  else if (node.type === "CallExpression" || node.type === "OptionalCallExpression") {
    if (node.callee.type === "MemberExpression") nearestElements(node.callee.object, found)
    for (const argument of node.arguments) nearestElements(argument, found)
  } else if (node.type === "ArrowFunctionExpression" || node.type === "FunctionExpression") nearestElements(node.body, found)
  else if (node.type === "BlockStatement") for (const statement of node.body) nearestElements(statement, found)
  else if (node.type === "ReturnStatement" && node.argument) nearestElements(node.argument, found)
  else if (node.type === "IfStatement") [node.consequent, node.alternate].forEach((branch) => branch && nearestElements(branch, found))
  else if (node.type === "ArrayExpression") for (const element of node.elements) element && nearestElements(element, found)
  else if (node.type === "TSAsExpression" || node.type === "TSNonNullExpression" || node.type === "ParenthesizedExpression") nearestElements(node.expression, found)
  return found
}

/** The value of a literal, negative numbers included. Null when it is anything else. */
export function plainValue(node: Node): { value: string | number | boolean } | null {
  const at = unwrap(node)
  if (at.type === "StringLiteral" || at.type === "NumericLiteral" || at.type === "BooleanLiteral") return { value: at.value }
  if (at.type === "UnaryExpression" && at.operator === "-" && at.argument.type === "NumericLiteral") return { value: -at.argument.value }
  if (at.type === "TemplateLiteral" && !at.expressions.length) return { value: at.quasis[0]?.value.cooked ?? "" }
  return null
}
