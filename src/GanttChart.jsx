import { useState, useEffect, useRef } from 'react';
import { apiFetch } from './api';
import { useAuth } from './AuthContext';
import { canEdit } from './permissions';
import { ShowDeliveredToggle } from './boatFilter';
import NextDeliveryRow, { NextSlotLines, NextSlotTags, useNextDelivery } from './NextDeliveryRow';
import './GanttChart.css';

// Timeline — the self-maintaining production Gantt (see TIMELINE_SPEC.md).
// The backend projector computes everything (norms, cascade, fills, waits); this component
// just draws the payload and handles Ken's controls: draft-mode row drag (Save/Discard),
// pins & holds, target diamonds, slots. Degrades to a notice until the backend brief runs.

const DAY = 86400000;
const parseD = (s) => new Date(String(s).slice(0, 10) + 'T00:00:00');
// An unpinned stage on a delivered boat arrives as { start: null, end: null, kind: 'no-data' }.
// It has no dates on purpose (a pin is the only real date), so every date-driven calculation
// must skip it rather than render NaN.
const hasDates = (seg) => !!(seg && seg.start != null && seg.end != null);
const fmtShort = (d) => d.toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
const daysBetween = (a, b) => Math.round((b - a) / DAY) + 1;
// Step by calendar days, not by 24 hours. Adding milliseconds lands at 11pm the night before once
// the clocks go back, and every date read off it after that is a day early.
const addDays = (d, n) => { const r = new Date(d); r.setDate(r.getDate() + n); return r; };

const STAGE_COLOR = (name) => {
  const n = (name || '').toLowerCase();
  if (n.includes('glass')) return '#D8443F';
  if (n.includes('back')) return '#E89A2B';
  if (n.includes('front')) return '#D6B33A';
  if (n.includes('qc') || n.includes('quality')) return '#3A8BB0';
  return '#2E92D6';
};

// Projected delivery + on-pace/behind, surfaced in the sticky left column so the
// key status reads without scrolling out to the end of the bars.
function deliveryStatus(g) {
  const segs = g.segments || [];
  const projStr = g.projected_end || (segs.length ? segs[segs.length - 1].end : null);
  if (!projStr) return null;
  const proj = fmtShort(parseD(projStr));
  if (!g.target_date) return <span className="gantt-deliv"><span className="gantt-deliv-arrow">→</span> {proj} <span className="gantt-deliv-muted">· no target</span></span>;
  if (g.behind_days > 0) return <span className="gantt-deliv"><span className="gantt-deliv-arrow">→</span> {proj} <b className="gantt-behindtag">· ▲ {g.behind_days}d behind</b></span>;
  return <span className="gantt-deliv"><span className="gantt-deliv-arrow">→</span> {proj} <span className="gantt-onpace">· on pace</span></span>;
}

// Glass Shop fill mirrors the Lamination tab: every standard glass job counts toward the total,
// missing ones are "not done yet" (only N/A drops out). The backend fill counts only the lamination
// rows that exist, so a boat with 3 of ~13 jobs entered reads 3/3 = 100%. Recompute it here from
// /api/lamination so the Timeline bar matches the Lamination tab and the Assembly board.
const GLASS_TASKS = ['Glass Kit', 'Hull', 'T Top', 'Liner', 'Ring', 'Baitwell', 'Leaning Post', 'Console', 'Console Face', 'Hatches', 'Boxes', 'Grid', 'Other'];
const glassDone = (task, status) => (task === 'Glass Kit' ? ['Complete'] : ['Complete/On Mold', 'Pulled']).includes(status || '');
const glassShopFill = (lamRows, boatKey) => {
  const byTask = {};
  for (const r of lamRows || []) if (r.boat_id === boatKey) byTask[r.task_name] = r;
  let done = 0, total = 0;
  for (const t of GLASS_TASKS) {
    const r = byTask[t];
    if (r && r.na) continue;          // N/A drops out; a missing task stays and counts as not-done
    total++;
    if (glassDone(t, r && r.status)) done++;
  }
  return total ? { pct: Math.round(100 * done / total), note: `${done}/${total} items` } : null;
};
// Overwrite each group's in-progress Glass Shop fill with the full-list count.
const fixGlassFills = (groups, lamRows) => (groups || []).map((g) => {
  if (!g.segments) return g;
  let changed = false;
  const segments = g.segments.map((s) => {
    if (s.name !== 'Glass Shop') return s;
    if (!(s.kind === 'current' || (s.kind === 'pinned' && s.fill_pct != null))) return s;
    const f = glassShopFill(lamRows, g.key);
    if (!f) return s;
    changed = true;
    return { ...s, fill_pct: f.pct, fill_note: f.note };
  });
  return changed ? { ...g, segments } : g;
});

