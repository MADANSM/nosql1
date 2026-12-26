import { useEffect, useRef, useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { LogOut, Menu, Search, ShieldCheck, UserRound } from 'lucide-react'
import { api } from '../../lib/api.js'
import { useAuth } from '../../context/AuthContext.jsx'
import { ENTITY_META } from '../../lib/format.js'

function GlobalSearch() {
  const [query, setQuery] = useState('')
  const [results, setResults] = useState([])
  const [open, setOpen] = useState(false)
  const boxRef = useRef(null)
  const navigate = useNavigate()

  useEffect(() => {
    if (query.trim().length < 2) {
      setResults([])
      return undefined
    }
    const timer = setTimeout(() => {
      api.get('/search', { q: query.trim(), limit: 8 })
        .then((data) => {
          setResults(data.items)
          setOpen(true)
        })
        .catch(() => setResults([]))
    }, 250)
    return () => clearTimeout(timer)
  }, [query])

  useEffect(() => {
    const onClick = (event) => {
      if (boxRef.current && !boxRef.current.contains(event.target)) setOpen(false)
    }
    document.addEventListener('mousedown', onClick)
    return () => document.removeEventListener('mousedown', onClick)
  }, [])

  return (
    <div ref={boxRef} className="relative w-full max-w-xl">
      <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-500" />
      <input
        value={query}
        onChange={(event) => setQuery(event.target.value)}
        onFocus={() => results.length && setOpen(true)}
        placeholder="Search name, alias, id, plate, phone, description…"
        className="input pl-9"
        aria-label="Global search"
      />
      {open && results.length > 0 && (
        <ul className="card animate-fade-in absolute z-40 mt-1 w-full overflow-hidden p-0">
          {results.map((item) => (
            <li key={item.id}>
              <Link
                to={`/entities/${item.id}`}
                onClick={() => {
                  setOpen(false)
                  setQuery('')
                }}
                className="flex items-center gap-2 px-3 py-2 text-sm hover:bg-charcoal-700"
              >
                <span className="h-2.5 w-2.5 shrink-0 rounded-full" style={{ backgroundColor: ENTITY_META[item.label]?.color }} />
                <span className="truncate text-slate-100">{item.name}</span>
                <span className="ml-auto shrink-0 text-[11px] text-slate-500">{item.label}</span>
              </Link>
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}

export default function Topbar({ title, onMenu }) {
  const { user, logout } = useAuth()
  const [menuOpen, setMenuOpen] = useState(false)
  return (
    <header className="sticky top-0 z-20 flex h-16 items-center gap-3 border-b border-charcoal-600/60 bg-navy-900/95 px-4 backdrop-blur lg:px-6">
      <button type="button" onClick={onMenu} className="btn-ghost h-9 w-9 p-0 lg:hidden" aria-label="Open menu">
        <Menu className="h-5 w-5" />
      </button>
      <h1 className="hidden truncate text-base font-semibold text-white md:block">{title}</h1>
      <div className="ml-auto flex-1 sm:ml-4">
        <GlobalSearch />
      </div>
      <div className="relative">
        <button type="button" onClick={() => setMenuOpen((v) => !v)} className="btn-ghost flex items-center gap-2 px-2">
          <span className="flex h-9 w-9 items-center justify-center rounded-full bg-charcoal-700 text-accent-soft">
            <UserRound className="h-5 w-5" />
          </span>
          <span className="hidden text-left sm:block">
            <span className="block text-sm font-medium text-white">{user?.full_name}</span>
            <span className="block text-[11px] capitalize text-slate-400">{user?.role}</span>
          </span>
        </button>
        {menuOpen && (
          <div className="card animate-fade-in absolute right-0 z-30 mt-2 w-56 overflow-hidden p-0">
            <Link to="/settings" onClick={() => setMenuOpen(false)} className="block px-4 py-2.5 text-sm hover:bg-charcoal-700">
              Account settings
            </Link>
            <Link to="/settings#security" onClick={() => setMenuOpen(false)} className="flex items-center gap-2 px-4 py-2.5 text-sm hover:bg-charcoal-700">
              <ShieldCheck className="h-4 w-4 text-accent-soft" /> Change password
            </Link>
            <button
              type="button"
              onClick={() => {
                logout()
              }}
              className="flex w-full items-center gap-2 border-t border-charcoal-600/60 px-4 py-2.5 text-left text-sm text-red-300 hover:bg-red-500/10"
            >
              <LogOut className="h-4 w-4" /> Sign out
            </button>
          </div>
        )}
      </div>
    </header>
  )
}
