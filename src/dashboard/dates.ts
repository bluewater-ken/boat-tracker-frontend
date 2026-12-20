// Bluewater runs on Eastern time, whatever the server or the office computer says.
const TZ = 'America/New_York';
const DAY = new Intl.DateTimeFormat('en-CA', { timeZone: TZ, year: 'numeric', month: '2-digit', day: '2-digit' });

/** Today's date in Florida, as 2026-12-20. */
export const easternDay = (d: Date = new Date()) => DAY.format(d);
const utc = (day: string) => new Date(day + 'T00:00:00Z');
export const addDays = (day: string, n: number) => new Date(utc(day).getTime() + n * 86_400_000).toISOString().slice(0, 10);
export const daysBetween = (from: string, to: string) => Math.round((utc(to).getTime() - utc(from).getTime()) / 86_400_000);

/** "Dec 3" from a plain date. */
export const shortDay = (day: string | null) =>
  day ? utc(day.slice(0, 10)).toLocaleDateString('en-US', { timeZone: 'UTC', month: 'short', day: 'numeric' }) : '';
export const weekday = (day: string) => utc(day).toLocaleDateString('en-US', { timeZone: 'UTC', weekday: 'short' });

/** "9:10 AM" today, "Fri 9:10 AM" this week, "Dec 3" before that. */
export function when(iso: string, now: Date = new Date()) {
  const d = new Date(iso);
  if (isNaN(d.getTime())) return '';
  const gap = daysBetween(easternDay(d), easternDay(now));
  if (gap <= 0) return timeOnly(iso);
  if (gap < 7) return `${d.toLocaleDateString('en-US', { timeZone: TZ, weekday: 'short' })} ${timeOnly(iso)}`;
  return shortDay(easternDay(d));
}
export const timeOnly = (iso: string) => new Date(iso).toLocaleTimeString('en-US', { timeZone: TZ, hour: 'numeric', minute: '2-digit' });
export const clock = (d: Date) =>
  `${d.toLocaleDateString('en-US', { timeZone: TZ, weekday: 'short', month: 'short', day: 'numeric' })} · ${timeOnly(d.toISOString())}`;
