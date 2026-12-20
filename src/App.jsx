import { useState, useEffect, lazy, Suspense } from 'react';
import ProductionSchedule from './ProductionSchedule'; // default tab — eager so first paint has no delay
import Login from './Login';
import Logo from './Logo';
import { useAuth } from './AuthContext';
import { isDemoUser } from './api';
import { canView, PERM_KEYS } from './permissions';
import { canSeeDashboard, canSeeMoldPlanner } from './access';
import './App.css';

// Other tabs load only when opened — keeps the initial download small.
const BoatInformation = lazy(() => import('./BoatInformation'));
const KeyPartsTracker = lazy(() => import('./KeyPartsTracker'));
const LaminationTracker = lazy(() => import('./LaminationTracker'));
const FinishingTracker = lazy(() => import('./FinishingTracker'));
const AssemblyTracker = lazy(() => import('./AssemblyTracker'));
const GanttChart = lazy(() => import('./GanttChart'));
const ShopFeed = lazy(() => import('./ShopFeed'));
const AdminPanel = lazy(() => import('./AdminPanel'));
const AskBoss = lazy(() => import('./AskBoss'));
const ShopReport = lazy(() => import('./ShopReport'));
const DocsLibrary = lazy(() => import('./DocsLibrary'));
const KioskView = lazy(() => import('./KioskView'));
const MoldPlanner = lazy(() => import('./MoldPlanner'));
const OfficeCalendar = lazy(() => import('./OfficeCalendar'));

// Shop-floor wall display: ?kiosk=1 renders a full-screen board (needs login,
// real data), ?kiosk=demo renders the same board with sample data and no login
// (for previewing the look).
const KIOSK = typeof window !== 'undefined' ? new URLSearchParams(window.location.search).get('kiosk') : null;

const BASE_TABS = [
  { key: 'schedule', label: 'Production Schedule' },
  { key: 'lamination', label: 'Lamination' },
  { key: 'finishing', label: 'Finishing' },
  { key: 'assembly', label: 'Assembly' },
  { key: 'parts', label: 'Parts' },
  { key: 'feed', label: 'Shop Feed' },
  // Docs is parked (2026-10-06) to keep the tab bar short; the component and route still work.
  // { key: 'docs', label: 'Docs' },
  { key: 'gantt', label: 'Timeline' },
  // Project 27 glass shop planner: named accounts only (access.js), stand-alone (saves in the browser, writes nothing).
  { key: 'molds', label: 'Mold Planner', moldPlanner: true },
  // { key: 'calendar', label: 'Calendar' },   // hidden 2026-11-25 at Ken's request; component and route left intact
];

