// Turns the Compass feed into what the screen shows. Dollars come out in
// Compass first; they are taken out again here in case one slips through.
import { compareAll } from './compare.ts';
import { addDays } from './dates.ts';
import { noDollars } from './dollars.ts';
import type { Badge, Customers, History } from './types.ts';

export interface RawCustomers {
  people: { id: string; name: string; model: string | null; at: string; what: string; said: string; badge: 'new' | 'reply' | null; age: number }[];
  leads: { daily: Record<string, number>; since: string; sources: { name: string; count: number }[] };
}
export interface RawHistory { items: { at: string; what: string; said: string; theirs: boolean }[] }

const line = (what: string, said: string) => noDollars(said ? `${what}: ${said}` : what);
const badgeOf = (b: 'new' | 'reply' | null, age: number): Badge => (b === 'reply' ? 'Needs reply' : b === 'new' ? (age >= 7 ? 'No reply' : 'New') : null);

export function buildCustomers(raw: RawCustomers, today: string): Customers {
  const people = raw.people.map((p) => ({ id: p.id, name: noDollars(p.name), model: p.model, at: p.at, text: line(p.what, p.said), badge: badgeOf(p.badge, p.age) }));
  const count = (b: Badge) => people.filter((p) => p.badge === b).length;
  return {
    people,
    waiting: { isNew: count('New'), noReply: count('No reply'), reply: count('Needs reply') },
    leads: {
      byDay: Array.from({ length: 14 }, (_, i) => { const date = addDays(today, i - 13); return { date, count: raw.leads.daily[date] ?? 0 }; }),
      sources: raw.leads.sources.map((s) => ({ name: noDollars(s.name), count: s.count })),
      compare: compareAll(raw.leads.daily, today, raw.leads.since),
      note: 'Lead tracking changed Sep 28, 2026',
    },
  };
}
export const buildHistory = (raw: RawHistory): History => ({ items: raw.items.map((i) => ({ at: i.at, theirs: i.theirs, text: line(i.what, i.said) })) });
