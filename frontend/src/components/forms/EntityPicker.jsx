import { useEffect, useRef, useState } from 'react'
import { Search, X } from 'lucide-react'
import { api } from '../../lib/api.js'
import { ENTITY_META } from '../../lib/format.js'

/** Search-as-you-type entity picker backed by GET /api/search. */
export default function EntityPicker({ label, value, onChange, placeholder, exclude, allowEmpty = true }) {
  const [query, setQuery] = useState('')
  const [results, setResults] = useState([])
  const [open, setOpen] = useState(false)
  const boxRef = useRef(null)

  useEffect(() => {
    if (query.trim().length < (allowEmpty ? 0 : 2) || (allowEmpty && !query.trim())) {
      if (!query.trim()) setResults([])
      return undefined
    }
    const timer = setTimeout(() => {
      api.get('/search', { q: query.trim(), labels: label || undefined, limit: 12 })
        .then((data) => setResults(data.items.filter((item) => item.id !== exclude)))
        .catch(() => setResults([]))
    }, 200)
    return () => clearTimeout(timer)
  }, [query, label, exclude, allowEmpty])

  useEffect(() => {
    const handler = (event) => {
      if (boxRef.current && !boxRef.current.contains(event.target)) setOpen(false)
    }
    document.addEventListener('mousedown', handler)
    return () => document.removeEventListener('mousedown', handler)
  }, [])

  const selected = value && typeof value === 'object' ? value : null

  return (
    <div ref={boxRef} className="relative">
      {selected ? (
        <div className="flex items-center justify-between gap-2 rounded-lg border border-charcoal-600 bg-charcoal-800 px-3 py-2 text-sm">
          <span className="flex min-w-0 items-center gap-2">
            <span className="h-2.5 w-2.5 shrink-0 rounded-full" style={{ background: ENTITY_META[selected.label]?.color }} />
            <span className="truncate text-slate-100">{selected.name}</span>
            <span className="shrink-0 text-xs text-slate-500">{selected.id}</span>
          </span>
          <button type="button" className="btn-ghost h-6 w-6 p-0" onClick={() => onChange(null)} aria-label="Clear selection">
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      ) : (
        <>
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-500" />
          <input
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            onFocus={() => setOpen(true)}
            placeholder={placeholder || `Search ${label ? `${label}s` : 'entities'}…`}
            className="input pl-9"
          />
          {open && query.trim() && (
            <ul className="card animate-fade-in absolute z-30 mt-1 max-h-64 w-full overflow-y-auto p-0">
              {results.length === 0 && <li className="px-3 py-2 text-sm text-slate-500">No matches</li>}
              {results.map((item) => (
                <li key={item.id}>
                  <button
                    type="button"
                    onClick={() => {
                      onChange(item)
                      setQuery('')
                      setOpen(false)
                    }}
                    className="flex w-full items-center gap-2 px-3 py-2 text-left text-sm hover:bg-charcoal-700"
                  >
                    <span className="h-2.5 w-2.5 shrink-0 rounded-full" style={{ background: ENTITY_META[item.label]?.color }} />
                    <span className="truncate text-slate-100">{item.name}</span>
                    <span className="ml-auto shrink-0 text-[11px] text-slate-500">{item.id}</span>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </>
      )}
    </div>
  )
}
