export type Point = readonly [x: number, y: number];

/** A smooth path through every point, for coastlines, courses and tide curves. */
export function smoothPath(points: readonly Point[], { closed = false, tension = 0.5 } = {}) {
  const count = points.length;
  const at = (i: number) => (closed ? points[(i + count) % count] : points[Math.min(Math.max(i, 0), count - 1)]);
  const segments = closed ? count : count - 1;

  let path = `M${points[0][0]} ${points[0][1]}`;
  for (let i = 0; i < segments; i++) {
    const [before, from, to, after] = [at(i - 1), at(i), at(i + 1), at(i + 2)];
    const pull = tension / 3;
    const c1 = [from[0] + (to[0] - before[0]) * pull, from[1] + (to[1] - before[1]) * pull];
    const c2 = [to[0] - (after[0] - from[0]) * pull, to[1] - (after[1] - from[1]) * pull];
    path += `C${round(c1[0])} ${round(c1[1])} ${round(c2[0])} ${round(c2[1])} ${to[0]} ${to[1]}`;
  }
  return closed ? `${path}Z` : path;
}

const round = (value: number) => Math.round(value * 100) / 100;