function GanttChart({ onManageBoats }) {
  const { user } = useAuth();
  // Timeline edit controls (drag/pin/hold, add slot) require gantt = Edit.
  const isOps = canEdit(user, 'gantt');

  const [data, setData] = useState(null);     // saved payload (null = backend not set up)
  const nd = useNextDelivery();                // the "Next slot" dates: a line on the chart + the row below
  const [preview, setPreview] = useState(null); // draft payload from POST /preview
  const [draft, setDraft] = useState(null);   // draft order (array of keys) | null
  const [previewFailed, setPreviewFailed] = useState(false);
  const [loading, setLoading] = useState(true);
  const [zoom, setZoom] = useState('weeks');
  const [open, setOpen] = useState({});
  const [dragKey, setDragKey] = useState(null);
  const [editor, setEditor] = useState(null); // {type:'pin'|'target'|'slot', ...}
  const [lamRows, setLamRows] = useState([]);     // /api/lamination — feeds Glass Shop items
  const [asmRows, setAsmRows] = useState([]);     // /api/assembly rows — feed Back/Front/QC items
  const [itemsPop, setItemsPop] = useState(null);
  // Delivered boats. Always fetched (?delivered=1 appends them AFTER the actives with the
  // envelope unchanged) and shown only when the toggle is on. Off = today's exact payload, so
  // the drag/preview logic never sees a delivered key; on = instant, no refetch. Refs so
  // init() and the 60s auto-refresh see the live setting, not a stale closure.
  const [showDelivered, setShowDelivered] = useState(false);
  const [deliveredCount, setDeliveredCount] = useState(0);
  const showDelRef = useRef(false);
  const rawRef = useRef(null);
  const lamRef = useRef([]);           // /api/lamination, so applyView can correct the Glass Shop fill
  const applyView = () => {
    const raw = rawRef.current;
    if (!raw) { setData(null); return; }
    const groups = fixGlassFills(raw.groups || [], lamRef.current);
    setDeliveredCount(groups.filter((g) => g.delivered).length);
    setData(showDelRef.current ? { ...raw, groups } : { ...raw, groups: groups.filter((g) => !g.delivered) });
  };
  const onToggleDelivered = (v) => { showDelRef.current = v; setShowDelivered(v); applyView(); }; // { title, sub, groups:[{label, items:[{name,done}]}] }
  const [colW, setColW] = useState(() => {
    const v = +localStorage.getItem('gantt_colw');
    return v >= 150 && v <= 520 ? v : 260;
  });
  const [segDrag, setSegDrag] = useState(null); // live bar-drag: {gkey, name, mode, dDays}
  const scrollRef = useRef(null);
  const didAutoScroll = useRef(false);
  const panRef = useRef({ suppress: false }); // suppress the click a pan-drag would fire

  // Hand-pan: dragging empty chart space (not a bar/handle) pans the view. No toggle
  // — grab-drag on the lanes; a real drag suppresses the click so it won't also
  // toggle a row.
  const beginPan = (e) => {
    const el = scrollRef.current;
    if (!el || e.button !== 0) return;
    const t = e.target;
    if (!t.closest('.gantt-lane')) return;            // only from the chart area
    if (t.closest('.gantt-bar, .gantt-rsz')) return;  // bars own their drags
    const x0 = e.clientX, y0 = e.clientY, sl = el.scrollLeft, st = el.scrollTop;
    let moved = false;
    el.classList.add('panning');
    const onMove = (ev) => {
      const dx = ev.clientX - x0, dy = ev.clientY - y0;
      if (Math.abs(dx) > 4 || Math.abs(dy) > 4) moved = true;
      el.scrollLeft = sl - dx; el.scrollTop = st - dy;
    };
    const onUp = () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
      el.classList.remove('panning');
      if (moved) { panRef.current.suppress = true; setTimeout(() => { panRef.current.suppress = false; }, 0); }
    };
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
  };

  useEffect(() => {
    init();
    const t = setInterval(() => { if (!draftRef.current) init(true); }, 60000);
    return () => clearInterval(t);
  }, []);
  const draftRef = useRef(null);
  useEffect(() => { draftRef.current = draft; }, [draft]);

  const init = async (quiet) => {
    try {
      if (!quiet) setLoading(true);
      // Timeline drives the chart; lamination + assembly let a stage's "7/9 items"
      // expand into WHICH items are done (sources verified to match the fills exactly).
      const [r, lam, asm] = await Promise.all([
        apiFetch('/api/timeline?delivered=1').catch(() => null),
        apiFetch('/api/lamination').then(x => (x.ok ? x.json() : [])).catch(() => []),
        apiFetch('/api/assembly').then(x => (x.ok ? x.json() : null)).catch(() => null),
      ]);
      rawRef.current = r && r.ok ? await r.json() : null;
      lamRef.current = lam || [];
      applyView();
      setLamRows(lam || []);
      setAsmRows(asm?.rows || []);
    } finally { if (!quiet) setLoading(false); }
  };

  // ---------- draft mode ----------
  const runPreview = async (order) => {
    try {
      const r = await apiFetch('/api/timeline/preview', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ order }),
      });
      if (!r.ok) throw new Error();
      const p = await r.json();
      if (!p || !Array.isArray(p.groups)) throw new Error(); // demo-mode fake OK etc.
      p.groups = fixGlassFills(p.groups, lamRef.current);
      setPreview(p); setPreviewFailed(false);
    } catch { setPreview(null); setPreviewFailed(true); }
  };
  const startDrop = (targetKey) => {
    if (!dragKey || dragKey === targetKey) { setDragKey(null); return; }
    const order = shownGroups().map(g => g.key);
    const from = order.indexOf(dragKey), to = order.indexOf(targetKey);
    if (from < 0 || to < 0) { setDragKey(null); return; }
    order.splice(to, 0, order.splice(from, 1)[0]);
    setDragKey(null);
    setDraft(order);
    runPreview(order);
  };
  const saveDraft = async () => {
    try {
      const r = await apiFetch('/api/timeline/order', {
        method: 'PUT', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ order: draft }),
      });
      if (!r.ok) throw new Error();
      setDraft(null); setPreview(null); setPreviewFailed(false);
      init(true);
    } catch { alert('Failed to save the new order.'); }
  };
  const discardDraft = () => { setDraft(null); setPreview(null); setPreviewFailed(false); init(true); };

  // ---------- editors ----------
  const guardDraft = () => {
    if (draft) { alert('Save or discard your draft order first.'); return true; }
    return false;
  };
  const saveTarget = async () => {
    try {
      const r = await apiFetch(`/api/timeline/target/${encodeURIComponent(editor.key)}`, {
        method: 'PUT', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ target_date: editor.date || null }),
      });
      if (!r.ok) throw new Error();
      setEditor(null); init(true);
    } catch { alert('Failed to save target.'); }
  };
  const savePin = async () => {
    const e = editor;
    if (!e.end) { alert('End date is required.'); return; }
    if (e.kind === 'pin' && (!e.start || e.end < e.start)) { alert('Check the dates.'); return; }
    try {
      const r = await apiFetch('/api/timeline/pins', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ group_key: e.key, stage: e.stage, kind: e.kind, start_date: e.kind === 'pin' ? e.start : null, end_date: e.end }),
      });
      if (!r.ok) throw new Error();
      setEditor(null); init(true);
    } catch { alert('Failed to save pin.'); }
  };
  const unpin = async (pinId) => {
    try {
      const r = await apiFetch(`/api/timeline/pins/${pinId}`, { method: 'DELETE' });
      if (!r.ok) throw new Error();
      setEditor(null); init(true);
    } catch { alert('Failed to unpin.'); }
  };
  const addSlot = async () => {
    if (!editor.title?.trim()) return;
    try {
      const r = await apiFetch('/api/timeline/slots', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ title: editor.title.trim(), model: editor.model || null }),
      });
      if (!r.ok) throw new Error();
      setEditor(null); init(true);
    } catch { alert('Failed to add slot.'); }
  };
  const deleteSlot = async (key) => {
    if (!window.confirm('Remove this planning slot?')) return;
    try {
      const r = await apiFetch(`/api/timeline/slots/${key.replace('slot:', '')}`, { method: 'DELETE' });
      if (!r.ok) throw new Error();
      init(true);
    } catch { alert('Failed to remove slot.'); }
  };

  // ---------- first-column resize (drag the handle on the "Boat" header edge) ----------
  const beginColResize = (e) => {
    e.preventDefault(); e.stopPropagation();
    const x0 = e.clientX, w0 = colW;
    const clamp = (v) => Math.max(150, Math.min(520, v));
    const onMove = (ev) => setColW(clamp(w0 + ev.clientX - x0));
    const onUp = (ev) => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
      localStorage.setItem('gantt_colw', String(clamp(w0 + ev.clientX - x0)));
    };
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
  };

  if (loading) return <div className="loading">Loading timeline...</div>;

  if (!data || !Array.isArray(data.groups)) {
    return (
      <div className="gantt-empty-state">
        <h2>Timeline</h2>
        <p>The scheduling engine isn't on the server yet. Run <b>BACKEND_TIMELINE_BRIEF.md</b> in a server
        session — it builds the projector, imports your monday.com plan, and this tab lights up with every
        boat's learned, self-updating schedule.</p>
      </div>
    );
  }

  const payload = (draft && preview) ? preview : data;
  const byKey = {}; for (const g of payload.groups) byKey[g.key] = g;
  const shownGroups = () => {
    if (draft) return draft.map(k => byKey[k]).filter(Boolean);
    return [...payload.groups].sort((a, b) => (a.queue_pos ?? 999) - (b.queue_pos ?? 999));
  };
  const groups = shownGroups();

  // ---------- axis ----------
  const today = parseD(payload.today || new Date().toISOString());
  let min = today, max = today;
  for (const g of groups) for (const s of (g.segments || [])) {
    if (!hasDates(s)) continue;
    const a = parseD(s.start), b = parseD(s.end);
    if (a < min) min = a;
    if (b > max) max = b;
  }
  for (const g of groups) if (g.target_date) { const t = parseD(g.target_date); if (t > max) max = t; }
  for (const d of [nd.dates?.small, nd.dates?.['36']]) if (d) { const t = parseD(d); if (t > max) max = t; } // keep the Next slot line on the chart
  min = addDays(min, -7);
  max = addDays(max, 14);
  min = addDays(min, -((min.getDay() + 6) % 7)); // snap to Monday

  const px = zoom === 'weeks' ? 11 : 3.2;
  const width = (Math.round((max - min) / DAY) + 1) * px;
  const x = (dstr) => Math.round((parseD(dstr) - min) / DAY) * px;
  const w = (s, e) => Math.max(px, (Math.round((parseD(e) - parseD(s)) / DAY) + 1) * px);
  const todayX = Math.round((today - min) / DAY) * px;

  // ---------- drag a bar to change its dates (saved as a pin) ----------
  // Where a dateless stage sits on the lane: the day after the previous dated stage; else a
  // week before the next dated one; else today. It places the "pin me" target and seeds the
  // editor's START only — it is never stored. The date is Ken's to set.
  const anchorFor = (g, s) => {
    const segs = g.segments || [];
    const i = segs.indexOf(s);
    // A run of dateless stages steps a nominal week apart in sequence, instead of all piling
    // onto the same x: counting back from the next dated stage, or forward from the previous.
    for (let j = i - 1; j >= 0; j--) if (hasDates(segs[j])) return shiftDate(segs[j].end, 1 + 7 * (i - j - 1));
    for (let j = i + 1; j < segs.length; j++) if (hasDates(segs[j])) return shiftDate(segs[j].start, -7 * (j - i));
    return String(payload.today || new Date().toISOString()).slice(0, 10);
  };
  const openPinEditor = (g, s) => {
    const d10 = (v) => (v == null ? '' : String(v).slice(0, 10));
    // No dates → start defaults to the anchor, end stays BLANK, so Save cannot go through until
    // Ken has actually chosen the dates (savePin refuses an empty end).
    // Seed the start from the logged span when there is one (a better guess than the anchor);
    // the end stays blank either way, so Ken still has to choose before Save can go through.
    const start = hasDates(s) ? d10(s.start) : (s.logged_start ? d10(s.logged_start) : anchorFor(g, s));
    const end = hasDates(s) ? d10(s.end) : '';
    setEditor(s.pin_id
      ? { type: 'pin', key: g.key, stage: s.name, kind: s.kind === 'hold' ? 'hold' : 'pin', start, end, pin_id: s.pin_id, note: s.duration_note }
      : { type: 'pin', key: g.key, stage: s.name, kind: 'pin', start, end, note: s.duration_note });
  };
  const shiftDate = (dstr, n) => {
    const d = parseD(dstr); d.setDate(d.getDate() + n);
    return d.toISOString().slice(0, 10);
  };
  // mode 'move' slides the whole bar; 'resize' drags the end date only.
  const beginSegDrag = (e, g, s, mode) => {
    e.preventDefault(); e.stopPropagation();
    const info = { x0: e.clientX, moved: false };
    const onMove = (ev) => {
      const dx = ev.clientX - info.x0;
      if (Math.abs(dx) > 3) info.moved = true;
      setSegDrag({ gkey: g.key, name: s.name, mode, dDays: Math.round(dx / px), start: s.start, end: s.end, clientX: ev.clientX, clientY: ev.clientY });
    };
    const onUp = async (ev) => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
      const dDays = Math.round((ev.clientX - info.x0) / px);
      const wasMoved = info.moved;
      setSegDrag(null);
      if (guardDraft()) return;
      if (!wasMoved) { openPinEditor(g, s); return; } // a plain click still opens the date popup
      if (dDays === 0) return;
      let start = String(s.start).slice(0, 10), end = String(s.end).slice(0, 10);
      if (mode === 'move') { start = shiftDate(start, dDays); end = shiftDate(end, dDays); }
      else if (mode === 'resizeL') { start = shiftDate(start, dDays); if (start > end) start = end; }
      else { end = shiftDate(end, dDays); if (end < start) end = start; }
      try {
        const r = await apiFetch('/api/timeline/pins', {
          method: 'POST', headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ group_key: g.key, stage: s.name, kind: 'pin', start_date: start, end_date: end }),
        });
        if (!r.ok) throw new Error();
        init(true);
      } catch { alert('Failed to save the new dates.'); init(true); }
    };
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
  };

  // Reset a Manual boat back to Auto — clears its manual pins so the forecast takes over.
  const resetToAuto = async (g) => {
    if (!window.confirm(`Reset ${g.title} to Auto?\n\nThis clears the dates you set and hands the boat back to the forecast.`)) return;
    try {
      const r = await apiFetch(`/api/timeline/manual/${encodeURIComponent(g.key)}`, { method: 'DELETE' });
      if (!r.ok) throw new Error();
      init(true);
    } catch { alert('Could not reset to Auto.'); }
  };

  // Quarter row (top): Q1–Q4 + year, spanning three months each.
  const quarters = [];
  { let d = new Date(min);
    while (d <= max) {
      const q = Math.floor(d.getMonth() / 3);
      const qEnd = new Date(d.getFullYear(), q * 3 + 3, 0);
      const end = qEnd < max ? qEnd : max;
      quarters.push({ label: `Q${q + 1} ${d.getFullYear()}`, days: Math.round((end - d) / DAY) + 1 });
      d = new Date(d.getFullYear(), q * 3 + 3, 1);
    } }
  // Month row: month name only (year lives on the quarter row above).
  const months = [];
  { let d = new Date(min);
    while (d <= max) {
      const mEnd = new Date(d.getFullYear(), d.getMonth() + 1, 0);
      const end = mEnd < max ? mEnd : max;
      months.push({ label: d.toLocaleDateString('en-US', { month: 'long' }), days: Math.round((end - d) / DAY) + 1 });
      d = new Date(d.getFullYear(), d.getMonth() + 1, 1);
    } }
  // Week row (weeks zoom): labelled by each week's END date (Sunday).
  const weeks = [];
  if (zoom === 'weeks') { const n = Math.floor(Math.round((max - min) / DAY) / 7) + 1; for (let i = 0; i < n; i++) weeks.push(fmtShort(addDays(min, i * 7 + 6))); }

  // Vertical gridlines: faint daily + light weekly (weeks zoom), medium at month
  // starts, heavy at quarters.
  const gridLines = [];
  if (zoom === 'weeks') {
    const totalDays = Math.round((max - min) / DAY);
    for (let j = 1; j <= totalDays; j++) gridLines.push({ left: j * px, cls: j % 7 === 0 ? 'w' : 'd' });
  }
  { let cum = 0;
    months.forEach((m, i) => {
      if (i > 0) {
        const d = addDays(min, cum);
        gridLines.push({ left: Math.round(cum * px), cls: d.getMonth() % 3 === 0 ? 'q' : 'm' });
      }
      cum += m.days;
    }); }

  setTimeout(() => {
    if (!didAutoScroll.current && scrollRef.current) {
      didAutoScroll.current = true;
      scrollRef.current.scrollLeft = Math.max(0, todayX - 12 * px - 250);
    }
  }, 0);

  const toggle = (k) => setOpen(p => ({ ...p, [k]: !p[k] }));

  // ---------- what's behind a stage's "7/9 items" ----------
  // Which source rows make up each stage's fill. Verified against live payloads:
  // Glass Shop = lamination (minus N/A and the Transducer mold reference);
  // Back Line = every backline-* work center; Front Line = front-line + console;
  // QC = quality-control. Counts reproduce the backend's fill_note exactly.
  const LAM_TASKS = ['Glass Kit', 'Hull', 'T Top', 'Liner', 'Ring', 'Baitwell', 'Leaning Post', 'Console', 'Console Face', 'Hatches', 'Boxes', 'Grid', 'Other'];
  const lamDone = (task, status) => (task === 'Glass Kit' ? ['Complete'] : ['Complete/On Mold', 'Pulled']).includes(status || '');
  const WC_FOR_STAGE = {
    'Back Line': (id) => /^backline-/.test(id),
    'Front Line': (id) => id === 'front-line' || id === 'console-hardtop-and-leaning-post',
    'QC': (id) => id === 'quality-control',
  };
  const stageItemGroups = (g, s) => {
    if (s.name === 'Glass Shop') {
      const byTask = {};
      for (const r of lamRows) if (r.boat_id === g.key) byTask[r.task_name] = r;
      const items = [];
      for (const t of LAM_TASKS) {
        const r = byTask[t];
        if (r && r.na) continue;                   // N/A drops out; a missing job stays as not-done
        items.push({ name: t, done: lamDone(t, r && r.status) });
      }
      return items.length ? [{ label: 'Lamination', items }] : [];
    }
    const match = WC_FOR_STAGE[s.name];
    if (!match) return [];
    return asmRows
      .filter(r => r.boat_id === g.key && match(r.work_center_id) && (r.items || []).length)
      .map(r => ({
        label: (r.work_center_id || '').replace(/-/g, ' ').replace(/\b\w/g, c => c.toUpperCase()),
        items: (r.items || []).map(i => ({ name: String(i.name).replace(/\*\*|__/g, '').trim(), done: !!i.done })),
      }));
  };
  const openItems = (g, s) => {
    const groups = stageItemGroups(g, s);
    if (!groups.length) return;
    setItemsPop({ title: `${g.title} · ${s.name}`, sub: s.fill_note ? `${s.fill_note}${s.fill_pct != null ? ` · ${s.fill_pct}%` : ''}` : '', groups });
  };

  // ---------- norm baseline ----------
  // The rule/learned duration for a stage, drawn as a thin line under the bar so an
  // extended/over-running stage shows the gap. Prefer the per-boat planned_days the
  // backend already computes for the current stage; else the model's norm.
  const normMap = {};
  for (const n of (payload.norms || [])) normMap[`${n.model}|${n.stage}`] = n.days;
  const normDaysFor = (g, s) => (s.planned_days || normMap[`${g.model}|${s.name}`] || null);

  // ---------- segment renderer ----------
  const segBar = (g, s) => {
    const color = STAGE_COLOR(s.name);
    if (s.kind === 'no-data' || !hasDates(s)) {
      // Nothing is known, so nothing is drawn AS data: a dashed target one nominal week wide,
      // at the anchor, that opens the pin editor. Ops only; a pan ending here is not a click.
      // If the backend passes along what the Advance click logged, the box sits on that span and
      // says so, greyed and labelled "logged" — a hint of where BOSS thought the stage was, never
      // a date. Without it, the box sits at the anchor.
      const logged = !!(s.logged_start && s.logged_end);
      const a = logged ? s.logged_start : anchorFor(g, s);
      const wd = logged ? Math.max(110, w(s.logged_start, s.logged_end)) : 7 * px;
      const loggedText = logged ? `${fmtShort(parseD(s.logged_start))} – ${fmtShort(parseD(s.logged_end))}` : '';
      return (
        <button type="button" className={`gantt-bar gantt-nodata${logged ? ' logged' : ''}`} style={{ left: x(a), width: wd }}
          title={`${s.name}: no pin${logged ? ` — BOSS logged ${loggedText} (status only, not a date)` : ''} — click to pin`}
          onClick={(e) => { e.stopPropagation(); if (panRef.current.suppress || !isOps || guardDraft()) return; openPinEditor(g, s); }}>
          {logged ? `logged ${loggedText}` : '📌 pin'}
        </button>
      );
    }
    let left = x(s.start), wd = w(s.start, s.end);
    // Live preview while dragging this bar.
    const dm = segDrag && segDrag.gkey === g.key && segDrag.name === s.name ? segDrag : null;
    if (dm) {
      if (dm.mode === 'move') left += dm.dDays * px;
      else if (dm.mode === 'resizeL') { const d = dm.dDays * px; left += d; wd = Math.max(px, wd - d); }
      else wd = Math.max(px, wd + dm.dDays * px);
    }
    const editable = isOps && g.kind !== 'slot';
    // Body drag slides the WHOLE bar (length kept, dates shift); the LEFT edge changes
    // the start date, the RIGHT edge changes the end date. All save as a pin. Actual
    // (past) bars: end-edge drag only — the recorded start stays put.
    const canDrag = editable && s.kind !== 'hold' && s.kind !== 'actual';
    const endOnly = editable && s.kind === 'actual';
    const title = `${s.name}: ${String(s.start).slice(0, 10)} → ${String(s.end).slice(0, 10)}${s.duration_note ? ` · ${s.duration_note}` : ''}${s.fill_note ? ` · ${s.fill_note}` : ''}${s.conflict ? ` · ⚠ ${s.conflict}` : ''}${canDrag ? ' · drag bar = shift both · drag either edge = change that date' : endOnly ? ' · click = set the dates · drag either edge = adjust that date' : ''}`;
    const bodyDown = canDrag ? (e) => beginSegDrag(e, g, s, 'move') : undefined;
    const holdClick = (e) => { e.stopPropagation(); if (!editable || guardDraft()) return; openPinEditor(g, s); };
    // Both edges are draggable whenever any editing is allowed — including completed
    // (actual) bars, so a wrong stage-entry date can be corrected (backend honors it).
    const rszL = (canDrag || endOnly) && <span className="gantt-rsz gantt-rsz-left" onPointerDown={(e) => beginSegDrag(e, g, s, 'resizeL')} title="Drag to change the start date" />;
    const rsz = (canDrag || endOnly) && <span className="gantt-rsz" onPointerDown={(e) => beginSegDrag(e, g, s, 'resize')} title="Drag to change the end date" />;
    const conflict = s.conflict && <span className="gantt-conflict" title={s.conflict}>⚠</span>;
    const dragCls = canDrag ? 'draggable' : endOnly ? 'resizable' : '';
    if (s.kind === 'hold') {
      return <div key={s.name + s.start} className={`gantt-bar gantt-hold ${editable ? 'clickable' : ''}`} style={{ left, width: wd }} title={title} onClick={holdClick}><span className="gantt-pinmark">📌</span></div>;
    }
    if (s.kind === 'projected') {
      return <div key={s.name + s.start} className={`gantt-bar gantt-proj ${dragCls} ${dm ? 'dragging' : ''}`} style={{ left, width: wd, borderColor: color }} title={title} onPointerDown={bodyDown}>{rszL}{rsz}</div>;
    }
    // Current stage, or a pinned stage that's still in progress (has a live fill) —
    // draw it as a bordered bar with the work-completion fill; add 📌 when pinned.
    if (s.kind === 'current' || (s.kind === 'pinned' && s.fill_pct != null)) {
      return (
        <div key={s.name + s.start} className={`gantt-bar gantt-current ${dragCls} ${s.conflict ? 'conflict' : ''} ${dm ? 'dragging' : ''}`} style={{ left, width: wd, borderColor: color }} title={title} onPointerDown={bodyDown}>
          <div className="gantt-fill" style={{ width: `${s.fill_pct ?? 0}%`, background: color }} />
          {s.kind === 'pinned' && <span className="gantt-pinmark">📌</span>}
          {conflict}
          {rszL}{rsz}
        </div>
      );
    }
    // Pinned with no work data = a stage you've manually DATED, not one that's done.
    // Draw it like a projection (outlined) with the 📌 — never solid. Solid is
    // reserved for `actual`, i.e. work that really happened.
    if (s.kind === 'pinned') {
      return (
        <div key={s.name + s.start} className={`gantt-bar gantt-proj ${dragCls} ${dm ? 'dragging' : ''}`} style={{ left, width: wd, borderColor: color }} title={title} onPointerDown={bodyDown}>
          <span className="gantt-pinmark">📌</span>
          {rszL}{rsz}
        </div>
      );
    }
    // actual — real history (both edges draggable to correct a wrong stage date). The body does
    // not slide, so a plain click on it opens the date popup; without that the only way in was
    // the 8px edge strips. A click that ends an edge drag or a pan is ignored.
    const actualClick = endOnly ? (e) => {
      e.stopPropagation();
      if (e.target.closest('.gantt-rsz') || panRef.current.suppress || guardDraft()) return;
      openPinEditor(g, s);
    } : undefined;
    return (
      <div key={s.name + s.start} className={`gantt-bar gantt-solid ${dragCls} ${endOnly ? 'clickable' : ''} ${dm ? 'dragging' : ''}`} style={{ left, width: wd, background: color }} title={title} onPointerDown={bodyDown} onClick={actualClick}>
        {rszL}{rsz}
      </div>
    );
  };

  // A wait occupies the days immediately BEFORE the stage starts, so derive it from
  // the start — not from the previous segment. (Deriving it from prevEnd silently
  // dropped every wait on a first stage, e.g. a queued slot waiting on the glass
  // shop, which is exactly when the wait matters most.)
  const waitEl = (s) => {
    if (!s.wait_before_days) return null;
    let wd = Math.max(2, s.wait_before_days * px);
    let left = x(s.start) - wd;
    if (left < 0) { wd += left; left = 0; }   // clamp if it runs off the chart start
    if (wd <= 0) return null;
    return (
      <div key={'w' + s.name + s.start}>
        <div className="gantt-wait" style={{ left, width: wd }} />
        <span className="gantt-waitlabel" style={{ left }}>waits {s.wait_before_days}d{s.wait_reason ? ` (${s.wait_reason})` : ''}</span>
      </div>
    );
  };

  // A gap between a boat's own stages (previous stage ended before this one starts) —
  // drawn as a labeled connector so an intentional gap reads as such, not a glitch.
  const gapEl = (prev, s) => {
    if (!prev) return null;
    const pe = String(prev.end).slice(0, 10), ss = String(s.start).slice(0, 10);
    if (pe >= ss) return null; // contiguous or overlapping — nothing to show
    const days = daysBetween(parseD(pe), parseD(ss));
    if (days <= 0) return null;
    const left = x(pe), width = Math.max(2, x(ss) - x(pe));
    return (
      <div key={'gap' + s.name + s.start}>
        <div className="gantt-gap" style={{ left, width }} />
        <span className="gantt-gaplabel" style={{ left: left + width / 2 }}>{days}d gap</span>
      </div>
    );
  };

  const groupSummary = (g) => {
    const segs = (g.segments || []).filter(hasDates); // no-data stages have no span to add
    if (!segs.length) return null;
    const gs = segs[0].start, ge = segs[segs.length - 1].end;
    const behind = g.behind_days != null && g.behind_days > 0;
    // Whole-boat rule baseline = sum of every stage's norm, from the boat's start.
    const totalNorm = segs.reduce((sum, seg) => sum + (normDaysFor(g, seg) || 0), 0);
    const actualSpan = daysBetween(parseD(gs), parseD(ge));
    const over = actualSpan - totalNorm;
    return (
      <>
        <div className="gantt-bar gantt-sum" style={{ left: x(gs), width: w(gs, ge) }} />
        {totalNorm > 0 && (
          <div className="gantt-baseline" style={{ left: x(gs), width: totalNorm * px }}
            title={`rule total: ${totalNorm}d${over > 0 ? ` · ${over}d over` : over < 0 ? ` · ${-over}d under` : ' · on the rule'}`}>
            <span className="gantt-baseline-cap" />
          </div>
        )}
        {behind && g.target_date && (
          <div className="gantt-behind" style={{ left: x(g.target_date), width: Math.max(4, x(g.projected_end || ge) - x(g.target_date)) }} />
        )}
        {g.target_date && <div className="gantt-diamond" style={{ left: x(g.target_date) }} title={`Target delivery ${String(g.target_date).slice(0, 10)}`} />}
        <span className="gantt-sumlabel" style={{ left: Math.max(x(ge), g.target_date ? x(g.target_date) : 0) + 18 }}>
          {daysBetween(parseD(gs), parseD(ge))}d
        </span>
      </>
    );
  };

  return (
    <div className="gantt" style={{ '--gcol': colW + 'px' }}>
      <div className="gantt-scroll" ref={scrollRef} onPointerDown={beginPan}>
        <div className="gantt-toolbar">
          <div className="gantt-zoom">
            <button className={zoom === 'weeks' ? 'on' : ''} onClick={() => setZoom('weeks')}>Weeks</button>
            <button className={zoom === 'months' ? 'on' : ''} onClick={() => setZoom('months')}>Months</button>
          </div>
          <button className="gantt-expandall"
            onClick={() => {
              const allOpen = groups.length > 0 && groups.every(g => open[g.key]);
              setOpen(allOpen ? {} : Object.fromEntries(groups.map(g => [g.key, true])));
            }}>
            {groups.length > 0 && groups.every(g => open[g.key]) ? '⌃ Collapse all' : '⌄ Expand all'}
          </button>
          {!draft && <span className="gantt-note">{isOps ? 'Drag ⠿ to test a new build order · drag a bar to shift dates, its right edge to change length · ◆ = target.' : 'Solid = done, shaded = work complete, dashed = projected. ◆ = target.'}</span>}
          {draft && (
            <div className="gantt-draftbar">
              🧪 Draft order — nothing saved{previewFailed ? ' (preview unavailable — dates show the saved order)' : ''}.
              <button className="gantt-draft-save" onClick={saveDraft}>Save order</button>
              <button className="gantt-draft-discard" onClick={discardDraft}>Discard</button>
            </div>
          )}
          {isOps && !draft && <button className="gantt-addgroup" onClick={() => setEditor({ type: 'slot', title: '', model: '' })}>+ Add boat / slot</button>}
          {isOps && onManageBoats && <button className="gantt-manage" onClick={onManageBoats}>⚙ Manage Boats</button>}
          <ShowDeliveredToggle count={deliveredCount} on={showDelivered} onChange={onToggleDelivered} />
        </div>

        <div className="gantt-inner">
          <div className="gantt-grid" style={{ left: colW, width }}>
            {gridLines.map((l, i) => <div key={i} className={`gantt-gl ${l.cls}`} style={{ left: l.left }} />)}
          </div>
          <NextSlotLines nd={nd} x={x} left={colW} />
          <div className="gantt-row gantt-quarterrow">
            <div className="gantt-left gantt-headleft">Boat
              <span className="gantt-colresize" onPointerDown={beginColResize} title="Drag to resize this column" />
            </div>
            <div className="gantt-lane gantt-headlane" style={{ width }}>
              {quarters.map((q, i) => <div key={i} className="gantt-quarter" style={{ width: q.days * px }}>{q.label}</div>)}
              <div className="gantt-todaymark" style={{ left: todayX }}>Today</div>
            </div>
          </div>
          {zoom === 'months' && (
            <div className="gantt-row gantt-monthrow">
              <div className="gantt-left gantt-headleft" />
              <div className="gantt-lane gantt-headlane" style={{ width }}>
                {months.map((m, i) => <div key={i} className="gantt-month" style={{ width: m.days * px }}>{m.label}</div>)}
                <NextSlotTags nd={nd} x={x} px={px} canEdit={isOps && !draft} />
              </div>
            </div>
          )}
          {zoom === 'weeks' && (
            <div className="gantt-row gantt-weekrow">
              <div className="gantt-left gantt-headleft" />
              <div className="gantt-lane gantt-headlane" style={{ width }}>
                {weeks.map((label, i) => <div key={i} className="gantt-week" style={{ width: 7 * px }}>{label}</div>)}
                <NextSlotTags nd={nd} x={x} px={px} canEdit={isOps && !draft} />
              </div>
            </div>
          )}

          {groups.map(g => {
            const isOpen = !!open[g.key];
            const rows = [];
            rows.push(
              <div key={g.key} className={`gantt-row gantt-grouprow ${dragKey === g.key ? 'dragging' : ''} ${g.delivered ? 'delivered' : ''}`}
                onDragOver={(e) => e.preventDefault()}
                onDrop={() => { if (!g.delivered) startDrop(g.key); }}
                onClick={() => { if (panRef.current.suppress) return; toggle(g.key); }}>
                <div className="gantt-left gantt-grouphead">
                  {isOps && !g.delivered && <span className="gantt-grip" title="Drag to test a new build order" draggable
                    onDragStart={(e) => { e.stopPropagation(); setDragKey(g.key); }}
                    onDragEnd={() => setDragKey(null)}
                    onClick={(e) => e.stopPropagation()}>⠿</span>}
                  <span className={`gantt-chev ${isOpen ? 'open' : ''}`}>▸</span>
                  <div className="gantt-gmeta">
                    <div className="gantt-gline1">
                      <span className="gantt-gtitle" title={g.title}>{g.title}</span>
                      {g.delivered && <span className="gantt-deliveredtag">Delivered</span>}
                      {g.kind === 'boat' && g.manual && (
                        // A delivered boat has nothing to project, so "reset to Auto" would only
                        // throw away Ken's pins. Show the mark, remove the action.
                        <button className="gantt-manual" disabled={!isOps || g.delivered}
                          title={g.delivered
                            ? `Pinned — dates are set by hand${g.manual_since ? ` since ${String(g.manual_since).slice(0, 10)}` : ''}.`
                            : `Manual — dates locked${g.manual_since ? ` since ${String(g.manual_since).slice(0, 10)}` : ''}.${isOps ? ' Click to reset to Auto.' : ''}`}
                          onClick={(e) => { e.stopPropagation(); if (g.delivered || !isOps || guardDraft()) return; resetToAuto(g); }}>
                          📌 {g.delivered ? 'Pinned' : `Manual${isOps ? ' · reset' : ''}`}
                        </button>
                      )}
                      {isOps && g.kind === 'boat' && (
                        <button className="gantt-targetbtn" title="Set target delivery" onClick={(e) => { e.stopPropagation(); if (guardDraft()) return; setEditor({ type: 'target', key: g.key, title: g.title, date: g.target_date ? String(g.target_date).slice(0, 10) : '' }); }}>◆</button>
                      )}
                      {isOps && g.kind === 'slot' && (
                        <button className="gantt-slotdel" title="Remove slot" onClick={(e) => { e.stopPropagation(); if (guardDraft()) return; deleteSlot(g.key); }}>✕</button>
                      )}
                    </div>
                    <div className="gantt-gline2">
                      {g.kind === 'slot'
                        ? <span className="gantt-slottag">plan only{g.model ? ` · ${g.model}` : ''}</span>
                        : <>
                            <span className="gantt-gsub">{g.model}{g.hull_color ? ` · ${g.hull_color}` : ''}</span>
                            {deliveryStatus(g)}
                          </>}
                    </div>
                  </div>
                </div>
                <div className="gantt-lane gantt-grouplane" style={{ width }}>
                  <div className="gantt-todayline" style={{ left: todayX }} />
                  {groupSummary(g)}
                </div>
              </div>
            );
            if (isOpen) {
              (g.segments || []).forEach((s, si) => {
                const prevSeg = (g.segments || [])[si - 1];
                rows.push(
                  <div key={`${g.key}-${s.name}-${s.start}`} className={`gantt-row gantt-taskrow ${g.delivered ? 'delivered' : ''}`}>
                    <div className={`gantt-left gantt-taskleft ${isOps && g.kind !== 'slot' ? 'clickable' : ''}`}
                      title={isOps && g.kind !== 'slot' ? 'Click to edit dates (pin / hold)' : undefined}
                      onClick={() => { if (!isOps || g.kind === 'slot' || guardDraft()) return; openPinEditor(g, s); }}>
                      <span className="gantt-tname">
                        {s.name}{s.kind === 'pinned' ? ' 📌' : s.kind === 'hold' ? ' (hold) 📌' : ''}
                        <span className="gantt-tdates">
                          {hasDates(s)
                            ? `${fmtShort(parseD(s.start))} – ${fmtShort(parseD(s.end))}`
                            : (s.logged_start && s.logged_end
                              ? `no pin · logged ${fmtShort(parseD(s.logged_start))} – ${fmtShort(parseD(s.logged_end))} · click to pin`
                              : 'no dates · click to pin')}
                          {s.kind === 'actual' ? ' · actual' : s.kind === 'current' ? (s.fill_note ? ` · ${s.fill_note}` : '') : s.kind === 'projected' ? ' · projected' : ''}
                          {s.duration_note ? ` · ${s.duration_note}` : ''}
                        </span>
                      </span>
                    </div>
                    <div className="gantt-lane" style={{ width }}>
                      <div className="gantt-todayline" style={{ left: todayX }} />
                      {hasDates(s) && waitEl(s)}
                      {hasDates(s) && gapEl(hasDates(prevSeg) ? prevSeg : undefined, s)}
                      {(() => {
                        const nd = normDaysFor(g, s);
                        if (!nd || !hasDates(s)) return null;
                        const bd = daysBetween(parseD(s.start), parseD(s.end));
                        const over = bd - nd; // + = ran/running longer than the rule
                        return (
                          <div className="gantt-baseline" style={{ left: x(s.start), width: nd * px }}
                            title={`rule: ${nd}d${over > 0 ? ` · ${over}d over` : over < 0 ? ` · ${-over}d under` : ' · on the rule'}`}>
                            <span className="gantt-baseline-cap" />
                          </div>
                        );
                      })()}
                      {segBar(g, s)}
                      {(s.kind === 'current' || (s.kind === 'pinned' && s.fill_pct != null)) && s.fill_note && (
                        <button className="gantt-filllabel" style={{ left: x(s.start) + w(s.start, s.end) + 8 }}
                          title="See which items are done" onClick={(e) => { e.stopPropagation(); openItems(g, s); }}>
                          {s.fill_note}{s.fill_pct != null ? ` · ${s.fill_pct}%` : ''}
                        </button>
                      )}
                    </div>
                  </div>
                );
              });
            }
            return rows;
          })}
          {groups.length === 0 && <div className="gantt-nogroups">Nothing to schedule yet.</div>}
        </div>
        <div className="gantt-legend">
          <span><i className="sw" style={{ background: '#E89A2B' }} />Solid = actually done</span>
          <span><i className="sw swfill" />Current — fill = work done</span>
          <span><i className="sw swproj" />Outlined = planned</span>
          <span><i className="sw swbaseline" />Rule / norm (bar past it = over)</span>
          <span>📌 Your pinned dates — an estimate, not a completion</span>
          <span><i className="sw swdiamond" /> Target delivery</span>
          <span><i className="sw swnextslot" />Next slot: est. delivery for a new order{isOps ? ' (drag its tag)' : ''}</span>
          <span><i className="sw swbehind" /><b className="gantt-behindtag">Behind target</b></span>
          <span className="gantt-legend-note">Norms learn from real history per model — see Admin → Timeline.</span>
        </div>
      </div>

      <NextDeliveryRow canEdit={isOps} nd={nd} />

      {itemsPop && (
        <div className="gantt-edbackdrop" onClick={() => setItemsPop(null)}>
          <div className="gantt-editor gantt-itemspop" onClick={(e) => e.stopPropagation()}>
            <div className="gantt-ed-title">{itemsPop.title}</div>
            {itemsPop.sub && <div className="gantt-ed-note">{itemsPop.sub} — what's left drives how long this stage really takes.</div>}
            {itemsPop.groups.map((grp, gi) => (
              <div key={gi} className="gantt-itemgrp">
                {itemsPop.groups.length > 1 && (
                  <div className="gantt-itemgrp-title">
                    {grp.label}
                    <span className="gantt-itemgrp-count">{grp.items.filter(i => i.done).length}/{grp.items.length}</span>
                  </div>
                )}
                <ul className="gantt-itemlist">
                  {grp.items.map((it, ii) => (
                    <li key={ii} className={it.done ? 'done' : ''}><span className="gantt-itembox">{it.done ? '✓' : ''}</span>{it.name}</li>
                  ))}
                </ul>
              </div>
            ))}
            <div className="gantt-ed-actions">
              <button className="gantt-ed-cancel" onClick={() => setItemsPop(null)}>Close</button>
            </div>
          </div>
        </div>
      )}
      {editor && (
        <div className="gantt-edbackdrop" onClick={() => setEditor(null)}>
          <div className="gantt-editor" onClick={(e) => e.stopPropagation()}>
            {editor.type === 'target' && (
              <>
                <div className="gantt-ed-title">Target delivery — {editor.title}</div>
                <label>Target date
                  <input type="date" value={editor.date} onChange={e => setEditor(p => ({ ...p, date: e.target.value }))} autoFocus />
                </label>
                <div className="gantt-ed-actions">
                  {editor.date && <button className="gantt-ed-del" onClick={() => { setEditor(p => ({ ...p, date: '' })); }}>Clear</button>}
                  <span style={{ flex: 1 }} />
                  <button className="gantt-ed-cancel" onClick={() => setEditor(null)}>Cancel</button>
                  <button className="gantt-ed-save" onClick={saveTarget}>Save</button>
                </div>
              </>
            )}
            {editor.type === 'pin' && (
              <>
                <div className="gantt-ed-title">{editor.stage} — {editor.pin_id ? 'pinned' : 'pin or hold'}</div>
                {editor.note && <div className="gantt-ed-note">Auto: {editor.note}</div>}
                <label>Type
                  <select value={editor.kind} onChange={e => setEditor(p => ({ ...p, kind: e.target.value }))}>
                    <option value="pin">Pin exact dates</option>
                    <option value="hold">Hold — nothing starts until…</option>
                  </select>
                </label>
                {editor.kind === 'pin' && (
                  <label>Start
                    <input type="date" value={editor.start} onChange={e => setEditor(p => ({ ...p, start: e.target.value }))} />
                  </label>
                )}
                <label>{editor.kind === 'hold' ? 'Hold until' : 'End'}
                  <input type="date" value={editor.end} onChange={e => setEditor(p => ({ ...p, end: e.target.value }))} />
                </label>
                <div className="gantt-ed-actions">
                  {editor.pin_id && <button className="gantt-ed-del" onClick={() => unpin(editor.pin_id)}>Unpin (back to auto)</button>}
                  <span style={{ flex: 1 }} />
                  <button className="gantt-ed-cancel" onClick={() => setEditor(null)}>Cancel</button>
                  <button className="gantt-ed-save" onClick={savePin}>Save</button>
                </div>
              </>
            )}
            {editor.type === 'slot' && (
              <>
                <div className="gantt-ed-title">Add boat / planning slot</div>
                <label>Title
                  <input value={editor.title} placeholder={'e.g. "28230 - Smith" or "25T0XX - Open"'} autoFocus
                    onChange={e => setEditor(p => ({ ...p, title: e.target.value }))} />
                </label>
                <label>Model
                  <select value={editor.model} onChange={e => setEditor(p => ({ ...p, model: e.target.value }))}>
                    <option value="">— pick —</option>
                    <option>23T</option><option>25T</option><option>2850</option><option>36</option>
                  </select>
                </label>
                <div className="gantt-ed-actions">
                  <span style={{ flex: 1 }} />
                  <button className="gantt-ed-cancel" onClick={() => setEditor(null)}>Cancel</button>
                  <button className="gantt-ed-save" onClick={addSlot}>Add</button>
                </div>
              </>
            )}
          </div>
        </div>
      )}
      {/* Live date readout while dragging a bar — so you don't have to eyeball the gridlines. */}
      {segDrag && segDrag.start && (() => {
        const s = String(segDrag.start).slice(0, 10), e = String(segDrag.end).slice(0, 10);
        const ns = shiftDate(s, segDrag.dDays), ne = shiftDate(e, segDrag.dDays);
        const f = (iso) => { const d = new Date(iso + 'T00:00:00'); return d.toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric' }); };
        const text = segDrag.mode === 'move' ? `${f(ns)} → ${f(ne)}`
          : segDrag.mode === 'resizeL' ? `start ${f(ns > e ? e : ns)}`
          : `end ${f(ne < s ? s : ne)}`;
        return <div className="gantt-dragtip" style={{ left: segDrag.clientX, top: segDrag.clientY - 38 }}>{text}</div>;
      })()}
    </div>
  );
}

export default GanttChart;
