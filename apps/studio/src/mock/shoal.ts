import type { Screen, ScreenLink, Section } from "@splay/protocol"

import { e, h, t, type FileDef, type Model, type Node, type Styles, type TokenDef } from "./model"

/** "Shoal", a sea-swimming app: the project the studio works on before a real server is connected. */

const tokens: TokenDef[] = [
  { name: "colors.sea", group: "color", value: "#0B5E78", dark: "#7CD3DE" },
  { name: "colors.coral", group: "color", value: "#FF5F42", dark: "#FF7A5F" },
  { name: "colors.sun", group: "color", value: "#FFC53D", dark: "#FFD063" },
  { name: "colors.foam", group: "color", value: "#DCF1EF", dark: "#17363F" },
  { name: "colors.sand", group: "color", value: "#FFF1D9", dark: "#332A1B" },
  { name: "colors.ink", group: "color", value: "#0C2A35", dark: "#EAF6F6" },
  { name: "colors.muted", group: "color", value: "#56727B", dark: "#8FB0B7" },
  { name: "colors.page", group: "color", value: "#F6FBFA", dark: "#081A21" },
  { name: "colors.card", group: "color", value: "#FFFFFF", dark: "#10272F" },
  { name: "colors.line", group: "color", value: "#DBE8E8", dark: "#1F3C45" },
  { name: "colors.onSea", group: "color", value: "#FFFFFF", dark: "#062028" },
  { name: "space.xs", group: "space", value: 4 }, { name: "space.sm", group: "space", value: 8 }, { name: "space.md", group: "space", value: 12 },
  { name: "space.lg", group: "space", value: 16 }, { name: "space.xl", group: "space", value: 24 }, { name: "space.xxl", group: "space", value: 32 },
  { name: "radius.sm", group: "radius", value: 10 }, { name: "radius.md", group: "radius", value: 16 }, { name: "radius.lg", group: "radius", value: 24 }, { name: "radius.full", group: "radius", value: 999 },
  { name: "type.title", group: "type", value: 32 }, { name: "type.heading", group: "type", value: 19 }, { name: "type.body", group: "type", value: 15 }, { name: "type.small", group: "type", value: 13 },
  { name: "shadow.card", group: "shadow", value: "0 6px 20px rgba(9, 50, 66, 0.10)" },
]

const text = {
  title: { fontSize: t("type.title"), fontWeight: "800", letterSpacing: -1, lineHeight: 36, color: t("colors.ink") },
  heading: { fontSize: t("type.heading"), fontWeight: "700", letterSpacing: -0.3, color: t("colors.ink") },
  body: { fontSize: t("type.body"), lineHeight: 22, color: t("colors.ink") },
  small: { fontSize: t("type.small"), color: t("colors.muted") },
} satisfies Styles

const page: Styles = {
  screen: { flex: 1, backgroundColor: t("colors.page") },
  content: { paddingHorizontal: 24, paddingTop: 64, paddingBottom: 120, gap: t("space.xl") },
}

const topBar = (title: string, action?: string): Node =>
  h("View", "bar", h("Link", "round", { props: { href: "back" } }, h("Icon", "", { props: { name: "back", size: 20, color: t("colors.ink") } })), h("Text", "barTitle", title),
    action ? h("Pressable", "round", h("Icon", "", { props: { name: action, size: 20, color: t("colors.ink") } })) : h("View", "round"))
const barStyles: Styles = {
  bar: { flexDirection: "row", alignItems: "center", justifyContent: "space-between" },
  round: { width: 40, height: 40, borderRadius: t("radius.full"), alignItems: "center", justifyContent: "center" },
  barTitle: { fontSize: t("type.body"), fontWeight: "700", color: t("colors.ink") },
}
const buttonStyles: Styles = {
  button: { backgroundColor: t("colors.sea"), borderRadius: t("radius.full"), paddingVertical: 17, paddingHorizontal: t("space.xl"), alignItems: "center" },
  buttonText: { fontSize: 16, fontWeight: "700", color: t("colors.onSea") },
}

const file = (path: string, name: string, styles: Styles, root: Node): FileDef => ({ path, name, styles, root })

