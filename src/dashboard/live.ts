// Reads BOSS for the dashboard, with the signed-in person's own access. It only reads.
import { apiFetch, getToken } from '../api';
import { buildCustomers, buildHistory } from './customers.ts';
import type { RawCustomers, RawHistory } from './customers.ts';
import { easternDay } from './dates.ts';
import { buildBoats, buildFeed, buildThroughput } from './shop.ts';
import type { RawAssembly, RawBoat, RawDay, RawEvent, RawLam, RawPart } from './shop.ts';
import type { Customers, FeedItem, History, Photo, Section, ShopReply } from './types.ts';

// The only addresses this screen may read. Payments are deliberately not here:
// it is always on, in an office, with no dollars on it.
const ALLOWED = /^\/api\/(boats|lamination|parts|parts\/standard|assembly|assembly\/feed\?limit=(?:1000|200)|assembly\/feed\/[\w-]+\/photos|metrics\/completions\?days=90)$/;

async function read<T>(path: string): Promise<T> {
  if (!ALLOWED.test(path)) throw new Error('Not an address the dashboard may read');
  const r: Response = await apiFetch(path, { cache: 'no-store', signal: AbortSignal.timeout(30_000) });
  if (!r.ok) throw new Error(`BOSS answered ${r.status}`);
  return r.json() as Promise<T>;
}

async function section<T>(make: () => Promise<T>): Promise<Section<T>> {
  try { return { state: 'ok', data: await make(), at: new Date().toISOString() }; }
  catch (e) { console.error('Dashboard section failed:', e); return { state: 'failed', why: 'BOSS did not answer' }; }
}

export async function getShop(): Promise<ShopReply> {
  const today = easternDay();
  const assembly = read<RawAssembly>('/api/assembly');
  const feed = read<RawEvent[]>('/api/assembly/feed?limit=1000');
  // Each is awaited inside a section; this keeps an early failure from being "unhandled".
  assembly.catch(() => {}); feed.catch(() => {});
  const [b, f, t] = await Promise.all([
    section(async () => {
      const [boats, lamination, asm, parts, standard] = await Promise.all([
        read<RawBoat[]>('/api/boats'), read<RawLam[]>('/api/lamination'), assembly, read<RawPart[]>('/api/parts'), read<string[]>('/api/parts/standard'),
      ]);
      return buildBoats({ boats, lamination, assembly: asm, parts, standard }, today);
    }),
    section(async () => buildFeed(await feed)),
    section(async () => buildThroughput(await read<RawDay[]>('/api/metrics/completions?days=90'), await feed, await assembly, today)),
  ]);
  return { boats: b, feed: f, throughput: t };
}

/** Just the newest shop events, for the once-a-minute check. */
export async function getNewFeed(): Promise<FeedItem[]> {
  return buildFeed(await read<RawEvent[]>('/api/assembly/feed?limit=200'));
}

// Compass, read only: its /api/dashboard route asks BOSS who this sign-in is and
// answers only the dashboard's people. It takes money out, and so does customers.ts.
const isLocal = /^(localhost|127\.0\.0\.1)$/.test(location.hostname);
const COMPASS = (import.meta.env.VITE_COMPASS_URL as string | undefined)
  ?? (isLocal ? 'http://localhost:3410' : 'https://bluewater-crm.vercel.app');

async function compass<T>(query: string): Promise<T> {
  const r = await fetch(`${COMPASS}/api/dashboard${query}`, {
    headers: { Authorization: `Bearer ${getToken() ?? ''}` }, cache: 'no-store', signal: AbortSignal.timeout(30_000),
  });
  if (!r.ok) throw new Error(`Compass answered ${r.status}`);
  return r.json() as Promise<T>;
}

export async function getCustomers(): Promise<Section<Customers>> {
  try { return { state: 'ok', at: new Date().toISOString(), data: buildCustomers(await compass<RawCustomers>(''), easternDay()) }; }
  catch (e) { console.error('Compass failed:', e); return { state: 'failed', why: 'Compass did not answer' }; }
}
export const getHistory = async (id: string): Promise<History> => buildHistory(await compass<RawHistory>('?person=' + encodeURIComponent(id)));

interface RawPhoto { thumb_url?: string; web_url?: string; full_url?: string; captured_at?: string | null; creator_name?: string | null }
export async function getPhotos(eventId: string): Promise<Photo[]> {
  const list = await read<RawPhoto[]>(`/api/assembly/feed/${eventId}/photos`);
  return list.flatMap((p) => {
    const full = p.full_url ?? p.web_url ?? p.thumb_url;
    return full ? [{ full, thumb: p.thumb_url ?? full, at: p.captured_at ?? null, by: p.creator_name ?? null }] : [];
  });
}
