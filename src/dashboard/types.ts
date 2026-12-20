// What the screen is given. Everything here has already had dollars removed.

export const STAGES = ['Glass Shop', 'Back Line', 'Front Line', 'QC'] as const;
export const COLUMNS = ['Glass Shop', 'Back Line', 'Consoles', 'Front Line', 'QC'] as const;
export type Column = (typeof COLUMNS)[number];
export type Dept = 'Lamination' | 'Finishing' | 'Assembly' | 'Parts';
export const DEPTS: Dept[] = ['Lamination', 'Finishing', 'Assembly', 'Parts'];

/** BOSS sometimes keeps a name after the hull number, like "25T054 - Moriches". Lists show the number. */
export const hull = (id: string) => id.split(' - ')[0];
export const buyer = (b: { id: string; customer: string }) => [id2(b.id), b.customer].filter(Boolean).join(' · ');
const id2 = (id: string) => id.split(' - ').slice(1).join(' - ');

export interface Count { done: number; total: number }
/** null = BOSS has no checklist; 'done' = finished, count not known (sample only). */
export type Cell = Count | 'done' | null;

export interface Station extends Count { name: string; column: Column; open: string[] }
export interface LamPart { part: string; status: string; start: string | null; end: string | null }
export interface KeyPart {
  part: string; status: 'Not Ordered' | 'Ordered' | 'Received';
  ordered: string | null; expected: string | null; received: string | null;
  late: boolean; partial: boolean; asap: boolean;
}
export interface Boat {
  id: string; customer: string; model: string; stage: string;
  cells: Cell[];
  keyParts: Count & { late: number };
  /** null = the sample does not hold it. Live boats always have all three. */
  stations: Station[] | null;
  lamination: LamPart[] | null;
  parts: KeyPart[] | null;
}
export interface Boats {
  boats: Boat[];
  laminating: { part: string; boat: string; days: number | null }[];
  ahead: (Count & { boat: string })[];
}
export interface FeedItem { id: string; dept: Dept; boat: string; text: string; at: string; photos: boolean }
export type JobDept = 'glass' | 'assembly' | 'qc';
export interface Throughput {
  days: { date: string; glass: number; assembly: number; qc: number }[];
  /** False while BOSS still counts QC inside Assembly. */
  hasQc: boolean;
  jobs: { date: string; dept: JobDept; boat: string; text: string }[];
  /** Oldest day the job list covers completely. Earlier days show the count only. */
  jobsFrom: string | null;
  sample?: boolean;
}

export interface Compare { label: string; now: number; prevLabel: string; prev: number | null; pct: number | null; note?: string }
export type Badge = 'New' | 'No reply' | 'Needs reply' | null;
export interface Person { id: string; name: string; model: string | null; at: string; text: string; badge: Badge }
export interface Customers {
  people: Person[];
  waiting: { isNew: number; noReply: number; reply: number };
  leads: { byDay: { date: string; count: number }[]; sources: { name: string; count: number }[]; compare: Compare[]; note?: string; sample?: boolean };
  note?: string;
}
export interface HistoryItem { at: string; text: string; theirs: boolean }
export interface History { items: HistoryItem[] }
export interface Photo { thumb: string; full: string; at: string | null; by: string | null }

export interface Marketing {
  through: string | null;
  accounts: { name: string; value: number | null; unit: string }[];
  web: { visits: number; byDay: number[]; builder: number; taps: number; forms: number; sample?: boolean } | null;
}

/** One section's answer. 'off' = nobody has connected it yet, which is not a failure. */
export type Section<T> = { state: 'ok'; at: string; data: T } | { state: 'off' } | { state: 'failed'; why: string };
export interface ShopReply { boats: Section<Boats>; feed: Section<FeedItem[]>; throughput: Section<Throughput> }
export interface DemoBundle extends ShopReply { customers: Section<Customers>; marketing: Section<Marketing> }
