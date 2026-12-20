// The pieces of the main screen. Layout B, Offshore style (Ken, 2026-12-20).
import type { ReactNode } from 'react';
import { notLive, type Live } from './Dashboard';
import { easternDay, daysBetween, shortDay, when } from './dates.ts';
import { buyer, COLUMNS, DEPTS, hull } from './types.ts';
import type { Badge, Boat, Boats, Cell, Compare, Customers, Dept, FeedItem, Marketing, Person, Throughput } from './types.ts';

export function Panel({ title, live, source, right, className = '', onTitle, children }: { title: string; live?: Live<unknown>; source?: string; right?: ReactNode; className?: string; onTitle?: () => void; children?: ReactNode }) {
  const status = !live ? null : live.off ? <p className="quiet">Not connected</p>
    : !live.data && live.fails ? <p className="quiet">{source} did not answer. Trying again every 5 minutes.</p>
    : !live.data && live.at === null && !children ? <p className="quiet">Loading</p> : null;
  return (
    <section className={'panel ' + className}>
      <div className="head">
        <h2>{onTitle ? <button type="button" onClick={onTitle}>{title}<Chevron /></button> : title}</h2>
        {live && notLive(live) ? <span className="warn">Not live</span> : right}
      </div>
      {status ?? children}
    </section>
  );
}
const Chevron = () => <svg width="12" height="16" viewBox="0 0 12 16" aria-hidden="true"><path d="M2 2l7 6-7 6" fill="none" stroke="currentColor" strokeWidth="2" /></svg>;
export const Meter = ({ done, total }: { done: number; total: number }) => (
  <span className="meter" role="img" aria-label={`${done} of ${total}`}><i style={{ width: `${total ? Math.min(100, done / total * 100) : 0}%` }} /></span>
);
export const Progress = ({ done, total }: { done: number; total: number }) => <span className="progress"><Meter done={done} total={total} /><span className="num">{done}/{total}</span></span>;
export const Late = ({ n, text }: { n: number; text?: string }) => n ? (
  <span className="warn"><svg width="13" height="13" viewBox="0 0 12 12" aria-hidden="true"><path d="M6 1 11.5 11H.5Z" fill="currentColor" /></svg>{text ?? `${n} late`}</span>
) : null;
export const BadgeTag = ({ badge }: { badge: Badge }) => badge ? <span className={badge === 'New' ? 'new' : 'warn'}>{badge}</span> : null;

function CellBox({ cell, now, passed }: { cell: Cell; now: boolean; passed: boolean }) {
  const done = cell === 'done' || (cell && cell.total > 0 && cell.done >= cell.total && !now);
  return (
    <div className={now ? 'cell now' : 'cell'}>
      {done ? <span className="sub tick"><svg width="16" height="16" viewBox="0 0 16 16" aria-hidden="true"><path d="M2 8.5 6 12.5 14 3.5" fill="none" stroke="currentColor" strokeWidth="2" /></svg>Done</span>
        : cell ? <Progress {...cell} /> : <span className="sub">{passed ? 'No checklist' : 'Not started'}</span>}
    </div>
  );
}

export function BoatTable({ boats, open }: { boats: Boat[]; open: (id: string) => void }) {
  if (!boats.length) return <p className="quiet">No boats in build</p>;
  return (
    <div className="scroll boats">
      <table>
        <thead><tr><th scope="col">Boat</th>{COLUMNS.map((c) => <th key={c} scope="col" className="c">{c}</th>)}<th scope="col" className="c kp">Key parts received</th></tr></thead>
        <tbody>{boats.map((b) => {
          const at = COLUMNS.indexOf(b.stage as (typeof COLUMNS)[number]);
          return (
            <tr key={b.id} onClick={() => open(b.id)}>
              <th scope="row"><button type="button"><span className="hull">{hull(b.id)}</span><span className="sub clip">{buyer(b)}</span></button></th>
              {b.cells.map((c, i) => <td key={COLUMNS[i]}><CellBox cell={c} now={i === at} passed={i < at} /></td>)}
              <td><div className="kpcell"><Progress {...b.keyParts} /><span className="lateslot"><Late n={b.keyParts.late} /></span></div></td>
            </tr>
          );
        })}</tbody>
      </table>
    </div>
  );
}

