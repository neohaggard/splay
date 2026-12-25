import type { SceneName } from '@/theme/colors';

export type Meet = {
  id: string;
  title: string;
  spot: string;
  date: string;
  time: string;
  distance: number;
  scene: SceneName;
  host: string;
  going: string[];
  about: string;
  plan: { time: string; text: string }[];
  bring: string[];
};

export const meets: Meet[] = [
  {
    id: 'saturday',
    title: 'Round the Bommie',
    spot: 'the-bommie',
    date: '2027-02-13',
    time: '6:15 am',
    distance: 2900,
    scene: 'dawn',
    host: 'rosa',
    going: ['rosa', 'teo', 'priya', 'kofi', 'marg', 'hamish', 'lena', 'jun', 'saoirse'],
    about: 'High tide is at 8:12, so there will be plenty of water over the reef. Three groups, slowest first.',
    plan: [
      { time: '6:00', text: 'Caps on, names on the list at the surf club' },
      { time: '6:15', text: 'Easy group goes' },
      { time: '6:25', text: 'Everyone else, with Teo on the board' },
      { time: '7:30', text: 'Marg’s thermos, then the kiosk' },
    ],
    bring: ['A bright cap', 'A towel', '$6 for eggs'],
  },
  {
    id: 'full-moon',
    title: 'Full moon dip',
    spot: 'old-baths',
    date: '2027-02-20',
    time: '7:50 pm',
    distance: 400,
    scene: 'dusk',
    host: 'marg',
    going: ['marg', 'dev', 'tom', 'anwen', 'ollie', 'priya'],
    about: 'The moon comes up over the wall at 7:58. Nobody counts laps.',
    plan: [
      { time: '7:30', text: 'Meet on the top step' },
      { time: '7:50', text: 'In, slowly' },
      { time: '8:30', text: 'Soup on the rocks' },
    ],
    bring: ['A light for your cap', 'Something warm', 'A mug'],
  },
  {
    id: 'gannet-crossing',
    title: 'The Gannet crossing',
    spot: 'gannet-head',
    date: '2027-03-07',
    time: '5:45 am',
    distance: 3600,
    scene: 'tide',
    host: 'teo',
    going: ['teo', 'lena', 'anwen', 'kofi', 'saoirse'],
    about: 'Once a year, with four paddlers and a boat. Ask Teo first if it is your first time.',
    plan: [
      { time: '5:15', text: 'Briefing at the Kettle Bay ramp' },
      { time: '5:45', text: 'Start on the last of the falling tide' },
      { time: '7:15', text: 'South Beach, and a lift back' },
    ],
    bring: ['Two caps', 'A car at each end', 'Something to eat after'],
  },
];

export const findMeet = (id: string) => meets.find((meet) => meet.id === id);