function App() {
  const { user, status, signOut } = useAuth();
  const [activeTab, setActiveTab] = useState('schedule');
  const [refreshTrigger, setRefreshTrigger] = useState(0);
  const [manageBoats, setManageBoats] = useState(false);
  const [shopReport, setShopReport] = useState(false);
  const [askOpen, setAskOpen] = useState(false);
  const [reportIssueOpen, setReportIssueOpen] = useState(false);
  const handleRefresh = () => setRefreshTrigger(p => p + 1);

  // Close the Manage Boats drawer with Esc.
  useEffect(() => {
    if (!manageBoats) return;
    const onKey = (e) => { if (e.key === 'Escape') setManageBoats(false); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [manageBoats]);

  // Reset reportIssueOpen when leaving the feed tab (so it doesn't stay open on return).
  useEffect(() => {
    if (activeTab !== 'feed') setReportIssueOpen(false);
  }, [activeTab]);

  // Demo kiosk: sample data, no login required — just for previewing the board.
  if (KIOSK === 'demo') return <Suspense fallback={<div className="loading">Loading…</div>}><KioskView demo /></Suspense>;

  // Gate the whole app behind login.
  if (status === 'loading') return <div className="loading">Loading…</div>;
  if (status === 'anon') return <Login />;

  // Kiosk mode: once logged in, a wall display loads ?kiosk=1 for the full-screen
  // board with no header/tabs. Read-only; Esc returns to the normal app.
  if (KIOSK === '1') return <Suspense fallback={<div className="loading">Loading…</div>}><KioskView /></Suspense>;

  const roleLabel = user?.role === 'ops' ? 'Ops' : user?.role === 'shop' ? 'Shop' : '';
  const isOps = user?.role === 'ops';
  const isDemo = isDemoUser(user);
  const tabs = (isOps ? [...BASE_TABS, { key: 'admin', label: 'Admin' }] : BASE_TABS)
    // Per-user permissions can hide a tab entirely (legacy users see all — permOf falls back
    // to role). Timeline (gantt) is here too: owner-only by default, grantable per user.
    .filter(t => !PERM_KEYS.has(t.key) || canView(user, t.key))
    .filter(t => !t.moldPlanner || canSeeMoldPlanner(user));
  // If the active tab got hidden by permissions, show the first visible one instead.
  const shownTab = tabs.some(t => t.key === activeTab) ? activeTab : tabs[0]?.key;

  return (
    <>
    <div className="app">
      {isDemo && (
        <div className="demo-banner">🔒 Demo mode — explore anything; your changes are shown but never saved.</div>
      )}
      <div className="app-shell">
        <header className="app-header">
          <div className="app-header-left">
            <Logo size={19} />
            <span className="app-header-boss">
              <span className="boss-name">B.O.S.S</span>
              <span className="boss-sub">Bluewater Operations<br />and Shop System</span>
            </span>
          </div>
          <div className="app-header-user">
            {canSeeDashboard(user) && <a className="btn-ask" href="/dashboard/" style={{ textDecoration: 'none' }}>📊 Dashboard</a>}
            <button className="btn-ask" onClick={() => setAskOpen(true)}>💬 Ask the B.O.S.S</button>
            <button className="btn-report" onClick={() => { setActiveTab('feed'); setReportIssueOpen(true); }}>📋 Report Issue</button>
            <span className="app-header-name">{user?.display_name || user?.username}{roleLabel ? ` · ${roleLabel}` : ''}</span>
            <button className="btn-logout" onClick={signOut}>Log Out</button>
          </div>
        </header>
        <nav className="tab-navigation">
          {tabs.map(t => (
            <button key={t.key} className={`tab-button ${shownTab === t.key ? 'active' : ''}`} onClick={() => setActiveTab(t.key)}>{t.label}</button>
          ))}
        </nav>
        <main className="app-content">
          <Suspense fallback={<div className="loading">Loading…</div>}>
            {shownTab === 'schedule' && <ProductionSchedule refreshTrigger={refreshTrigger} onRefresh={handleRefresh} onManageBoats={() => setManageBoats(true)} onShopReport={() => setShopReport(true)} />}
            {shownTab === 'parts' && <KeyPartsTracker />}
            {shownTab === 'lamination' && <LaminationTracker />}
            {shownTab === 'finishing' && <FinishingTracker />}
            {shownTab === 'assembly' && <AssemblyTracker />}
            {shownTab === 'gantt' && canView(user, 'gantt') && <GanttChart onManageBoats={() => setManageBoats(true)} />}
            {shownTab === 'molds' && canSeeMoldPlanner(user) && <MoldPlanner />}
            {shownTab === 'feed' && <ShopFeed initialView="issues" initialPostingOpen={reportIssueOpen} />}
            {shownTab === 'docs' && <DocsLibrary />}
            {shownTab === 'calendar' && <OfficeCalendar />}
            {shownTab === 'admin' && isOps && <AdminPanel />}
          </Suspense>
        </main>
      </div>

      {askOpen && (
        <Suspense fallback={null}><AskBoss onClose={() => setAskOpen(false)} /></Suspense>
      )}

      {isOps && manageBoats && (
        <div className="drawer-backdrop" onClick={() => setManageBoats(false)}>
          <div className="drawer-panel" onClick={(e) => e.stopPropagation()}>
            <div className="drawer-head">
              <span className="drawer-title">Manage Boats</span>
              <button className="drawer-close" onClick={() => setManageBoats(false)}>✕ Close</button>
            </div>
            <div className="drawer-body">
              <Suspense fallback={<div className="loading">Loading…</div>}>
                <BoatInformation refreshTrigger={refreshTrigger} onRefresh={handleRefresh} />
              </Suspense>
            </div>
          </div>
        </div>
      )}
    </div>

    {/* Rendered OUTSIDE .app so print can hide the app and show only the report. */}
    {isOps && shopReport && (
      <Suspense fallback={null}><ShopReport onClose={() => setShopReport(false)} /></Suspense>
    )}
    </>
  );
}

export default App;
