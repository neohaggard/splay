/** The drawings inside the sample app: sea scenes, icons and a tide curve, as SVG text. */

const wave = (y: number, amp: number, len: number, phase: number, fill: string) => {
  let d = `M-20 ${y}`
  for (let x = -20 + phase; x < 420; x += len) d += ` q${len / 4} ${-amp} ${len / 2} 0 t${len / 2} 0`
  return `<path d="${d} V320 H-20Z" fill="${fill}"/>`
}

const cap = (x: number, y: number, fill: string, s = 1) =>
  `<g transform="translate(${x} ${y}) scale(${s})"><path d="M-22 7q11-5 22 0t22 0" stroke="#fff" stroke-opacity=".7" stroke-width="3" fill="none" stroke-linecap="round"/><path d="M-8 4a8 8 0 0116 0z" fill="${fill}"/></g>`

const SCENES: Record<string, string> = {
  cove:
    `<rect width="400" height="300" fill="#FFD9A8"/><circle cx="292" cy="92" r="40" fill="#FF6B4A"/>` +
    `<path d="M0 150C40 96 82 92 128 118c30 16 52 14 74 44H0z" fill="#1F5B57"/><path d="M400 128c-46-8-70 18-104 44h104z" fill="#2B7A6B"/>` +
    wave(160, 5, 90, 0, "#2FA7A8") + wave(196, 7, 110, -40, "#12848F") + wave(238, 8, 130, -20, "#0A5F73") +
    cap(150, 214, "#FFC53D") + cap(196, 226, "#FF6B4A", 0.9) + cap(262, 208, "#fff", 0.8),
  point:
    `<rect width="400" height="300" fill="#BFE3EA"/><circle cx="96" cy="86" r="34" fill="#FFF3C9"/>` +
    `<path d="M400 60c-66 4-96 34-128 62-26 22-52 26-84 44h212z" fill="#C4683F"/><path d="M400 96c-52 6-80 34-112 70h112z" fill="#9C4A2C"/>` +
    wave(162, 6, 100, -30, "#3BB3C4") + wave(200, 8, 120, 0, "#1B8AA6") + wave(244, 9, 140, -60, "#0F6586") +
    cap(120, 220, "#FF6B4A") + cap(300, 236, "#FFC53D", 0.9),
  light:
    `<rect width="400" height="300" fill="#F6C6CF"/><path d="M60 0h70l-30 300h-10z" fill="#fff" opacity=".18"/>` +
    `<path d="M0 170c60-34 130-40 190 0z" fill="#59436B"/><path d="M86 150l8-78h24l8 78z" fill="#fff"/><path d="M90 116h32l2 18H88z" fill="#E8523A"/><path d="M92 72h28l-4-16h-20z" fill="#E8523A"/>` +
    wave(166, 5, 80, 0, "#8D7FC2") + wave(202, 7, 110, -50, "#6459A6") + wave(244, 8, 130, 0, "#433A82") + cap(250, 226, "#FFC53D"),
  pool:
    `<rect width="400" height="300" fill="#F7E7C6"/><path d="M0 84h400v220H0z" fill="#D9A35F"/><path d="M36 116h328l30 140H6z" fill="#2CB5B0"/><path d="M60 116h20L52 256H26zM170 116h18l-6 140h-24zM280 116h18l28 140h-26z" fill="#7BDAD0"/>` +
    `<path d="M0 0h400v64c-70 22-130-16-200 4S70 78 0 60z" fill="#1E7F9C"/>` + cap(122, 196, "#FF6B4A", 1.1) + cap(262, 164, "#fff", 0.9),
  night:
    `<rect width="400" height="300" fill="#16254A"/><circle cx="290" cy="82" r="30" fill="#F7E9C4"/><circle cx="278" cy="76" r="28" fill="#16254A"/>` +
    `<path d="M0 160c70-46 120-50 210 4z" fill="#0B1530"/>` + wave(162, 5, 90, 0, "#27508A") + wave(198, 7, 110, -30, "#1B3C70") + wave(242, 8, 130, 0, "#122A55") + cap(180, 220, "#FFC53D"),
  storm:
    `<rect width="400" height="300" fill="#8FA3A8"/><path d="M-10 60q60-50 130-14 70-46 130 6 80-34 160 12v-90H-10z" fill="#5F757C"/><path d="M0 140c50-40 100-40 160 10z" fill="#2E4448"/>` +
    wave(150, 16, 100, 0, "#4F7E86") + wave(190, 20, 130, -40, "#2F616C") + wave(238, 22, 150, -10, "#1B4753"),
}