const files: FileDef[] = [
  file("app/(tabs)/index.tsx", "Today", { ...page, title: text.title, heading: text.heading, small: text.small,
    header: { gap: t("space.xs") },
    hero: { backgroundColor: t("colors.card"), borderRadius: t("radius.lg"), padding: t("space.sm"), boxShadow: t("shadow.card") },
    picture: { height: 196, borderRadius: 18, overflow: "hidden" },
    heroText: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", padding: t("space.md") },
    heroName: { fontSize: 21, fontWeight: "800", letterSpacing: -0.5, color: t("colors.ink") },
    go: { backgroundColor: t("colors.coral"), borderRadius: t("radius.full"), paddingVertical: 11, paddingHorizontal: 18 },
    goText: { fontSize: 15, fontWeight: "700", color: "#FFFFFF" },
    readings: { flexDirection: "row", gap: t("space.md") },
    list: { gap: t("space.md") },
  }, h("ScrollView", "screen",
    h("View", "content",
      h("View", "header", h("Text", "small", "Wednesday 23 December"), h("Text", "title", "The water is good until 9:40")),
      h("Link", "hero", { props: { href: "/spot/{today.id}" } },
        h("View", "picture", h("Scene", "", { props: { kind: "{today.scene}" } })),
        h("View", "heroText", h("View", "", { inline: { gap: 2 } }, h("Text", "heroName", "{today.name}"), h("Text", "small", "{today.away} away, {today.mood}")),
          h("View", "go", h("Text", "goText", "Swim here")))),
      h("View", "readings", h("Reading", "", { each: { list: "readings", as: "reading" }, props: { icon: "{reading.icon}", value: "{reading.value}", label: "{reading.label}", tint: "{reading.tint}" } })),
      h("View", "list", h("Text", "heading", "Going this morning"),
        h("CrewRow", "", { each: { list: "going", as: "person" }, props: { name: "{person.name}", note: "{person.note}", tint: "{person.tint}" } }))))),

  file("app/(tabs)/spots.tsx", "Spots", { ...page, title: text.title,
    search: { flexDirection: "row", alignItems: "center", gap: t("space.sm"), backgroundColor: t("colors.card"), borderRadius: t("radius.md"), borderWidth: 1, borderColor: t("colors.line"), paddingHorizontal: t("space.lg"), height: 50 },
    searchText: { fontSize: t("type.body"), color: t("colors.muted") }, list: { gap: t("space.lg") },
  }, h("ScrollView", "screen", h("View", "content", h("Text", "title", "Spots"),
    h("View", "search", h("Icon", "", { props: { name: "search", size: 19, color: t("colors.muted") } }), h("Text", "searchText", "A beach, a bay, a pool")),
    h("View", "list", h("SpotCard", "", { each: { list: "spots", as: "spot" }, props: { id: "{spot.id}", name: "{spot.name}", scene: "{spot.scene}", temp: "{spot.temp}", mood: "{spot.mood}" } }))))),

  file("app/spot/[id].tsx", "Spot", { screen: page.screen!, ...buttonStyles, small: text.small, heading: text.heading, body: text.body,
    cover: { height: 330, overflow: "hidden" },
    sheet: { marginTop: -28, borderTopLeftRadius: 28, borderTopRightRadius: 28, backgroundColor: t("colors.page"), padding: t("space.xl"), gap: 22 },
    name: { fontSize: 34, fontWeight: "800", letterSpacing: -1.2, color: t("colors.ink") },
    warning: { flexDirection: "row", gap: t("space.md"), backgroundColor: t("colors.sand"), borderRadius: t("radius.md"), padding: t("space.lg"), alignItems: "center" },
    warningText: { flex: 1, fontSize: t("type.body"), fontWeight: "600", lineHeight: 21, color: t("colors.ink") },
    readings: { flexDirection: "row", gap: t("space.md") },
    tide: { backgroundColor: t("colors.foam"), borderRadius: t("radius.lg"), paddingTop: t("space.lg"), overflow: "hidden", gap: t("space.md") },
    tideRow: { flexDirection: "row", justifyContent: "space-between", paddingHorizontal: t("space.lg") }, curve: { height: 84 },
  }, h("ScrollView", "screen", h("View", "cover", h("Scene", "", { props: { kind: "{spot.scene}" } })),
    h("View", "sheet", h("View", "", { inline: { gap: 4 } }, h("Text", "name", "{spot.name}"), h("Text", "small", "{spot.away} away, {spot.mood}")),
      h("View", "warning", { when: "spot.rough" }, h("Icon", "", { props: { name: "flag", size: 22, color: t("colors.coral") } }), h("Text", "warningText", "Too rough today. The swell drops after Friday.")),
      h("View", "readings", h("Reading", "", { each: { list: "spot.readings", as: "reading" }, props: { icon: "{reading.icon}", value: "{reading.value}", label: "{reading.label}", tint: "{reading.tint}" } })),
      h("Link", "tide", { props: { href: "/spot/{spot.id}/tides" } }, h("View", "tideRow", h("Text", "heading", "Tide"), h("Text", "small", "High at {spot.high}")), h("View", "curve", h("TideCurve", "", { props: { color: t("colors.sea") } }))),
      h("Text", "body", "{spot.about}"),
      h("Link", "button", { props: { href: "/swim/new" } }, h("Text", "buttonText", "Log a swim here"))))),

  file("app/spot/[id]/tides.tsx", "Tides", { heading: text.heading, small: text.small, title: { ...text.title, fontSize: 28 },
    sheet: { flex: 1, backgroundColor: t("colors.card"), padding: t("space.xl"), paddingTop: t("space.md"), gap: t("space.xl") },
    grab: { width: 40, height: 5, borderRadius: t("radius.full"), backgroundColor: t("colors.line"), alignSelf: "center" },
    curve: { height: 150, marginHorizontal: -24 }, list: { gap: 0 },
    row: { flexDirection: "row", justifyContent: "space-between", alignItems: "center", paddingVertical: t("space.lg"), borderBottomWidth: 1, borderBottomColor: t("colors.line") },
    time: { fontSize: 22, fontWeight: "700", letterSpacing: -0.5, color: t("colors.ink") },
  }, h("View", "sheet", h("View", "grab"), h("View", "", { inline: { gap: 4 } }, h("Text", "title", "Best two hours before high"), h("Text", "small", "{spot.name}, today")),
    h("View", "curve", h("TideCurve", "", { props: { color: t("colors.sea") } })),
    h("View", "list", h("View", "row", { each: { list: "tides", as: "tide" } }, h("Text", "time", "{tide.time}"), h("Text", "small", "{tide.kind}, {tide.height}"))))),

  file("app/(tabs)/log.tsx", "Log", { ...page, title: text.title, heading: text.heading, small: text.small,
    total: { backgroundColor: t("colors.sea"), borderRadius: t("radius.lg"), padding: t("space.xl"), gap: t("space.lg") },
    big: { fontSize: 56, fontWeight: "800", letterSpacing: -3, lineHeight: 58, color: t("colors.onSea") }, onSea: { fontSize: t("type.body"), color: t("colors.onSea"), opacity: 0.8 },
    weeks: { flexDirection: "row", alignItems: "flex-end", gap: 6, height: 64 },
    week: { flex: 1, borderRadius: 5, backgroundColor: t("colors.sun"), height: e("week.metres / best * 64", "The height comes from each week's distance, so it is worked out while the app runs.") },
    list: { gap: t("space.md") },
    swim: { flexDirection: "row", alignItems: "center", gap: 14, backgroundColor: t("colors.card"), borderRadius: t("radius.md"), padding: t("space.md"), borderWidth: 1, borderColor: t("colors.line") },
    thumb: { width: 60, height: 60, borderRadius: t("radius.sm"), overflow: "hidden" }, swimName: { fontSize: 16, fontWeight: "700", color: t("colors.ink") },
  }, h("ScrollView", "screen", h("View", "content", h("Text", "title", "Your log"),
    h("View", "total", h("View", "", h("Text", "big", "{log.km} km"), h("Text", "onSea", "swum since October")), h("View", "weeks", h("View", "week", { each: { list: "weeks", as: "week" } }))),
    h("View", "list", h("Text", "heading", "Swims"),
      h("Link", "swim", { each: { list: "swims", as: "swim" }, props: { href: "/swim/{swim.id}" } }, h("View", "thumb", h("Scene", "", { props: { kind: "{swim.scene}" } })),
        h("View", "", { inline: { flex: 1, gap: 3 } }, h("Text", "swimName", "{swim.name}"), h("Text", "small", "{swim.when}")), h("Text", "swimName", "{swim.distance}")))))),

  file("app/swim/[id].tsx", "Swim", { ...page, ...barStyles, heading: text.heading, small: text.small, body: text.body,
    map: { height: 300, borderRadius: t("radius.lg"), overflow: "hidden" }, big: { fontSize: 60, fontWeight: "800", letterSpacing: -3.5, lineHeight: 62, color: t("colors.ink") },
    pair: { flexDirection: "row", gap: t("space.md") }, note: { backgroundColor: t("colors.sand"), borderRadius: t("radius.md"), padding: t("space.lg") },
  }, h("ScrollView", "screen", h("View", "content", topBar("Saturday", "heart"), h("View", "map", h("Scene", "", { props: { kind: "shoal" } })),
    h("View", "", h("Text", "big", "{swim.distance}"), h("Text", "small", "{swim.name}, {swim.when}")),
    h("View", "pair", h("Reading", "", { each: { list: "readings", as: "reading" }, props: { icon: "{reading.icon}", value: "{reading.value}", label: "{reading.label}", tint: "{reading.tint}" } })),
    h("View", "note", h("Text", "body", "Flat all the way to the buoy. Saw a ray on the turn."))))),

  file("app/swim/new.tsx", "NewSwim", { ...page, ...barStyles, ...buttonStyles, title: text.title, small: text.small, label: { fontSize: 15, fontWeight: "700", color: t("colors.ink") },
    distance: { alignItems: "center", backgroundColor: t("colors.foam"), borderRadius: t("radius.lg"), paddingVertical: 34, gap: t("space.xs") }, big: { fontSize: 72, fontWeight: "800", letterSpacing: -4, lineHeight: 76, color: t("colors.sea") },
    field: { gap: t("space.sm") }, input: { height: 54, borderRadius: t("radius.md"), borderWidth: 1, borderColor: t("colors.line"), backgroundColor: t("colors.card"), paddingHorizontal: t("space.lg"), justifyContent: "center" }, inputText: { fontSize: 16, color: t("colors.ink") },
    moods: { flexDirection: "row", gap: t("space.sm") }, mood: { flex: 1, alignItems: "center", paddingVertical: 14, borderRadius: t("radius.md"), backgroundColor: t("colors.card"), borderWidth: 1, borderColor: t("colors.line") },
  }, h("ScrollView", "screen", h("View", "content", topBar("Log a swim"), h("View", "distance", h("Text", "big", "1.2"), h("Text", "small", "kilometres")),
    h("View", "field", h("Text", "label", "Where"), h("View", "input", h("Text", "inputText", "Clovelly"))),
    h("View", "field", h("Text", "label", "How was it?"), h("View", "moods", h("View", "mood", { each: { list: "moods", as: "mood" } }, h("Text", "label", "{mood}")))),
    h("Link", "button", { props: { href: "/log" } }, h("Text", "buttonText", "Save swim"))))),

  file("app/(tabs)/crew.tsx", "Crew", { ...page, title: text.title, heading: text.heading, small: text.small,
    meet: { backgroundColor: t("colors.sun"), borderRadius: t("radius.lg"), padding: 22, gap: t("space.lg") }, meetTitle: { fontSize: 26, fontWeight: "800", letterSpacing: -0.8, lineHeight: 29, color: "#0C2A35" }, meetText: { fontSize: 15, fontWeight: "600", color: "#0C2A35" }, list: { gap: t("space.md") },
  }, h("ScrollView", "screen", h("View", "content", h("Text", "title", "Crew"),
    h("Link", "meet", { props: { href: "/meet/dawn" } }, h("Text", "meetTitle", "First light swim, Saturday 6:15"), h("Text", "meetText", "Bronte pool steps. 14 going.")),
    h("View", "list", h("Text", "heading", "In the water this week"), h("CrewRow", "", { each: { list: "crew", as: "person" }, props: { name: "{person.name}", note: "{person.note}", tint: "{person.tint}" } }))))),

  file("app/meet/[id].tsx", "Meet", { ...page, ...barStyles, ...buttonStyles, title: { ...text.title, fontSize: 36, lineHeight: 40 }, body: text.body, heading: text.heading, small: text.small,
    picture: { height: 220, borderRadius: t("radius.lg"), overflow: "hidden" }, list: { gap: t("space.md") },
  }, h("ScrollView", "screen", h("View", "content", topBar("Meet"), h("View", "picture", h("Scene", "", { props: { kind: "pool" } })), h("Text", "title", "First light swim"),
    h("Text", "body", "Meet on the steps at 6:15. We go out as one group, stay inside the buoys, and there is tea after."), h("Link", "button", { props: { href: "/crew" } }, h("Text", "buttonText", "I'm in")),
    h("View", "list", h("CrewRow", "", { each: { list: "going", as: "person" }, props: { name: "{person.name}", note: "{person.note}", tint: "{person.tint}" } }))))),

  file("app/(tabs)/you.tsx", "You", { ...page, title: text.title, heading: text.heading, small: text.small, header: { flexDirection: "row", justifyContent: "space-between", alignItems: "center" }, round: barStyles.round!,
    badges: { flexDirection: "row", flexWrap: "wrap", gap: t("space.md") }, badge: { width: 104, height: 128, borderRadius: t("radius.md"), padding: t("space.md"), justifyContent: "space-between" }, badgeText: { fontSize: 14, fontWeight: "700", lineHeight: 17, color: "#0C2A35" },
    goal: { backgroundColor: t("colors.card"), borderRadius: t("radius.lg"), padding: 20, gap: t("space.md"), borderWidth: 1, borderColor: t("colors.line") }, track: { height: 12, borderRadius: t("radius.full"), backgroundColor: t("colors.foam"), overflow: "hidden" }, fill: { width: "68%", height: 12, borderRadius: t("radius.full"), backgroundColor: t("colors.coral") },
  }, h("ScrollView", "screen", h("View", "content", h("View", "header", h("Text", "title", "Noor"), h("Link", "round", { props: { href: "/settings" } }, h("Icon", "", { props: { name: "gear", size: 22, color: t("colors.ink") } }))),
    h("View", "goal", h("Text", "heading", "34 of 50 swims this season"), h("View", "track", h("View", "fill")), h("Text", "small", "16 to go before the end of March")),
    h("View", "", { inline: { gap: 14 } }, h("Text", "heading", "Badges"), h("View", "badges", ...[["check", "Ten in a row"], ["sun", "First light"], ["drop", "Under 15°"], ["swell", "Two km"], ["pin", "Every spot"], ["crew", "Good crew"]].map(([name, words], i) => h("View", "badge", { inline: { backgroundColor: ["#FFC53D", "#FF9D7E", "#BFE3EA", "#BFEDE6", "#C9C2F0", "#F6C6CF"][i]! } }, h("Icon", "", { props: { name: name!, size: 26, color: "#0C2A35" } }), h("Text", "badgeText", words!)))))))),

  file("app/settings.tsx", "Settings", { ...page, ...barStyles, group: { backgroundColor: t("colors.card"), borderRadius: t("radius.md"), borderWidth: 1, borderColor: t("colors.line"), overflow: "hidden" },
    row: { flexDirection: "row", alignItems: "center", gap: 14, padding: t("space.lg"), borderBottomWidth: 1, borderBottomColor: t("colors.line") }, rowText: { flex: 1, fontSize: 16, color: t("colors.ink") }, value: { fontSize: 15, color: t("colors.muted") },
  }, h("ScrollView", "screen", h("View", "content", topBar("Settings"), h("View", "group", ...[["pin", "Home beach", "Clovelly"], ["clock", "Morning report", "6:00"], ["swell", "Swell limit", "1.5 m"], ["drop", "Units", "Metric"], ["crew", "Who sees my swims", "Crew"]].map(([name, words, value]) => h("View", "row", h("Icon", "", { props: { name: name!, size: 21, color: t("colors.sea") } }), h("Text", "rowText", words!), h("Text", "value", value!))))))),

  file("app/(welcome)/welcome.tsx", "Welcome", { ...buttonStyles, screen: { flex: 1, backgroundColor: "#0B5E78" }, picture: { flex: 1 }, panel: { padding: 28, paddingBottom: 44, gap: 20, backgroundColor: "#0B5E78" }, title: { fontSize: 46, fontWeight: "800", letterSpacing: -2, lineHeight: 47, color: "#FFFFFF" }, body: { fontSize: 17, lineHeight: 24, color: "#CDE9EC" }, start: { backgroundColor: t("colors.sun"), borderRadius: t("radius.full"), paddingVertical: 18, alignItems: "center" }, startText: { fontSize: 17, fontWeight: "700", color: "#0C2A35" },
  }, h("View", "screen", h("View", "picture", h("Scene", "", { props: { kind: "shoal" } })), h("View", "panel", h("Text", "title", "Never swim alone"), h("Text", "body", "Know the water before you get in, and who else is going."), h("Link", "start", { props: { href: "/welcome/level" } }, h("Text", "startText", "Get started"))))),

  file("app/(welcome)/level.tsx", "Level", { ...page, ...buttonStyles, title: { ...text.title, fontSize: 36, lineHeight: 40 }, small: text.small, list: { gap: t("space.md") },
    level: { flexDirection: "row", alignItems: "center", gap: t("space.lg"), padding: t("space.md"), borderRadius: 20, backgroundColor: t("colors.card"), borderWidth: 1, borderColor: t("colors.line") }, picture: { width: 84, height: 84, borderRadius: 14, overflow: "hidden" }, name: { fontSize: 18, fontWeight: "700", color: t("colors.ink") },
  }, h("ScrollView", "screen", h("View", "content", h("Text", "title", "How far do you usually go?"), h("View", "list", h("View", "level", { each: { list: "levels", as: "level" } }, h("View", "picture", h("Scene", "", { props: { kind: "{level.scene}" } })), h("View", "", { inline: { flex: 1, gap: 4 } }, h("Text", "name", "{level.name}"), h("Text", "small", "{level.note}")))), h("Link", "button", { props: { href: "/" } }, h("Text", "buttonText", "Continue"))))),

  file("components/SpotCard.tsx", "SpotCard", { heading: text.heading, small: text.small, card: { backgroundColor: t("colors.card"), borderRadius: t("radius.lg"), overflow: "hidden", boxShadow: t("shadow.card") }, picture: { height: 148 }, row: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", padding: t("space.lg") }, temp: { fontSize: 26, fontWeight: "800", letterSpacing: -1, color: t("colors.sea") } },
    h("Link", "card", { props: { href: "/spot/{props.id}" } }, h("View", "picture", h("Scene", "", { props: { kind: "{props.scene}" } })), h("View", "row", h("View", "", { inline: { gap: 2 } }, h("Text", "heading", "{props.name}"), h("Text", "small", "{props.mood}")), h("Text", "temp", "{props.temp}°")))),
  file("components/Reading.tsx", "Reading", { box: { flex: 1, backgroundColor: t("colors.foam"), borderRadius: t("radius.md"), padding: 14, gap: t("space.sm") }, value: { fontSize: 20, fontWeight: "800", letterSpacing: -0.6, color: t("colors.ink") }, label: { fontSize: t("type.small"), color: t("colors.muted") } },
    h("View", "box", h("Icon", "", { props: { name: "{props.icon}", size: 20, color: t("colors.sea") } }), h("View", "", h("Text", "value", "{props.value}"), h("Text", "label", "{props.label}")))),
  file("components/CrewRow.tsx", "CrewRow", { row: { flexDirection: "row", alignItems: "center", gap: 14 }, avatar: { width: 46, height: 46, borderRadius: t("radius.full"), alignItems: "center", justifyContent: "center", backgroundColor: e("props.tint", "Each person brings their own colour from the data.") }, initial: { fontSize: 18, fontWeight: "800", color: "#0C2A35" }, name: { fontSize: 16, fontWeight: "700", color: t("colors.ink") }, small: text.small },
    h("View", "row", h("View", "avatar", h("Text", "initial", "{props.name[0]}")), h("View", "", { inline: { flex: 1, gap: 2 } }, h("Text", "name", "{props.name}"), h("Text", "small", "{props.note}")))),
  file("components/TabBar.tsx", "TabBar", { bar: { position: "absolute", left: 0, right: 0, bottom: 0, height: 86, paddingTop: 12, paddingHorizontal: 14, flexDirection: "row", backgroundColor: t("colors.card"), borderTopWidth: 1, borderTopColor: t("colors.line") }, tab: { flex: 1, alignItems: "center", gap: 4 }, label: { fontSize: 11, fontWeight: "600", color: e("active ? colors.coral : colors.muted", "It changes with the tab you are on.") } },
    h("View", "bar", h("Link", "tab", { each: { list: "tabs", as: "tab" }, props: { href: "{tab.path}" } }, h("Icon", "", { props: { name: "{tab.icon}", size: 23, color: "{tab.tint}" } }), h("Text", "label", "{tab.name}")))),
]

export const createModel = (): Model => ({ files: Object.fromEntries(files.map(f => [f.path, structuredClone(f)])), tokens: structuredClone(tokens) })

// ───────────────────────────── Routes ─────────────────────────────

export const sections: Section[] = [
  { id: "today", name: "Today", hue: 0 }, { id: "spots", name: "Spots", hue: 3 }, { id: "log", name: "Log", hue: 1 },
  { id: "crew", name: "Crew", hue: 5 }, { id: "you", name: "You", hue: 2 }, { id: "welcome", name: "Welcome", hue: 4 },
]

const screen = (id: string, title: string, path: string, section: string, presentation: Screen["presentation"] = "stack", params: Screen["params"] = []): Screen =>
  ({ id, title, file: path, section, presentation, params, path: params.reduce((p, x) => p.replace(`[${x.name}]`, x.example), id) })
const spotId = [{ name: "id", example: "clovelly", guessed: true }]

export const screens: Screen[] = [
  screen("/", "Today", "app/(tabs)/index.tsx", "today", "tab"),
  screen("/spots", "Spots", "app/(tabs)/spots.tsx", "spots", "tab"), screen("/spot/[id]", "Spot", "app/spot/[id].tsx", "spots", "stack", spotId), screen("/spot/[id]/tides", "Tides", "app/spot/[id]/tides.tsx", "spots", "sheet", spotId),
  screen("/log", "Log", "app/(tabs)/log.tsx", "log", "tab"), screen("/swim/[id]", "Swim", "app/swim/[id].tsx", "log", "stack", [{ name: "id", example: "saturday", guessed: true }]), screen("/swim/new", "New swim", "app/swim/new.tsx", "log", "modal"),
  screen("/crew", "Crew", "app/(tabs)/crew.tsx", "crew", "tab"), screen("/meet/[id]", "Meet", "app/meet/[id].tsx", "crew", "stack", [{ name: "id", example: "dawn", guessed: true }]),
  screen("/you", "You", "app/(tabs)/you.tsx", "you", "tab"), screen("/settings", "Settings", "app/settings.tsx", "you"),
  screen("/welcome", "Welcome", "app/(welcome)/welcome.tsx", "welcome"), screen("/welcome/level", "Level", "app/(welcome)/level.tsx", "welcome"),
]

export const links: ScreenLink[] = [
  { from: "/", to: "/spot/[id]" }, { from: "/spots", to: "/spot/[id]" }, { from: "/spot/[id]", to: "/spot/[id]/tides" }, { from: "/spot/[id]", to: "/swim/new" }, { from: "/log", to: "/swim/[id]" },
  { from: "/crew", to: "/meet/[id]" }, { from: "/you", to: "/settings" }, { from: "/welcome", to: "/welcome/level" }, { from: "/welcome/level", to: "/" },
]

// ───────────────────────────── Data the screens show ─────────────────────────────

const reading = (icon: string, value: string, label: string) => ({ icon, value, label })
const calm = [reading("drop", "19.4°", "Water"), reading("swell", "0.5 m", "Swell"), reading("wind", "8 kn", "Offshore")]
const rough = [reading("drop", "17.8°", "Water"), reading("swell", "2.6 m", "Swell"), reading("wind", "24 kn", "Onshore")]
const spot = (id: string, name: string, kind: string, away: string, temp: string, mood: string, extra: object = {}) =>
  ({ id, name, scene: kind, away, temp, mood, high: "8:52", readings: calm, rough: false, about: "Sheltered on three sides, with steps on the north side and a line of buoys at 200 metres.", ...extra })

const spots = [
  spot("clovelly", "Clovelly", "cove", "1.2 km", "19", "calm and clear"), spot("gordons", "Gordons Bay", "point", "2.0 km", "19", "light chop"),
  spot("bronte", "Bronte pool", "pool", "3.1 km", "20", "flat"), spot("hornby", "Hornby light", "light", "9.4 km", "18", "calm, some current"),
  spot("wylies", "Wylies", "storm", "2.6 km", "17", "too rough", { readings: rough, rough: true }), spot("malabar", "Malabar at night", "night", "8.0 km", "18", "still"),
]
const people = [
  { name: "Ines Moreau", note: "In at 6:40, 1.5 km loop", tint: "#FF9D7E" }, { name: "Tomasz Lind", note: "Bringing the tow float", tint: "#BFEDE6" },
  { name: "Priya Raman", note: "First swim of the season", tint: "#FFC53D" }, { name: "Joel Akana", note: "Out past the buoy, twice", tint: "#C9C2F0" }, { name: "Mei Tan", note: "3 swims, 4.1 km", tint: "#BFE3EA" },
]
const swims = [
  { id: "saturday", name: "Clovelly", when: "Saturday, 7:05", distance: "1.6 km", scene: "cove" }, { id: "thursday", name: "Bronte pool", when: "Thursday, 6:20", distance: "0.9 km", scene: "pool" },
  { id: "monday", name: "Gordons Bay", when: "Monday, 17:40", distance: "2.2 km", scene: "point" }, { id: "sunday", name: "Hornby light", when: "14 December", distance: "1.1 km", scene: "light" },
]
const tabs = [["/", "Today", "sun"], ["/spots", "Spots", "pin"], ["/log", "Log", "book"], ["/crew", "Crew", "crew"], ["/you", "You", "you"]]

export const dataFor = (path: string): Record<string, unknown> => {
  const id = path.split("/")[2]
  return {
    today: spots[0], spots, spot: spots.find(s => s.id === id) ?? { ...spots[0], name: id ?? "Clovelly" }, readings: calm, going: people.slice(0, 3), crew: people,
    log: { km: "48.6" }, best: 9, weeks: [3.1, 4.4, 2.2, 5.8, 6.1, 3.9, 7.4, 5.2, 9, 8.1].map(metres => ({ metres })), swims, swim: swims.find(s => s.id === id) ?? swims[0],
    moods: ["Flat", "Lively", "Wild"], tides: [{ time: "2:41", kind: "Low", height: "0.3 m" }, { time: "8:52", kind: "High", height: "1.7 m" }, { time: "15:08", kind: "Low", height: "0.5 m" }, { time: "21:03", kind: "High", height: "1.4 m" }],
    levels: [{ name: "To the buoy", note: "Up to 400 metres", scene: "cove" }, { name: "Round the point", note: "One or two kilometres", scene: "point" }, { name: "Down the coast", note: "Three and more", scene: "light" }],
    tabs: tabs.map(([to, name, icon]) => ({ path: to, name, icon, active: to === path })), showTabs: tabs.some(([to]) => to === path),
  }
}
