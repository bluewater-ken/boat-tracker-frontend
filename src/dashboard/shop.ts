// Turns BOSS's own lists into what the screen shows. No network here, so the
// counting rules can be tested. They copy BOSS's screens (AssemblyTracker,
// BoatReport, KeyPartsTracker, CompletionsChart) so the numbers match.
import { addDays, daysBetween } from './dates.ts';
import { noDollars } from './dollars.ts';
import { COLUMNS, STAGES } from './types.ts';
import type { Boat, Boats, Cell, Column, Count, Dept, FeedItem, JobDept, KeyPart, LamPart, Station, Throughput } from './types.ts';

export interface RawBoat { boat_id: string; customer_name?: string | null; boat_model?: string | null; global_status?: string | null; sequence_number?: number | null; is_spare?: boolean | null }
export interface RawLam { boat_id: string; task_name: string; status?: string | null; na?: boolean | null; start_date?: string | null; end_date?: string | null }
export interface RawAssembly {
  work_centers?: { id: string; name?: string | null }[];
  rows?: { boat_id: string; work_center_id: string; completed_items?: number; total_items?: number; remaining?: string[]; items?: { name: string }[] }[];
}
export interface RawPart {
  boat_id: string; part_name: string; is_custom?: boolean | null; na?: boolean | null; status?: string | null;
  order_date?: string | null; ordered_at?: string | null; expected_delivery?: string | null; actual_delivery?: string | null; received_at?: string | null;
  flag_late?: boolean | null; flag_partial?: boolean | null; order_asap?: boolean | null;
}
export interface RawEvent { id: string | number; type: string; title?: string | null; boat_id?: string | null; work_center_name?: string | null; created_at: string; has_photos?: boolean | null }
export interface RawDay { date: string; glass?: number; assembly?: number; qc?: number }

const day = (s?: string | null) => (s ? s.slice(0, 10) : null);
const plain = (s: string) => s.replace(/\*\*|__/g, '').trim();
const clean = (s: string) => noDollars(plain(s));

// ---- Lamination -----------------------------------------------------------
// Ken, 2026-12-20: the Lamination tab for now, the Mold Planner later. That
// switch is a second function returning LamWork, and one line in buildBoats.
export type LamWork = Map<string, LamPart[]>;
const LAM_TASKS = ['Glass Kit', 'Hull', 'T Top', 'Liner', 'Ring', 'Baitwell', 'Leaning Post', 'Console', 'Console Face', 'Hatches', 'Boxes', 'Grid', 'Other'];
export const lamDone = (p: LamPart) => (p.part === 'Glass Kit' ? p.status === 'Complete' : p.status === 'Complete/On Mold' || p.status === 'Pulled');

export function fromLaminationTab(boats: RawBoat[], rows: RawLam[]): LamWork {
  const by = new Map(rows.map((r) => [r.boat_id + '|' + r.task_name, r]));
  return new Map(boats.map((b) => [b.boat_id, LAM_TASKS.flatMap((part) => {
    const r = by.get(b.boat_id + '|' + part);
    if (r?.na) return [];
    return [{ part, status: r?.status || 'Not started', start: day(r?.start_date), end: day(r?.end_date) }];
  })]));
}
const lamCount = (parts: LamPart[]): Count => ({ done: parts.filter(lamDone).length, total: parts.length });

// ---- Checklists -----------------------------------------------------------
/** Which column a CompanyCam checklist counts toward. Same words BOSS looks for. */
export function columnOf(name: string): Column | null {
  const n = name.toLowerCase();
  if (/❌|🗑|\bold\b|\bdelete\b|build\s*improvement/.test(n)) return null;
  if (/quality|(^|[^a-z])qc([^a-z]|$)/.test(n)) return 'QC';
  if (/front/.test(n)) return 'Front Line';
  if (/console|hardtop|leaning/.test(n)) return 'Consoles';
  if (/back\s*line|hull|deck|ring|stringer|\bliner\b/.test(n)) return 'Back Line';
  return null;
}

