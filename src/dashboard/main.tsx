// The office dashboard: its own full-screen page at /dashboard/, behind the BOSS sign-in.
// BRD: https://claude.ai/artifact/6jvmjkTYnDwUXfXwzD8RZL
import { StrictMode, useState, type FormEvent } from 'react';
import { createRoot } from 'react-dom/client';
import { AuthProvider, useAuth } from '../AuthContext';
import { canSeeDashboard } from '../access';
import Dashboard from './Dashboard';
import logo from './logo.png';
import './dashboard.css';

function Gate() {
  const { user, status, signIn, signOut } = useAuth();
  const [error, setError] = useState(''), [busy, setBusy] = useState(false);
  if (status === 'loading') return null;
  if (status === 'authed' && canSeeDashboard(user)) return <Dashboard />;
  if (status === 'authed') return (
    <main className="login"><form onSubmit={(e) => { e.preventDefault(); signOut(); }}>
      <img src={logo} alt="Bluewater" /><p>The dashboard isn’t open to this account.</p><button>Log out</button><a href="/">Back to B.O.S.S</a>
    </form></main>
  );
  const submit = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    setBusy(true); setError('');
    try { await signIn(String(f.get('username')).trim(), String(f.get('password'))); }
    catch (err) { setError(err instanceof Error ? err.message : 'Login failed. Please try again.'); }
    setBusy(false);
  };
  return (
    <main className="login"><form onSubmit={submit}>
      <img src={logo} alt="Bluewater" />
      <label htmlFor="username">B.O.S.S username</label><input id="username" name="username" autoComplete="username" autoCapitalize="none" autoFocus required />
      <label htmlFor="password">Password</label><input id="password" name="password" type="password" autoComplete="current-password" required />
      <button disabled={busy}>{busy ? 'Signing in' : 'Sign in'}</button>
      {error && <p role="alert">{error}</p>}
    </form></main>
  );
}

createRoot(document.getElementById('root')!).render(<StrictMode><AuthProvider><Gate /></AuthProvider></StrictMode>);
