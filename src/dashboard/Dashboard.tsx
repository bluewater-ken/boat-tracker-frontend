import { useCallback, useEffect, useRef, useState } from 'react';
import { BoatPage, DayJobs, FeedPage, LeadsPage, PeoplePage, PersonPage, PhotoBox } from './Pages';
import { Activity, BoatTable, CompareTiles, DeptChips, FeedRows, Laminating, MarketingBody, Panel, Ranges, ThroughputChart, WaitingCount } from './parts';
import { getShop } from './live.ts';
import logo from './logo.png';
import { clock, shortDay, timeOnly } from './dates.ts';
import type { Boats, Customers, Dept, FeedItem, Marketing, Section, Throughput } from './types.ts';

// Starting points from the BRD, to adjust once it is running (S2, S3).
const REFRESH = 5 * 60_000;
const IDLE = 2 * 60_000;

/** The last good answer is kept on screen while a section is failing (S4). */
export interface Live<T> { data: T | null; at: string | null; off: boolean; fails: number }
const EMPTY = { data: null, at: null, off: false, fails: 0 };
export const notLive = (s: Live<unknown>) => s.fails >= 2 || (s.fails > 0 && !s.data);

function next<T>(was: Live<T>, got: Section<T>): Live<T> {
  if (got.state === 'ok') return { data: got.data, at: got.at, off: false, fails: 0 };
  if (got.state === 'off') return { data: null, at: null, off: true, fails: 0 };
  return { ...was, off: false, fails: was.fails + 1 };
}


type View = { at: 'main' } | { at: 'boat'; id: string } | { at: 'person'; id: string } | { at: 'people'; waiting: boolean } | { at: 'leads' } | { at: 'feed' };
const MAIN: View = { at: 'main' };

