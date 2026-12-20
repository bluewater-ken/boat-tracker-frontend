// The four comparisons Ken picked. BRD K1 to K3.
// A part-finished period is held against the same stretch of the earlier one.
import type { Compare } from './types.ts';
import { addDays, shortDay } from './dates.ts';

const monthStart = (day: string) => day.slice(0, 8) + '01';
const lastOfMonth = (year: number, month: number) => new Date(Date.UTC(year, month, 0)).getUTCDate();
/** The same day `back` months earlier, or that month's last day if it is shorter. */
function monthsBack(day: string, back: number) {
  const [y, m, d] = day.split('-').map(Number);
  const i = y * 12 + (m - 1) - back, yy = Math.floor(i / 12), mm = (i % 12) + 1;
  return `${yy}-${String(mm).padStart(2, '0')}-${String(Math.min(d, lastOfMonth(yy, mm))).padStart(2, '0')}`;
}

export function compareAll(daily: Record<string, number>, today: string, historyStart: string): Compare[] {
  const sum = (from: string, to: string) => {
    let n = 0;
    for (let d = from; d <= to; d = addDays(d, 1)) n += daily[d] ?? 0;
    return n;
  };
  const sinceMonday = (new Date(today + 'T00:00:00Z').getUTCDay() + 6) % 7;
  const monday = addDays(today, -sinceMonday);
  const month = new Date(today + 'T00:00:00Z').toLocaleDateString('en-US', { timeZone: 'UTC', month: 'long' });
  const lastYear = monthsBack(today, 12), lastMonth = monthsBack(today, 1);
  const rows: [string, string, string, string, string][] = [
    ['This week', monday, 'Last week', addDays(monday, -7), addDays(today, -7)],
    ['This month', monthStart(today), 'Last month', monthStart(lastMonth), lastMonth],
    ['This year', today.slice(0, 4) + '-01-01', 'Last year', lastYear.slice(0, 4) + '-01-01', lastYear],
    [month, monthStart(today), `${month.slice(0, 3)} ${lastYear.slice(0, 4)}`, monthStart(lastYear), lastYear],
  ];
  return rows.map(([label, from, prevLabel, pFrom, pTo]) => {
    const now = sum(from, today);
    if (pFrom < historyStart) return { label, now, prevLabel, prev: null, pct: null, note: `Data starts ${shortDay(historyStart)}, ${historyStart.slice(0, 4)}` };
    const prev = sum(pFrom, pTo);
    return { label, now, prevLabel, prev, pct: prev ? Math.round((now - prev) / prev * 100) : null };
  });
}
