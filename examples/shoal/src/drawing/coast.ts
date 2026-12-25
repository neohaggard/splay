import { Point, smoothPath } from './curve';

/**
 * The Merrin coast, drawn once and used at every scale. One unit is about five metres, north is up, and the land runs
 * down the left side with the open sea to the right.
 */
const shoreline: Point[] = [
  [560, -500],
  [560, -120],
  [520, -60],
  [500, -10],
  [540, 40],
  [600, 70],
  [615, 100],
  [580, 122],
  // Curlew Cove
  [510, 130],
  [440, 160],
  [408, 220],
  [420, 285],
  [478, 322],
  [545, 330],
  // Curlew Head
  [610, 336],
  [648, 362],
  [640, 398],
  [585, 418],
  // Pilot Beach
  [500, 440],
  [432, 492],
  [398, 565],
  [392, 640],
  [412, 712],
  [462, 762],
  // The Old Baths
  [520, 780],
  [566, 778],
  [590, 800],
  [576, 830],
  // Kettle Bay
  [520, 846],
  [452, 868],
  [418, 920],
  [436, 978],
  [500, 1004],
  [570, 1000],
  // Gannet Head
  [650, 992],
  [722, 1012],
  [778, 1052],
  [786, 1098],
  [744, 1130],
  [668, 1140],
  [590, 1172],
  [540, 1230],
  [520, 1300],
  [530, 1400],
  [560, 1900],
];

export const coast = {
  shoreline: smoothPath(shoreline, { tension: 0.6 }),
  land: `${smoothPath(shoreline, { tension: 0.6 })}L-900 1900L-900 -500Z`,
  /** The Bommie: a reef that breaks the surface at low tide. */
  reef: smoothPath(
    [
      [640, 566],
      [676, 556],
      [704, 578],
      [700, 612],
      [668, 628],
      [634, 610],
    ],
    { closed: true, tension: 0.6 },
  ),
  rocks: [
    [668, 352, 6],
    [682, 372, 4],
    [664, 408, 5],
    [806, 1058, 7],
    [814, 1082, 5],
    [800, 1112, 6],
    [612, 812, 4],
    [628, 92, 5],
  ] as const,
  /** The ocean pool cut into the rocks at the Old Baths. */
  pool: 'M580 788L612 782L617 806L588 814Z',
  lagoon: smoothPath(
    [
      [300, 520],
      [330, 548],
      [322, 610],
      [292, 668],
      [262, 640],
      [272, 570],
    ],
    { closed: true, tension: 0.6 },
  ),
  roads: smoothPath(
    [
      [-600, 260],
      [140, 330],
      [320, 400],
      [350, 480],
      [345, 700],
      [400, 800],
      [370, 900],
      [380, 1040],
      [470, 1140],
      [430, 1400],
    ],
    { tension: 0.6 },
  ),
};

/** Depths in metres, printed where a paper chart would have them. */
export const soundings: readonly [x: number, y: number, metres: number][] = [
  [500, 235, 4],
  [570, 205, 8],
  [690, 210, 14],
  [820, 160, 23],
  [760, 320, 19],
  [900, 300, 31],
  [480, 560, 3],
  [540, 640, 6],
  [590, 520, 7],
  [770, 520, 16],
  [760, 680, 14],
  [880, 590, 26],
  [600, 710, 9],
  [500, 925, 4],
  [580, 930, 7],
  [690, 900, 12],
  [820, 850, 22],
  [910, 960, 30],
  [880, 1130, 24],
  [700, 1230, 11],
];
