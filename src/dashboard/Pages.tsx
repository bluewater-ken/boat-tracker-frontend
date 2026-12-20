// The screens behind a tap: a boat, a person, the lists, a day's jobs, photos.
import { useEffect, useState, type ReactNode } from 'react';
import type { Live } from './Dashboard';
import { getPhotos } from './live.ts';
import { Activity, BadgeTag, CompareTiles, DeptChips, FeedRows, Late, Panel, Progress, SERIES } from './parts';
import { shortDay, weekday, when } from './dates.ts';
import { buyer, COLUMNS, hull } from './types.ts';
import type { Boat, Customers, Dept, FeedItem, History, KeyPart, LamPart, Person, Photo, Throughput } from './types.ts';

function Top({ back, children }: { back: () => void; children: ReactNode }) {
  return <div className="top"><button type="button" className="back" onClick={back}><svg width="12" height="18" viewBox="0 0 12 18" aria-hidden="true"><path d="M10 2 2 9l8 7" fill="none" stroke="currentColor" strokeWidth="2.4" /></svg>Back</button>{children}</div>;
}

const lamWords = (p: LamPart) => {
  if (p.status === 'In Progress') return p.start ? `Since ${shortDay(p.start)}` : 'No start date';
  return p.end ? `Finished ${shortDay(p.end)}` : '';
};
const LAM: Record<string, string> = { 'Complete/On Mold': 'Done, on the mold', Complete: 'Done', 'In Progress': 'Laminating', 'Mold Open': 'Mold open', 'Mold Unavailable': 'Mold not available', 'Not Started': 'Not started' };

export function BoatPage({ boat, feed, now, back, onPhoto }: { boat: Boat; feed: Live<FeedItem[]>; now: Date; back: () => void; onPhoto: (f: FeedItem) => void }) {
  const [open, setOpen] = useState<string | null>(null);
  const glass = boat.cells[0];
  return (
    <main className="page">
      <Top back={back}>
        <span className="title">{hull(boat.id)}</span>
        <span className="who2"><b>{buyer(boat)}</b><span className="sub">{boat.model}</span></span>
        <ol className="steps">{COLUMNS.filter((c) => c !== 'Consoles').map((c) => <li key={c} aria-current={c === boat.stage ? 'step' : undefined}>{c}</li>)}</ol>
      </Top>
      <div className="row grow">
        <Panel title="Checklists" className="w470">
          {!boat.stations?.length ? <p className="quiet">No checklists yet</p> : (
            <div className="scroll stations">{boat.stations.map((s) => (
              <div key={s.name}>
                <button type="button" aria-expanded={open === s.name} onClick={() => setOpen(open === s.name ? null : s.name)}>
                  <span className="sname">{s.name}<em>{open === s.name ? 'Hide' : s.done < s.total ? `${s.total - s.done} left` : 'Done'}</em></span><Progress {...s} />
                </button>
                {open === s.name && <ul>{s.open.length ? s.open.map((o, i) => <li key={i}>{o}</li>) : <li className="sub">{'Nothing left'}</li>}</ul>}
              </div>
            ))}</div>
          )}
        </Panel>
        <Panel title="Lamination" className="w400" right={glass && glass !== 'done' ? <span className="count">{glass.done}/{glass.total}</span> : undefined}>
          {boat.lamination && <div className="scroll rows">{boat.lamination.map((p) => <div key={p.part}><b>{p.part}</b><span className="r"><span>{LAM[p.status] ?? p.status}</span><span className="sub">{lamWords(p)}</span></span></div>)}</div>}
        </Panel>
        <Panel title="Key parts" className="grow" right={<span className="pair2"><Late n={boat.keyParts.late} /><span className="count">{boat.keyParts.done}/{boat.keyParts.total}</span></span>}>
          {boat.parts && <PartsTable parts={boat.parts} />}
        </Panel>
        <Panel title="Recent activity" className="w400" live={feed} source="BOSS">
          {feed.data && <FeedRows items={feed.data.filter((f) => f.boat === boat.id).slice(0, 40)} now={now} onPhoto={onPhoto} hideBoat />}
        </Panel>
      </div>
    </main>
  );
}
function PartsTable({ parts }: { parts: KeyPart[] }) {
  return (
    <div className="scroll parts"><table>
      <thead><tr><th scope="col">Part</th><th scope="col">Status</th><th scope="col">Ordered</th><th scope="col">Expected</th><th scope="col">Received</th></tr></thead>
      <tbody>{parts.map((p, i) => (
        <tr key={p.part + i} className={p.status === 'Received' ? 'got' : ''}>
          <th scope="row">{p.part}</th>
          <td><span className="tags">{p.late ? <Late n={1} text="Late" /> : p.status === 'Not Ordered' ? 'Not ordered' : p.status}{p.partial && <span className="outline">Partial</span>}{p.asap && <span className="warn">Order ASAP</span>}</span></td>
          <td>{shortDay(p.ordered)}</td><td>{shortDay(p.expected)}</td><td>{shortDay(p.received)}</td>
        </tr>
      ))}</tbody>
    </table></div>
  );
}

