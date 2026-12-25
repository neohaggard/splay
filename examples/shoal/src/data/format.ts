const dateFormat = (options: Intl.DateTimeFormatOptions) => {
  const formatter = new Intl.DateTimeFormat('en-AU', { ...options, timeZone: 'UTC' });
  return (date: string) => formatter.format(new Date(`${date}T00:00:00Z`));
};

/** Friday 12 February */
export const longDate = dateFormat({ weekday: 'long', day: 'numeric', month: 'long' });
/** Fri 12 Feb */
export const shortDate = (date: string) => `${weekday(date)} ${dayMonth(date)}`;
/** 12 Feb */
export const dayMonth = dateFormat({ day: 'numeric', month: 'short' });
/** Fri */
export const weekday = dateFormat({ weekday: 'short' });
/** Friday */
export const longWeekday = dateFormat({ weekday: 'long' });

/** 2.4 km, or 800 m */
export const distance = (metres: number) => (metres < 1000 ? `${metres} m` : `${(metres / 1000).toFixed(1)} km`);

/** 1:12:40 for long swims, 46:10 for the rest */
export function duration(time: number) {
  const seconds = Math.round(time);
  const hours = Math.floor(seconds / 3600);
  const minutes = Math.floor((seconds % 3600) / 60);
  const rest = String(seconds % 60).padStart(2, '0');
  return hours ? `${hours}:${String(minutes).padStart(2, '0')}:${rest}` : `${minutes}:${rest}`;
}

/** 7:24 am, from 7.4 */
export function clock(hour: number) {
  const minutes = Math.round((((hour % 24) + 24) % 24) * 60);
  const h = Math.floor(minutes / 60) % 24;
  return `${h % 12 || 12}:${String(minutes % 60).padStart(2, '0')} ${h < 12 ? 'am' : 'pm'}`;
}