// ---- Key parts ------------------------------------------------------------
/** Every standard part plus the boat's own, entered or not. N/A drops out. */
export function keyParts(standard: string[], rows: RawPart[], today: string): KeyPart[] {
  const std = new Map(rows.filter((r) => !r.is_custom).map((r) => [r.part_name, r]));
  const all: RawPart[] = [
    ...standard.map((name) => std.get(name) ?? { boat_id: '', part_name: name }),
    ...rows.filter((r) => r.is_custom),
  ];
  const rank = (p: KeyPart) => (p.status === 'Received' ? 3 : p.late ? 0 : p.status === 'Ordered' ? 1 : 2);
  return all.filter((r) => !r.na).map((r): KeyPart => {
    const status = r.status === 'Received' || r.status === 'Ordered' ? r.status : 'Not Ordered';
    const expected = day(r.expected_delivery);
    return {
      part: clean(r.part_name), status, expected,
      ordered: day(r.order_date ?? r.ordered_at),
      received: status === 'Received' ? day(r.actual_delivery ?? r.received_at) : null,
      late: status !== 'Received' && (!!r.flag_late || (!!expected && expected < today)),
      partial: !!r.flag_partial,
      asap: status !== 'Received' && !!r.order_asap,
    };
  }).sort((a, b) => rank(a) - rank(b) || (a.expected ?? '9').localeCompare(b.expected ?? '9') || a.part.localeCompare(b.part));
}

// ---- Boats ----------------------------------------------------------------
export function buildBoats(raw: { boats: RawBoat[]; lamination: RawLam[]; assembly: RawAssembly; parts: RawPart[]; standard: string[] }, today: string): Boats {
  const real = raw.boats.filter((b) => !b.is_spare && b.global_status !== 'Delivered');
  const lam = fromLaminationTab(real, raw.lamination);
  const names = new Map((raw.assembly.work_centers ?? []).map((w) => [w.id, w.name ?? '']));
  const stageAt = (b: RawBoat) => STAGES.indexOf(b.global_status as (typeof STAGES)[number]);
  const inBuild = real.filter((b) => stageAt(b) >= 0)
    .sort((a, b) => stageAt(b) - stageAt(a) || (a.sequence_number ?? 999) - (b.sequence_number ?? 999));

  const boats = inBuild.map((b): Boat => {
    const lamination = lam.get(b.boat_id) ?? [];
    const stations = (raw.assembly.rows ?? []).flatMap((r): Station[] => {
      const name = names.get(r.work_center_id) ?? '', column = columnOf(name);
      if (r.boat_id !== b.boat_id || !column || !r.total_items) return [];
      return [{ name: clean(name.replace(/\s*--\s*/g, ' · ')), column, done: r.completed_items ?? 0, total: r.total_items, open: (r.remaining ?? []).map(clean).filter((s) => s && !s.includes('🛑')) }];
    }).sort((a, z) => COLUMNS.indexOf(a.column) - COLUMNS.indexOf(z.column) || a.name.localeCompare(z.name));
    const cells = COLUMNS.map((c): Cell => {
      if (c === 'Glass Shop') return lamCount(lamination);
      const mine = stations.filter((s) => s.column === c);
      return mine.length ? { done: mine.reduce((n, s) => n + s.done, 0), total: mine.reduce((n, s) => n + s.total, 0) } : null;
    });
    const parts = keyParts(raw.standard, raw.parts.filter((p) => p.boat_id === b.boat_id), today);
    return {
      id: b.boat_id, customer: clean(b.customer_name ?? ''), model: b.boat_model ?? '', stage: b.global_status ?? '',
      cells, stations, lamination, parts,
      keyParts: { done: parts.filter((p) => p.status === 'Received').length, total: parts.length, late: parts.filter((p) => p.late).length },
    };
  });

  const laminating = real.flatMap((b) => (lam.get(b.boat_id) ?? []).filter((p) => p.status === 'In Progress')
    .map((p) => ({ part: p.part, boat: b.boat_id, days: p.start ? Math.max(0, daysBetween(p.start, today)) : null })))
    .sort((a, b) => (b.days ?? -1) - (a.days ?? -1));
  const ahead = real.filter((b) => stageAt(b) < 0)
    .map((b) => ({ boat: b.boat_id, parts: lam.get(b.boat_id) ?? [] }))
    .filter((b) => b.parts.some((p) => lamDone(p) || p.status === 'In Progress'))
    .map((b) => ({ boat: b.boat, ...lamCount(b.parts) }))
    .sort((a, b) => b.done / b.total - a.done / a.total);
  return { boats, laminating, ahead };
}