export function Laminating({ data }: { data: Boats }) {
  const max = Math.max(1, ...data.laminating.map((l) => l.days ?? 0));
  return (
    <>
      <div className="scroll lam">
        {!data.laminating.length && <p className="quiet">Nothing marked in progress</p>}
        {data.laminating.map((l) => (
          <div key={l.boat + l.part}>
            <span className="lamname"><b>{l.part}</b> <span className="sub">{hull(l.boat)}</span></span>
            <span className="lambar"><i style={{ width: `${(l.days ?? 0) / max * 100}%` }} /></span>
            <span className="num">{l.days === null ? 'no date' : `${l.days} ${l.days === 1 ? 'day' : 'days'}`}</span>
          </div>
        ))}
      </div>
      {data.ahead.length > 0 && <div className="ahead"><span>Not on the line yet</span><div>{data.ahead.slice(0, 4).map((a) => <span key={a.boat}><b>{hull(a.boat)}</b> {a.done}/{a.total}</span>)}</div></div>}
    </>
  );
}

export function DeptChips({ value, set, small }: { value: Dept | 'All'; set: (d: Dept | 'All') => void; small?: boolean }) {
  return <div className={small ? 'chips small' : 'chips'}>{(['All', ...DEPTS] as const).map((d) => <button type="button" key={d} aria-pressed={value === d} onClick={() => set(d)}>{d}</button>)}</div>;
}
export function FeedRows({ items, now, onPhoto, hideBoat, fresh }: { items: FeedItem[]; now: Date; onPhoto: (f: FeedItem) => void; hideBoat?: boolean; fresh?: Set<string> }) {
  if (!items.length) return <p className="quiet">No recent activity</p>;
  return (
    <div className="scroll feed">{items.map((f) => {
      const isNew = !!fresh?.has(f.id);
      const inside = <>{!hideBoat && <b>{hull(f.boat)}</b>}<span className="what">{f.text}</span>{isNew && <span className="newtag">New</span>}{f.photos && <Camera />}<span className="sub">{when(f.at, now)}</span></>;
      const cls = isNew ? 'fresh' : undefined;
      return f.photos ? <button type="button" key={f.id} className={cls} onClick={() => onPhoto(f)} aria-label={`Photos: ${hull(f.boat)} ${f.text}`}>{inside}</button> : <div key={f.id} className={cls}>{inside}</div>;
    })}</div>
  );
}
const Camera = () => <svg className="cam" width="20" height="17" viewBox="0 0 20 17" aria-hidden="true"><path d="M1 4h4l2-3h6l2 3h4v12H1z" fill="none" stroke="currentColor" strokeWidth="1.8" /><circle cx="10" cy="9.5" r="3.4" fill="none" stroke="currentColor" strokeWidth="1.8" /></svg>;

export const SERIES = [['glass', 'Glass Shop'], ['assembly', 'Assembly'], ['qc', 'QC']] as const;
export function Ranges({ value, set, hasQc }: { value: number; set: (n: number) => void; hasQc: boolean }) {
  return (
    <div className="between">
      <div className="legend">{SERIES.filter(([k]) => k !== 'qc' || hasQc).map(([k, n]) => <span key={k}><i className={k} />{n}</span>)}</div>
      <div className="chips small">{[14, 30, 60, 90].map((n) => <button type="button" key={n} aria-pressed={n === value} aria-label={`${n} days`} onClick={() => set(n)}>{n}d</button>)}</div>
    </div>
  );
}

export function ThroughputChart({ data, range, pick }: { data: Throughput; range: number; pick: (date: string) => void }) {
  const W = 480, H = 208, L = 30, B = H - 24, days = data.days.slice(-range);
  const top = Math.max(5, ...days.map((d) => d.glass + d.assembly + d.qc));
  const tick = top <= 10 ? 5 : top <= 30 ? 10 : top <= 60 ? 20 : 50;
  const step = (W - L) / days.length, bar = Math.min(24, Math.max(2, step * 0.7)), y = (v: number) => (B - 8) * v / top;
  const every = range <= 14 ? 2 : range <= 30 ? 7 : range <= 60 ? 14 : 21;
  return (
    <svg className="chart" viewBox={`0 0 ${W} ${H}`} role="group" aria-label={`Jobs completed per day, last ${range} days`}>
      {Array.from({ length: Math.floor(top / tick) + 1 }, (_, i) => i * tick).map((g) => <g key={g}><line x1={L} x2={W} y1={B - y(g)} y2={B - y(g)} /><text x={L - 8} y={B - y(g) + 5} textAnchor="end">{g}</text></g>)}
      {days.map((d, i) => {
        const x = L + i * step, sum = d.glass + d.assembly + d.qc;
        let base = 0;
        return (
          <g key={d.date}>
            {SERIES.map(([k]) => {
              const v = d[k];
              if (!v) return null;
              const h = y(v), from = base;
              base += v;
              return <rect key={k} className={k} x={x + (step - bar) / 2} width={bar} y={B - y(from) - h} height={Math.max(1, h - (from ? 2 : 0))} />;
            })}
            {(days.length - 1 - i) % every === 0 && i > 0 && <text x={Math.min(W - 22, x + step / 2)} y={H - 4} textAnchor="middle">{shortDay(d.date)}</text>}
            {sum > 0 && <rect className="hit" x={x} width={step} y={0} height={B} tabIndex={0} role="button" aria-label={`${shortDay(d.date)}: ${sum} jobs`} onClick={() => pick(d.date)} onKeyDown={(e) => { if (e.key === 'Enter') pick(d.date); }}><title>{`${shortDay(d.date)}: ${sum} jobs`}</title></rect>}
          </g>
        );
      })}
    </svg>
  );
}

