/** Hours are counted from midnight on the first day, so the curve runs on from one day to the next. */
export type Turn = { hour: number; metres: number };

export type TideDay = { date: string; turns: Turn[]; sunrise: string; sunset: string };

/** The app is set at one morning, so every screen agrees and looks the same each time it opens. */
export const today = '2027-02-12';
export const nowHour = 6 + 10 / 60;

/** The best time to be in the water today, as hours. */
export const swimWindow = { from: 6, to: 9 };

export const tideDays: TideDay[] = [
  {
    date: '2027-02-12',
    sunrise: '6:24 am',
    sunset: '7:48 pm',
    turns: [
      { hour: 1.2, metres: 0.5 },
      { hour: 7.4, metres: 1.5 },
      { hour: 13.8, metres: 0.4 },
      { hour: 19.9, metres: 1.2 },
    ],
  },
  {
    date: '2027-02-13',
    sunrise: '6:25 am',
    sunset: '7:47 pm',
    turns: [
      { hour: 2, metres: 0.6 },
      { hour: 8.2, metres: 1.5 },
      { hour: 14.7, metres: 0.4 },
      { hour: 20.8, metres: 1.2 },
    ],
  },
  {
    date: '2027-02-14',
    sunrise: '6:26 am',
    sunset: '7:46 pm',
    turns: [
      { hour: 2.9, metres: 0.6 },
      { hour: 9.1, metres: 1.5 },
      { hour: 15.6, metres: 0.4 },
      { hour: 21.8, metres: 1.2 },
    ],
  },
  {
    date: '2027-02-15',
    sunrise: '6:27 am',
    sunset: '7:45 pm',
    turns: [
      { hour: 3.9, metres: 0.6 },
      { hour: 10.1, metres: 1.6 },
      { hour: 16.6, metres: 0.4 },
      { hour: 22.8, metres: 1.3 },
    ],
  },
  {
    date: '2027-02-16',
    sunrise: '6:28 am',
    sunset: '7:44 pm',
    turns: [
      { hour: 4.9, metres: 0.5 },
      { hour: 11.1, metres: 1.6 },
      { hour: 17.6, metres: 0.3 },
      { hour: 23.8, metres: 1.4 },
    ],
  },
];

/** The height of the water at any hour of the first day. Between turns a tide follows half a cosine. */
export function tideAt(hour: number) {
  const turns = [{ hour: -5, metres: 1.2 }, ...tideDays[0].turns, { hour: 26, metres: 0.6 }];
  const next = Math.max(
    1,
    turns.findIndex((turn) => turn.hour >= hour),
  );
  const [from, to] = [turns[next - 1], turns[next]];
  const progress = (hour - from.hour) / (to.hour - from.hour);
  const metres = from.metres + ((to.metres - from.metres) * (1 - Math.cos(Math.PI * progress))) / 2;

  return { metres, rising: to.metres > from.metres, next: to };
}