// A person's whole history from Compass (BRD C5), newest first, money taken out.
export function PersonPage({ person, now, back, load }: { person: Person; now: Date; back: () => void; load: (id: string) => Promise<History> }) {
  const [got, setGot] = useState<History | 'failed' | null>(null);
  useEffect(() => {
    let on = true;
    load(person.id).then((h) => { if (on) setGot(h); }, () => { if (on) setGot('failed'); });
    return () => { on = false; };
  }, [person.id, load]);
  return (
    <main className="page">
      <Top back={back}><span className="title name">{person.name}</span><span className="who2"><b>{person.model}</b></span><BadgeTag badge={person.badge} /></Top>
      <Panel title="History" className="grow" right={<span className="sub">Newest first</span>}>
        {got === null ? <p className="quiet">Loading</p> : got === 'failed' ? <p className="quiet">Compass did not answer. Go back and try again.</p> : (
          <div className="scroll history">{got.items.map((h, i) => <div key={i} className={h.theirs ? 'theirs' : ''}><span className="sub">{when(h.at, now)}</span><p>{h.text}</p></div>)}</div>
        )}
      </Panel>
    </main>
  );
}

export function PeoplePage({ data, now, startWaiting, back, open }: { data: Customers; now: Date; startWaiting: boolean; back: () => void; open: (id: string) => void }) {
  const [show, setShow] = useState<'14' | '60' | 'waiting'>(startWaiting ? 'waiting' : '14');
  const people = show === 'waiting' ? data.people.filter((p) => p.badge) : data.people;
  return (
    <main className="page">
      <Top back={back}><span className="title">{show === 'waiting' ? 'Waiting on us' : 'Customer activity'}</span>
        <div className="chips">{([['14', 'Last 14 days'], ['60', 'Last 60 days'], ['waiting', 'Waiting on us']] as const).map(([k, n]) => <button type="button" key={k} aria-pressed={show === k} onClick={() => setShow(k)}>{n}</button>)}</div>
        {data.note && <span className="sub">{data.note}</span>}
      </Top>
      <Panel title="Open deals" className="grow" right={<span className="sub">Newest first</span>}><Activity people={people} now={now} days={show === '14' ? 14 : 60} open={open} wide /></Panel>
    </main>
  );
}

export function LeadsPage({ data, back }: { data: Customers; back: () => void }) {
  const { byDay, sources, compare, note } = data.leads;
  const most = Math.max(1, ...byDay.map((d) => d.count)), top = Math.max(1, ...sources.map((s) => s.count));
  return (
    <main className="page">
      <Top back={back}><span className="title">New leads</span>{note && <span className="sub">{note}</span>}</Top>
      <div className="row grow">
        <Panel title="By day" className="grow"><div className="columns">{byDay.map((d) => <div key={d.date}><b>{d.count}</b><i style={{ height: `${d.count / most * 78}%` }} /><span className="sub">{weekday(d.date)}<br />{shortDay(d.date)}</span></div>)}</div></Panel>
        <Panel title="Where they came from" className="w520"><div className="scroll bars">{sources.map((s) => <div key={s.name}><span>{s.name}</span><span><i style={{ width: `${s.count / top * 85}%` }} /><b>{s.count}</b></span></div>)}</div></Panel>
        <Panel title="Compared" className="w520"><CompareTiles rows={compare} /></Panel>
      </div>
    </main>
  );
}

