import { Ink, inks } from '@/theme/colors';
import type { CapPattern, Look } from './members';

export const capInks: Ink[] = ['red', 'yellow', 'pink', 'cobalt', 'green', 'mint', 'night', 'foam'];

export const goggleInks: Ink[] = ['night', 'cobalt', 'red', 'green', 'yellow', 'pink', 'mint', 'foam'];

export const capPatterns: CapPattern[] = ['plain', 'stripe', 'halves', 'hoops', 'chevron', 'spots'];

/** Grounds that make each cap stand out. The second is for when the first is already the cap's trim. */
const grounds: Record<string, [Ink, Ink]> = {
  [inks.red]: ['mint', 'pink'],
  [inks.yellow]: ['cobalt', 'pink'],
  [inks.pink]: ['green', 'yellow'],
  [inks.cobalt]: ['pink', 'yellow'],
  [inks.green]: ['yellow', 'pink'],
  [inks.mint]: ['red', 'yellow'],
  [inks.night]: ['yellow', 'mint'],
  [inks.foam]: ['red', 'cobalt'],
};

export function groundFor({ cap, trim }: Pick<Look, 'cap' | 'trim'>): Ink {
  const [first, second] = grounds[cap];
  return inks[first] === trim ? second : first;
}
