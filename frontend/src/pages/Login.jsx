import { useState } from 'react'
import { Navigate, useLocation, useNavigate } from 'react-router-dom'
import { Lock, Network, ShieldAlert, UserRound } from 'lucide-react'
import { useAuth } from '../context/AuthContext.jsx'

const DEMO_ACCOUNTS = [
  { role: 'admin', username: 'admin', password: 'Admin@123', note: 'Full access + user management' },
  { role: 'investigator', username: 'investigator', password: 'Investigator@123', note: 'Read & write case records' },
  { role: 'viewer', username: 'viewer', password: 'Viewer@123', note: 'Read-only, no sensitive records' },
]

export default function Login() {
  const { user, login } = useAuth()
  const navigate = useNavigate()
  const location = useLocation()
  const [username, setUsername] = useState('investigator')
  const [password, setPassword] = useState('Investigator@123')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)

  if (user) return <Navigate to={location.state?.from || '/'} replace />

  const submit = async (event) => {
    event.preventDefault()
    setError('')
    setBusy(true)
    try {
      await login(username, password)
      navigate(location.state?.from || '/', { replace: true })
    } catch (err) {
      setError(err.message)
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="flex min-h-screen items-center justify-center bg-gradient-to-br from-navy-950 via-navy-900 to-navy-800 p-4">
      <div className="grid w-full max-w-4xl gap-6 lg:grid-cols-2">
        <div className="animate-slide-in hidden flex-col justify-center lg:flex">
          <div className="mb-6 flex items-center gap-3">
            <div className="flex h-11 w-11 items-center justify-center rounded-xl bg-gradient-to-br from-accent to-indigo-600 shadow-glow">
              <Network className="h-6 w-6 text-white" />
            </div>
            <div>
              <p className="text-lg font-semibold text-white">Crime Network Analysis</p>
              <p className="text-xs text-slate-400">Investigator workbench · Neo4j · FastAPI · React</p>
            </div>
          </div>
          <h1 className="text-3xl font-bold leading-tight text-white">Map the relationships.<br />Follow the documented links.</h1>
          <p className="mt-4 text-sm leading-relaxed text-slate-300">
            Profiles, incidents, organizations, locations, vehicles, phone numbers and evidence live in one graph.
            Explore direct and indirect connections, run shortest-path and community analysis, and export
            investigation reports — all on a clearly fictional dataset.
          </p>
          <div className="mt-6 flex gap-2 rounded-xl border border-amber-500/30 bg-amber-500/10 p-3 text-xs text-amber-100/90">
            <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0 text-amber-400" />
            <span>
              <strong>Synthetic data only.</strong> Every record is fictional. This system supports investigators; it does not
              decide guilt, and network metrics are never evidence on their own.
            </span>
          </div>
        </div>

        <form onSubmit={submit} className="card animate-fade-in p-6 sm:p-8">
          <h2 className="text-xl font-semibold text-white">Sign in</h2>
          <p className="mt-1 text-sm text-slate-400">Use one of the demo investigator accounts.</p>
          {error && <p className="mt-3 rounded-lg border border-red-500/40 bg-red-500/10 px-3 py-2 text-sm text-red-200">{error}</p>}
          <label className="label mt-4">Username</label>
          <div className="relative">
            <UserRound className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-500" />
            <input className="input pl-9" value={username} onChange={(e) => setUsername(e.target.value)} autoComplete="username" autoFocus />
          </div>
          <label className="label mt-4">Password</label>
          <div className="relative">
            <Lock className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-500" />
            <input className="input pl-9" type="password" value={password} onChange={(e) => setPassword(e.target.value)} autoComplete="current-password" />
          </div>
          <button type="submit" className="btn-primary mt-6 w-full" disabled={busy}>
            {busy ? 'Signing in…' : 'Sign in'}
          </button>
          <div className="mt-6 border-t border-charcoal-600/60 pt-4">
            <p className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">Demo accounts (default passwords from .env)</p>
            <ul className="mt-2 space-y-1.5">
              {DEMO_ACCOUNTS.map((account) => (
                <li key={account.username}>
                  <button
                    type="button"
                    onClick={() => {
                      setUsername(account.username)
                      setPassword(account.password)
                    }}
                    className="flex w-full items-center justify-between rounded-lg border border-charcoal-600/60 bg-charcoal-800/60 px-3 py-2 text-left text-xs transition hover:border-accent/50"
                  >
                    <span>
                      <span className="font-medium capitalize text-accent-soft">{account.role}</span>
                      <span className="ml-2 text-slate-300">{account.username} / {account.password}</span>
                    </span>
                    <span className="text-slate-500">{account.note}</span>
                  </button>
                </li>
              ))}
            </ul>
          </div>
        </form>
      </div>
    </div>
  )
}