export function WaitingCount({ data, open }: { data: Customers['waiting']; open: () => void }) {
  const rows: [number, Badge][] = [[data.isNew, 'New'], [data.noReply, 'No reply'], [data.reply, 'Needs reply']];
  return (
    <button type="button" className="waiting" onClick={open} aria-label="Show who is waiting on us">
      <span className="big">{data.isNew + data.noReply + data.reply}</span>
      <span className="badges">{rows.filter(([n]) => n > 0).map(([n, b]) => <span key={b}><b>{n}</b><BadgeTag badge={b} /></span>)}</span>
    </button>
  );
}
export function CompareTiles({ rows }: { rows: Compare[] }) {
  return (
    <div className="tiles">{rows.map((c) => (
      <div key={c.label} className="tile">
        <span className="sub">{c.label}</span>
        <span className="pair"><span className="mid">{c.now.toLocaleString('en-US')}</span>{c.pct !== null && <b>{c.pct > 0 ? '▲' : c.pct < 0 ? '▼' : ''} {Math.abs(c.pct)}%</b>}</span>
        <span className="sub small">{c.note ?? `${c.prevLabel}: ${c.prev}`}</span>
      </div>
    ))}</div>
  );
}
export function Activity({ people, now, days, open, wide }: { people: Person[]; now: Date; days: number; open: (id: string) => void; wide?: boolean }) {
  const today = easternDay(now), shown = people.filter((p) => daysBetween(easternDay(new Date(p.at)), today) < days);
  if (!shown.length) return <p className="quiet">No activity in the last {days} days</p>;
  return (
    <div className={wide ? 'scroll people wide' : 'scroll people'}>{shown.map((p) => (
      <button type="button" key={p.id} onClick={() => open(p.id)}>
        <span className="who"><span className="name">{p.name}{p.model && <em>{p.model}</em>}</span><span className="sub clip">{when(p.at, now)} · {p.text}</span></span>
        <BadgeTag badge={p.badge} />
      </button>
    ))}</div>
  );
}

export function MarketingBody({ data }: { data: Marketing | null }) {
  const accounts = data?.accounts ?? ['YouTube', 'Instagram', 'Facebook'].map((name) => ({ name, value: null, unit: 'followers, views' }));
  const web = data?.web;
  const max = Math.max(1, ...(web?.byDay ?? [])), n = web?.byDay.length ?? 0;
  const pts = (web?.byDay ?? []).map((v, i) => `${(4 + i * 306 / Math.max(1, n - 1)).toFixed(1)},${(74 - v / max * 64).toFixed(1)}`);
  return (
    <div className="marketing">
      {accounts.map((a) => <div key={a.name} className="tile acct"><span className="sub">{a.name}</span>{a.value === null ? <b className="none">Not connected</b> : <span className="mid">{a.value.toLocaleString('en-US')}</span>}<span className="sub small">{a.unit}</span></div>)}
      {web ? (
        <>
          <div className="visits"><span className="mid">{web.visits.toLocaleString('en-US')}</span><span className="sub">website visits this month</span>{web.sample && <span className="sample">Sample numbers</span>}</div>
          <svg className="line" viewBox="0 0 320 78" role="img" aria-label="Website visits per day"><polygon points={`4,74 ${pts.join(' ')} 310,74`} /><polyline points={pts.join(' ')} /></svg>
          <div className="actions"><span><b>{web.builder}</b> builder clicks</span><span><b>{web.taps}</b> phone and email taps</span><span><b>{web.forms}</b> contact forms</span></div>
        </>
      ) : <div className="tile acct"><span className="sub">Website</span><b className="none">Not connected</b><span className="sub small">visits, builder clicks, calls, forms</span></div>}
    </div>
  );
}