export function FeedPage({ feed, fresh, now, dept, setDept, back, onPhoto }: { feed: FeedItem[]; fresh: Set<string>; now: Date; dept: Dept | 'All'; setDept: (d: Dept | 'All') => void; back: () => void; onPhoto: (f: FeedItem) => void }) {
  return (
    <main className="page big">
      <Top back={back}><span className="title">Shop feed</span><DeptChips value={dept} set={setDept} /></Top>
      <Panel title={dept === 'All' ? 'All departments' : dept} className="grow" right={<span className="sub">Tap a line with a camera for its photos</span>}><FeedRows items={feed.filter((f) => dept === 'All' || f.dept === dept).slice(0, 300)} now={now} onPhoto={onPhoto} fresh={fresh} /></Panel>
    </main>
  );
}

function Box({ title, close, children, wide }: { title: string; close: () => void; children: ReactNode; wide?: boolean }) {
  return (
    <div className="shade" onClick={close}>
      <div role="dialog" aria-modal="true" aria-label={title} className={wide ? 'box wide' : 'box'} onClick={(e) => e.stopPropagation()}>
        <div className="head"><h2>{title}</h2><button type="button" className="back" autoFocus onClick={close}>Close</button></div>
        {children}
      </div>
    </div>
  );
}
export function DayJobs({ date, data, close }: { date: string; data: Throughput; close: () => void }) {
  const d = data.days.find((x) => x.date === date), listed = !!data.jobsFrom && date >= data.jobsFrom;
  const jobs = listed ? data.jobs.filter((j) => j.date === date) : [];
  const boats = [...new Set(jobs.map((j) => j.boat))].sort();
  return (
    <Box title={`Jobs finished ${weekday(date)}, ${shortDay(date)}`} close={close}>
      <div className="legend">{SERIES.filter(([k]) => k !== 'qc' || data.hasQc).map(([k, n]) => <span key={k}><i className={k} />{n} <b>{d?.[k] ?? 0}</b></span>)}</div>
      {!jobs.length ? <p className="quiet">Job list not available</p> : <div className="scroll jobs">{boats.map((b) => <div key={b}><h3>{hull(b) || 'No boat'}</h3><ul>{jobs.filter((j) => j.boat === b).map((j, i) => <li key={i}><i className={j.dept} />{j.text}</li>)}</ul></div>)}</div>}
    </Box>
  );
}
export function PhotoBox({ item, close }: { item: FeedItem; close: () => void }) {
  const [list, setList] = useState<Photo[] | 'failed' | null>(null);
  const [i, setI] = useState(0);
  useEffect(() => {
    let on = true;
    getPhotos(item.id).then((p) => { if (on) setList(p); }, () => { if (on) setList('failed'); });
    return () => { on = false; };
  }, [item.id]);
  const photos = Array.isArray(list) ? list : [], p = photos[i];
  return (
    <Box title={`${hull(item.boat)} · ${item.text}`} close={close} wide>
      {list === null ? <p className="quiet">Loading photos</p> : list === 'failed' ? <p className="quiet">The photos did not load. Close this and try again.</p> : !p ? <p className="quiet">No photos found</p> : (
          <>
            <div className="photo"><img src={p.full} alt={item.text} /></div>
            <div className="between"><button type="button" className="back" disabled={photos.length < 2} onClick={() => setI((i + photos.length - 1) % photos.length)}>Previous</button><span className="sub">{i + 1} of {photos.length}{p.by ? ` · ${p.by}` : ''}</span><button type="button" className="back" disabled={photos.length < 2} onClick={() => setI((i + 1) % photos.length)}>Next</button></div>
          </>
        )}
    </Box>
  );
}
