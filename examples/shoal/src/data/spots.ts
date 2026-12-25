import type { Point } from '@/drawing/curve';
import type { Ink } from '@/theme/colors';

export type Verdict = 'good' | 'caution' | 'poor';

export type Spot = {
  id: string;
  name: string;
  /** The usual course, in metres. */
  distance: number;
  level: 'Easy' | 'Steady' | 'Strong';
  ink: Ink;
  verdict: Verdict;
  /** The call for this morning, in a few words. */
  call: string;
  summary: string;
  water: number;
  swell: number;
  period: number;
  wind: string;
  /** Where the pin sits on the coast. */
  pin: Point;
  /** What to show on the poster: a centre, and how many units wide. */
  view: { x: number; y: number; span: number };
  course: { points: Point[]; closed: boolean };
  /** Depth in metres, evenly spaced along the course. */
  depths: number[];
  steps: { at: string; text: string }[];
  watch: string;
  regulars: string[];
};

export const spots: Spot[] = [
  {
    id: 'pilot-beach',
    name: 'Pilot Beach',
    distance: 1800,
    level: 'Steady',
    ink: 'yellow',
    verdict: 'good',
    call: 'Good until 9',
    summary: 'The long one. Flags to the baths and home again, just past the break.',
    water: 22,
    swell: 0.6,
    period: 8,
    wind: '4 kn W',
    pin: [452, 610],
    view: { x: 500, y: 612, span: 330 },
    course: {
      points: [
        [404, 556],
        [462, 552],
        [478, 610],
        [474, 672],
        [430, 690],
        [446, 620],
      ],
      closed: true,
    },
    depths: [0, 2, 4, 5, 5, 6, 5, 5, 4, 3, 1, 0],
    steps: [
      { at: 'Start', text: 'Walk in at the flags. The bank is waist deep for 30 metres.' },
      { at: '200 m', text: 'Turn south once you are clear of the break.' },
      { at: '900 m', text: 'The baths wall is your turn. Keep a pool length off the rocks.' },
      { at: 'Finish', text: 'Line up the surf club roof and let the waves bring you in.' },
    ],
    watch: 'A rip runs beside the baths wall on a falling tide. Turn early if you feel it.',
    regulars: ['hamish', 'rosa', 'you', 'marg', 'jun'],
  },
  {
    id: 'the-bommie',
    name: 'The Bommie',
    distance: 2900,
    level: 'Strong',
    ink: 'red',
    verdict: 'good',
    call: 'Best at 7:20',
    summary: 'Out to the reef, once around it, and back. The swim everyone asks about.',
    water: 22,
    swell: 0.7,
    period: 8,
    wind: '5 kn W',
    pin: [670, 592],
    view: { x: 572, y: 600, span: 400 },
    course: {
      points: [
        [402, 612],
        [520, 560],
        [630, 532],
        [712, 546],
        [732, 600],
        [694, 646],
        [600, 640],
        [500, 632],
      ],
      closed: true,
    },
    depths: [0, 3, 6, 9, 12, 14, 7, 4, 6, 11, 13, 8, 4, 0],
    steps: [
      { at: 'Start', text: 'From the flags, aim at the white water. That is the reef.' },
      { at: '1.2 km', text: 'Go around it to the left, ten strokes wide. Look down for wobbegongs.' },
      { at: '1.7 km', text: 'On the back side, sight the water tower on the hill.' },
      { at: 'Finish', text: 'Come in at the flags, not the point.' },
    ],
    watch: 'When the reef is breaking all the way across, it is a boat day, not a swim day.',
    regulars: ['priya', 'kofi', 'teo', 'rosa', 'lena'],
  },
  {
    id: 'old-baths',
    name: 'The Old Baths',
    distance: 50,
    level: 'Easy',
    ink: 'mint',
    verdict: 'good',
    call: 'Good all day',
    summary: 'A 50 metre pool cut into the rock in 1911. The tide fills it twice a day.',
    water: 21,
    swell: 0,
    period: 0,
    wind: '3 kn W',
    pin: [598, 790],
    view: { x: 584, y: 800, span: 130 },
    course: {
      points: [
        [586, 796],
        [612, 791],
      ],
      closed: false,
    },
    depths: [1.1, 1.2, 1.3, 1.5, 1.6, 1.8, 2, 2.2, 2.4],
    steps: [
      { at: 'Start', text: 'Steps at the shallow end. Mind the weed on the third one.' },
      { at: 'Lanes', text: 'There are none. Keep left and be polite.' },
      { at: 'High tide', text: 'Waves come over the wall. That is the fun part.' },
    ],
    watch: 'Emptied for scrubbing every second Thursday.',
    regulars: ['marg', 'dev', 'tom', 'anwen'],
  },
  {
    id: 'kettle-bay',
    name: 'Kettle Bay',
    distance: 1000,
    level: 'Easy',
    ink: 'green',
    verdict: 'good',
    call: 'Good all day',
    summary: 'A deep pocket the swell never quite finds. Where most of us did our first ocean swim.',
    water: 22,
    swell: 0.2,
    period: 7,
    wind: '2 kn W',
    pin: [486, 926],
    view: { x: 505, y: 925, span: 270 },
    course: {
      points: [
        [424, 924],
        [480, 896],
        [522, 922],
        [484, 952],
      ],
      closed: true,
    },
    depths: [0, 2, 3, 4, 5, 5, 4, 3, 2, 0],
    steps: [
      { at: 'Start', text: 'Off the boat ramp, on the north side.' },
      { at: '300 m', text: 'Follow the seagrass edge out to the yellow mooring.' },
      { at: '600 m', text: 'Round the mooring and look for the turtle.' },
      { at: 'Finish', text: 'Back to the ramp. The kiosk opens at seven.' },
    ],
    watch: 'Boats leave the ramp from 7:30. Wear a bright cap.',
    regulars: ['saoirse', 'ollie', 'you', 'marg'],
  },
  {
    id: 'curlew-cove',
    name: 'Curlew Cove',
    distance: 800,
    level: 'Easy',
    ink: 'pink',
    verdict: 'caution',
    call: 'After 8, once the tide is up',
    summary: 'Small, quiet and best near high tide, when the rocks at the mouth are covered.',
    water: 21,
    swell: 0.4,
    period: 8,
    wind: '4 kn W',
    pin: [466, 232],
    view: { x: 500, y: 232, span: 260 },
    course: {
      points: [
        [422, 246],
        [462, 206],
        [500, 236],
        [464, 272],
      ],
      closed: true,
    },
    depths: [0, 1, 3, 4, 5, 5, 4, 3, 1, 0],
    steps: [
      { at: 'Start', text: 'Down the 88 steps, in at the sandy corner.' },
      { at: '250 m', text: 'Stop at the mouth of the cove. Look, but do not go through.' },
      { at: 'Finish', text: 'Back along the south wall, over the kelp.' },
    ],
    watch: 'The steps are slippery until the sun reaches them.',
    regulars: ['jun', 'anwen', 'lena'],
  },
  {
    id: 'gannet-head',
    name: 'Gannet Head',
    distance: 3600,
    level: 'Strong',
    ink: 'cobalt',
    verdict: 'poor',
    call: 'Not today',
    summary: 'Kettle Bay to South Beach, all the way around the head. Never alone.',
    water: 21,
    swell: 1.4,
    period: 11,
    wind: '14 kn SE',
    pin: [800, 1030],
    view: { x: 640, y: 1080, span: 540 },
    course: {
      points: [
        [430, 940],
        [560, 962],
        [680, 950],
        [800, 984],
        [838, 1070],
        [800, 1160],
        [690, 1186],
        [600, 1222],
        [532, 1240],
      ],
      closed: false,
    },
    depths: [0, 5, 9, 14, 18, 24, 27, 26, 21, 16, 10, 6, 0],
    steps: [
      { at: 'Start', text: 'Kettle Bay ramp, with a paddler for every six swimmers.' },
      { at: '1.4 km', text: 'At the point the swell bends. Stay 50 metres off.' },
      { at: '2.2 km', text: 'The colony is above you. So is the smell.' },
      { at: 'Finish', text: 'South Beach. Someone needs to have left a car there.' },
    ],
    watch: 'Only with Teo or Lena, and only under one metre of swell.',
    regulars: ['teo', 'lena', 'anwen'],
  },
];

export const findSpot = (id: string) => spots.find((spot) => spot.id === id);
