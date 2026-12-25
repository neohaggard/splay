import { inks } from '@/theme/colors';

export type CapPattern = 'plain' | 'stripe' | 'halves' | 'hoops' | 'spots' | 'chevron';

/** What someone looks like in the water. */
export type Look = {
  cap: string;
  trim: string;
  pattern: CapPattern;
  goggles: string;
  skin: string;
};

export type Member = Look & {
  id: string;
  name: string;
  joined: number;
  /** Their usual spot. */
  spot: string;
  swims: number;
  longest: number;
  role?: string;
  about: string;
};

const skin = { deep: '#6B4026', brown: '#A56A43', tan: '#D79C6C', peach: '#F2BE97', rose: '#F5CDB4' };

export const you: Member = {
  id: 'you',
  name: 'Billie Tran',
  cap: inks.red,
  trim: inks.foam,
  pattern: 'stripe',
  goggles: inks.night,
  skin: skin.tan,
  joined: 2024,
  spot: 'pilot-beach',
  swims: 98,
  longest: 3600,
  about: 'Learned at 31, in the Old Baths, holding the rope.',
};

export const members: Member[] = [
  {
    id: 'marg',
    name: 'Marg Dolan',
    cap: inks.yellow,
    trim: inks.red,
    pattern: 'halves',
    goggles: inks.night,
    skin: skin.rose,
    joined: 1988,
    spot: 'old-baths',
    swims: 4102,
    longest: 5200,
    role: 'Founder',
    about: 'Has not missed a Saturday since the hip. Brings the thermos.',
  },
  {
    id: 'teo',
    name: 'Teo Faleafa',
    cap: inks.cobalt,
    trim: inks.yellow,
    pattern: 'chevron',
    goggles: inks.red,
    skin: skin.brown,
    joined: 2015,
    spot: 'gannet-head',
    swims: 1240,
    longest: 19700,
    role: 'Water safety',
    about: 'Knows every rip on this coast. Swim where he points.',
  },
  {
    id: 'priya',
    name: 'Priya Raman',
    cap: inks.pink,
    trim: inks.red,
    pattern: 'spots',
    goggles: inks.cobalt,
    skin: skin.brown,
    joined: 2021,
    spot: 'the-bommie',
    swims: 386,
    longest: 5000,
    about: 'Counts wobbegongs. The record is eleven.',
  },
  {
    id: 'hamish',
    name: 'Hamish Orr',
    cap: inks.green,
    trim: inks.foam,
    pattern: 'hoops',
    goggles: inks.night,
    skin: skin.peach,
    joined: 2019,
    spot: 'pilot-beach',
    swims: 512,
    longest: 4400,
    about: 'First in, last out, never once checked the forecast.',
  },
  {
    id: 'saoirse',
    name: 'Saoirse Byrne',
    cap: inks.foam,
    trim: inks.green,
    pattern: 'stripe',
    goggles: inks.green,
    skin: skin.rose,
    joined: 2022,
    spot: 'kettle-bay',
    swims: 274,
    longest: 3600,
    about: 'Calls 17 degrees “lovely and warm”.',
  },
  {
    id: 'kofi',
    name: 'Kofi Mensah',
    cap: inks.night,
    trim: inks.pink,
    pattern: 'stripe',
    goggles: inks.pink,
    skin: skin.deep,
    joined: 2023,
    spot: 'the-bommie',
    swims: 211,
    longest: 5000,
    about: 'Pool sprinter in recovery. Learning to sight.',
  },
  {
    id: 'jun',
    name: 'Jun Watanabe',
    cap: inks.red,
    trim: inks.yellow,
    pattern: 'hoops',
    goggles: inks.night,
    skin: skin.peach,
    joined: 2020,
    spot: 'curlew-cove',
    swims: 448,
    longest: 3600,
    about: 'Draws the chart you see in this app.',
  },
  {
    id: 'lena',
    name: 'Lena Hartig',
    cap: inks.mint,
    trim: inks.cobalt,
    pattern: 'halves',
    goggles: inks.cobalt,
    skin: skin.rose,
    joined: 2017,
    spot: 'gannet-head',
    swims: 903,
    longest: 10000,
    role: 'Coach',
    about: 'Tuesday drills. You will breathe on both sides.',
  },
  {
    id: 'dev',
    name: 'Dev Kapoor',
    cap: inks.yellow,
    trim: inks.night,
    pattern: 'plain',
    goggles: inks.red,
    skin: skin.brown,
    joined: 2025,
    spot: 'old-baths',
    swims: 46,
    longest: 1200,
    about: 'New this season. Has opinions about wetsuits.',
  },
  {
    id: 'rosa',
    name: 'Rosa Quispe',
    cap: inks.cobalt,
    trim: inks.pink,
    pattern: 'spots',
    goggles: inks.yellow,
    skin: skin.tan,
    joined: 2018,
    spot: 'pilot-beach',
    swims: 731,
    longest: 5000,
    role: 'Meets',
    about: 'Runs the Saturday start. Counts everyone out and back.',
  },
  {
    id: 'ollie',
    name: 'Ollie Finch',
    cap: inks.pink,
    trim: inks.cobalt,
    pattern: 'plain',
    goggles: inks.night,
    skin: skin.peach,
    joined: 2024,
    spot: 'kettle-bay',
    swims: 119,
    longest: 2400,
    about: 'Swims before school run, still salty at the gate.',
  },
  {
    id: 'anwen',
    name: 'Anwen Pugh',
    cap: inks.green,
    trim: inks.yellow,
    pattern: 'chevron',
    goggles: inks.yellow,
    skin: skin.rose,
    joined: 2012,
    spot: 'curlew-cove',
    swims: 1688,
    longest: 8000,
    about: 'Winter regular. No wetsuit, no fuss.',
  },
  {
    id: 'tom',
    name: 'Tom Zielinski',
    cap: inks.foam,
    trim: inks.red,
    pattern: 'spots',
    goggles: inks.red,
    skin: skin.peach,
    joined: 2026,
    spot: 'old-baths',
    swims: 12,
    longest: 800,
    about: 'Joined in January. Already bought the hoodie.',
  },
];

export const findMember = (id: string) => (id === you.id ? you : members.find((member) => member.id === id));