/** Swimmers seen from above, all heading one way: the app's own poster. */
const shoal = () => {
  const colours = ["#FF6B4A", "#FFC53D", "#fff", "#FF9D7E", "#BFEDE6"]
  let out = `<rect width="400" height="300" fill="#0B5E78"/>`
  for (let i = 0; i < 7; i++) out += `<path d="M-20 ${20 + i * 46}q50-16 100 0t100 0 100 0 100 0 100 0" stroke="#1B7F98" stroke-width="7" fill="none"/>`
  const at = [[74, 70], [140, 48], [206, 92], [116, 128], [182, 156], [262, 60], [268, 136], [60, 178], [128, 206], [214, 222], [322, 104], [326, 188], [286, 250], [70, 256], [160, 268]]
  at.forEach(([x, y], i) => {
    out += `<g transform="translate(${x} ${y}) rotate(-24)"><path d="M-46 0q-8-7-14 0 6 7 14 0" fill="#fff" opacity=".35"/><path d="M4 -4L-6 -20M0 4L-14 16" stroke="#F3B08C" stroke-width="7" stroke-linecap="round"/><rect x="-34" y="-7" width="40" height="14" rx="7" fill="#F3B08C"/><rect x="-24" y="-7.5" width="20" height="15" rx="4" fill="#0A3244"/><circle cx="14" cy="0" r="9" fill="${colours[i % colours.length]}"/></g>`
  })
  return out
}
SCENES.shoal = shoal()

export const scene = (kind: string) =>
  `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 400 300" preserveAspectRatio="xMidYMid slice" width="100%" height="100%" style="display:block;position:absolute;inset:0">${SCENES[kind] ?? SCENES.cove}</svg>`

const ICONS: Record<string, string> = {
  sun: '<circle cx="12" cy="12" r="4"/><path d="M12 3v2M12 19v2M3 12h2M19 12h2M5.6 5.6L7 7M17 17l1.4 1.4M18.4 5.6L17 7M7 17l-1.4 1.4"/>',
  pin: '<path d="M12 21s7-6.2 7-11.5A7 7 0 005 9.500C5 14.800 12 21 12 21z"/><circle cx="12" cy="9.500" r="2.500"/>',
  book: '<path d="M5 5.500A2.500 2.500 0 017.500 3H19v18H7.500A2.500 2.500 0 015 18.500zM5 18.500A2.500 2.500 0 017.500 16H19"/>',
  crew: '<circle cx="9" cy="8" r="3.500"/><path d="M2.500 20c.6-3.700 3.200-5.500 6.500-5.500s5.900 1.800 6.500 5.500M16 4.800a3.500 3.500 0 010 6.400M18.500 15c1.700.9 2.700 2.600 3 5"/>',
  you: '<circle cx="12" cy="8" r="4"/><path d="M4.500 21c.6-4.300 3.500-6.500 7.500-6.500s6.900 2.200 7.500 6.500"/>',
  search: '<circle cx="11" cy="11" r="6.500"/><path d="M16 16l5 5"/>',
  back: '<path d="M15 5l-7 7 7 7"/>', next: '<path d="M9 5l7 7-7 7"/>', close: '<path d="M6 6l12 12M18 6L6 18"/>',
  plus: '<path d="M12 5v14M5 12h14"/>', heart: '<path d="M12 20S4 15 4 9.200A4.200 4.200 0 0112 7a4.200 4.200 0 018 2.200C20 15 12 20 12 20z"/>',
  flag: '<path d="M5 21V4h13l-3 4.500 3 4.500H5"/>', wind: '<path d="M3 9h11a3 3 0 10-3-3M3 13h15a3 3 0 11-3 3M3 17h7"/>',
  drop: '<path d="M12 3s6.500 7 6.500 11.500a6.500 6.500 0 01-13 0C5.500 10 12 3 12 3z"/>', swell: '<path d="M2 15c3 0 3-4 6-4s3 4 6 4 3-4 6-4M2 20c3 0 3-3 6-3s3 3 6 3 3-3 6-3"/>',
  gear: '<path d="M4 7h10M18 7h2M4 17h2M10 17h10"/><circle cx="16" cy="7" r="2"/><circle cx="8" cy="17" r="2"/>', clock: '<circle cx="12" cy="12" r="8.500"/><path d="M12 7v5l3.500 2"/>',
  check: '<path d="M5 12.500l4.500 4.500L19 7"/>',
}

export const icon = (name: string, size: number, colour: string) =>
  `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="${colour}" stroke-width="1.800" stroke-linecap="round" stroke-linejoin="round" style="display:block">${ICONS[name] ?? ICONS.sun}</svg>`

export const tide = (line: string, fill: string, dot: string) =>
  `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 320 96" width="100%" height="100%" preserveAspectRatio="none" style="display:block"><path d="M0 60C30 60 46 18 84 18s58 64 98 64 56-58 92-58 34 18 46 26v46H0z" fill="${fill}"/><path d="M0 60C30 60 46 18 84 18s58 64 98 64 56-58 92-58 34 18 46 26" fill="none" stroke="${line}" stroke-width="3" vector-effect="non-scaling-stroke"/><circle cx="84" cy="18" r="6" fill="${dot}"/></svg>`