export default function Dashboard() {
  const [boats, setBoats] = useState<Live<Boats>>(EMPTY);
  const [feed, setFeed] = useState<Live<FeedItem[]>>(EMPTY);
  const [through, setThrough] = useState<Live<Throughput>>(EMPTY);
  // Compass and the marketing accounts are not connected yet, and say so on screen.
  const [cust] = useState<Live<Customers>>({ ...EMPTY, off: true });
  const [mkt] = useState<Live<Marketing>>({ ...EMPTY, off: true });
  const [view, setView] = useState<View>(MAIN);
  const [dept, setDept] = useState<Dept | 'All'>('All');
  const [range, setRange] = useState(30);
  const [day, setDay] = useState<string | null>(null);
  const [photo, setPhoto] = useState<FeedItem | null>(null);
  const [now, setNow] = useState<Date | null>(null);
  const box = useRef<HTMLDivElement>(null);

  const home = useCallback(() => { setView(MAIN); setDay(null); setPhoto(null); }, []);

  useEffect(() => {
    let on = true;
    const shop = async () => {
      const r = await getShop();
      if (!on) return;
      setBoats((s) => next(s, r.boats)); setFeed((s) => next(s, r.feed)); setThrough((s) => next(s, r.throughput));
    };
    void shop();
    const a = setInterval(() => void shop(), REFRESH);
    return () => { on = false; clearInterval(a); };
  }, []);

  useEffect(() => {
    const tick = () => setNow(new Date());
    const first = setTimeout(tick, 0), t = setInterval(tick, 10_000);
    return () => { clearTimeout(first); clearInterval(t); };
  }, []);

  // Once a night it reloads to pick up a new version, but only if the site answers,
  // so an internet outage never leaves a browser error page on the wall.
  useEffect(() => {
    const started = Date.now();
    const t = setInterval(() => {
      if (new Date().getHours() !== 4 || Date.now() - started < 2 * 60 * 60_000) return;
      fetch('/dashboard/', { cache: 'no-store' }).then((r) => { if (r.ok) location.reload(); }, () => {});
    }, 10 * 60_000);
    return () => clearInterval(t);
  }, []);

  // Left alone for two minutes, it goes back to the main screen.
  useEffect(() => {
    let t: ReturnType<typeof setTimeout>;
    const reset = () => { home(); setDept('All'); setRange(30); };
    const touch = () => { clearTimeout(t); t = setTimeout(reset, IDLE); };
    const kinds = ['pointerdown', 'keydown', 'wheel', 'touchmove'] as const;
    touch();
    for (const k of kinds) window.addEventListener(k, touch, { passive: true });
    return () => { clearTimeout(t); for (const k of kinds) window.removeEventListener(k, touch); };
  }, [home]);

  useEffect(() => {
    const esc = (e: KeyboardEvent) => { if (e.key === 'Escape') { if (photo) setPhoto(null); else if (day) setDay(null); else home(); } };
    window.addEventListener('keydown', esc);
    return () => window.removeEventListener('keydown', esc);
  }, [photo, day, home]);

  // Drawn at 1920 by 1080 and scaled to whatever screen Ken picks, so it never scrolls.
  useEffect(() => {
    const fit = () => {
      const k = Math.min(innerWidth / 1920, innerHeight / 1080);
      if (box.current) box.current.style.transform = `translate(${(innerWidth - 1920 * k) / 2}px, ${(innerHeight - 1080 * k) / 2}px) scale(${k})`;
    };
    fit();
    window.addEventListener('resize', fit);
    return () => window.removeEventListener('resize', fit);
  }, []);

  const openBoat = (id: string) => setView({ at: 'boat', id });
  const openPerson = (id: string) => setView({ at: 'person', id });
  const boat = view.at === 'boat' ? boats.data?.boats.find((b) => b.id === view.id) : undefined;
  const person = view.at === 'person' ? cust.data?.people.find((p) => p.id === view.id) : undefined;
  const at = now ?? new Date(0);

  let body;
  if (view.at === 'boat' && boat) body = <BoatPage boat={boat} feed={feed} now={at} back={home} onPhoto={setPhoto} />;
  else if (view.at === 'person' && person) body = <PersonPage key={person.id} person={person} now={at} back={home} />;
  else if (view.at === 'people' && cust.data) body = <PeoplePage data={cust.data} now={at} startWaiting={view.waiting} back={home} open={openPerson} />;
  else if (view.at === 'leads' && cust.data) body = <LeadsPage data={cust.data} back={home} />;
  else if (view.at === 'feed' && feed.data) body = <FeedPage feed={feed.data} now={at} dept={dept} setDept={setDept} back={home} onPhoto={setPhoto} />;
  else body = (
    <main className="main">
      <div className="left">
        <Panel title="Boats in build" live={boats} source="BOSS" className="fixed" right={<span className="key"><i />Where the boat is now</span>}>
          {boats.data && <BoatTable boats={boats.data.boats} open={openBoat} />}
        </Panel>
        <div className="row grow">
          <Panel title="Throughput, jobs per day" live={through} source="BOSS" className="w520">
            {through.data && <><Ranges value={range} set={setRange} hasQc={through.data.hasQc} /><ThroughputChart data={through.data} range={range} pick={setDay} /></>}
          </Panel>
          <Panel title="Laminating now" live={boats} source="BOSS" className="w370">
            {boats.data && <Laminating data={boats.data} />}
          </Panel>
          <Panel title="Shop feed" live={feed} source="BOSS" className="grow" onTitle={() => setView({ at: 'feed' })}>
            {feed.data && <><DeptChips value={dept} set={setDept} small /><FeedRows items={feed.data.filter((f) => dept === 'All' || f.dept === dept).slice(0, 60)} now={at} onPhoto={setPhoto} /></>}
          </Panel>
        </div>
        <Panel title="Marketing" live={{ ...mkt, off: false }} source="Marketing" className="fixed" right={<span className="sub">{mkt.data?.through ? `Data through ${shortDay(mkt.data.through)}` : ''}</span>}>
          {(mkt.data || mkt.off) && <MarketingBody data={mkt.data} />}
        </Panel>
      </div>
      <div className="right">
        <Panel title="Waiting on us" live={cust} source="Compass" className="fixed" right={<span className="sub">Open deals, last 60 days</span>}>
          {cust.data && <WaitingCount data={cust.data.waiting} open={() => setView({ at: 'people', waiting: true })} />}
        </Panel>
        <Panel title="New leads" live={cust} source="Compass" className="fixed" onTitle={() => setView({ at: 'leads' })}>
          {cust.data && <><CompareTiles rows={cust.data.leads.compare} />{cust.data.leads.note && <span className="sub small">{cust.data.leads.note}</span>}</>}
        </Panel>
        <Panel title="Customer activity" live={cust} source="Compass" className="grow" onTitle={() => setView({ at: 'people', waiting: false })} right={<span className="sub">Last 14 days</span>}>
          {cust.data && <Activity people={cust.data.people} now={at} days={14} open={openPerson} />}
        </Panel>
      </div>
    </main>
  );

  return (
    <div ref={box} className="screen">
      <header>
        <button type="button" className="logo" onClick={home} aria-label="Main screen"><img src={logo} alt="Bluewater" /></button>
        <div className="times">
          <Updated name="Shop" s={boats} /><Updated name="Customers" s={cust} />
          <span className="clock">{now ? clock(at) : ''}</span>
        </div>
      </header>
      {body}
      {day && through.data && <DayJobs date={day} data={through.data} close={() => setDay(null)} />}
      {photo && <PhotoBox item={photo} close={() => setPhoto(null)} />}
    </div>
  );
}

function Updated({ name, s }: { name: string; s: Live<unknown> }) {
  if (s.off) return <span>{name}: not connected</span>;
  return <span>{s.at ? `${name} updated ${timeOnly(s.at)}` : s.fails ? `${name}: not live` : `${name}: loading`}</span>;
}