// ---- Feed -----------------------------------------------------------------
function deptOf(e: RawEvent): Dept | null {
  if (e.type === 'APP_TASK_UPDATED') {
    const wc = (e.work_center_name ?? '').toLowerCase();
    return wc.includes('lamination') ? 'Lamination' : wc.includes('finishing') ? 'Finishing' : 'Assembly';
  }
  if (/^(CHECKLIST|COMMENT)/.test(e.type)) return 'Assembly';
  if (/^PART_/.test(e.type)) return 'Parts';
  return null; // schedule moves, questions and loose photos stay off this screen
}
const MOVED: [RegExp, string][] = [
  [/\s*→\s*Complete\/On Mold\s*$/, ' done, on the mold'], [/\s*→\s*Pulled\s*$/, ' pulled'],
  [/\s*→\s*Complete\s*$/, ' done'], [/\s*→\s*In Progress\s*$/, ' started'], [/\s*→\s*/, ': '],
];
function words(e: RawEvent) {
  const s = clean(e.title ?? '') || 'Update';
  if (e.type === 'CHECKLIST_ITEM_COMPLETED') return s + ' done';
  for (const [from, to] of MOVED) if (from.test(s)) return s.replace(from, to);
  return s;
}
export function buildFeed(events: RawEvent[]): FeedItem[] {
  return events.flatMap((e) => {
    const dept = deptOf(e);
    // "🛑Liner🛑" is a heading inside a CompanyCam checklist, not a job.
    return dept && !(e.title ?? '').includes('🛑') ? [{ id: String(e.id), dept, boat: e.boat_id ?? '', text: words(e), at: e.created_at, photos: !!e.has_photos }] : [];
  }).sort((a, b) => b.at.localeCompare(a.at));
}

// ---- Throughput -----------------------------------------------------------
/** Counts come from BOSS. Days are split the way BOSS splits them, so both screens agree. */
export function buildThroughput(counts: RawDay[], events: RawEvent[], assembly: RawAssembly, today: string): Throughput {
  const by = new Map(counts.map((c) => [c.date.slice(0, 10), c]));
  const days = Array.from({ length: 90 }, (_, i) => {
    const date = addDays(today, i - 89), c = by.get(date);
    return { date, glass: c?.glass ?? 0, assembly: c?.assembly ?? 0, qc: c?.qc ?? 0 };
  });
  const key = (boat: string | null | undefined, title: string) => `${boat}|${plain(title).toLowerCase()}`;
  const qc = new Set((assembly.rows ?? []).filter((r) => r.work_center_id === 'quality-control')
    .flatMap((r) => (r.items ?? []).map((i) => key(r.boat_id, i.name))));
  const jobs = events.flatMap((e) => {
    const title = e.title ?? '';
    let dept: JobDept | null = null;
    if (e.type === 'CHECKLIST_ITEM_COMPLETED' || e.type === 'CHECKLIST_COMPLETED') dept = qc.has(key(e.boat_id, title)) ? 'qc' : 'assembly';
    else if (e.type === 'APP_TASK_UPDATED' && /lamination/i.test(e.work_center_name ?? '') && /→\s*(Complete\/On Mold|Pulled|Complete)\s*$/.test(title)) dept = 'glass';
    return dept ? [{ date: e.created_at.slice(0, 10), dept, boat: e.boat_id ?? '', text: clean(title.replace(/\s*→.*$/, '')) }] : [];
  });
  // The feed's oldest day is usually cut off part way through.
  const oldest = events.reduce<string | null>((m, e) => (!m || e.created_at < m ? e.created_at : m), null);
  return { days, hasQc: counts.some((c) => 'qc' in c), jobs, jobsFrom: oldest ? addDays(oldest.slice(0, 10), 1) : null };
}

/** Newest first, no repeats: the minute's check added on top of the last full read. */
export function mergeFeed(newer: FeedItem[], older: FeedItem[]): FeedItem[] {
  const seen = new Set<string>(), out: FeedItem[] = [];
  for (const f of [...newer, ...older]) if (!seen.has(f.id)) { seen.add(f.id); out.push(f); }
  return out.sort((a, b) => b.at.localeCompare(a.at));
}

/** Items that came in after the newest one already looked at. */
export const unseen = (items: FeedItem[], seenAt: string | null) => (seenAt ? items.filter((f) => f.at > seenAt) : []);
