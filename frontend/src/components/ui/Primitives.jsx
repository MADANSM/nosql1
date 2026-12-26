import { useEffect } from 'react'
import { AlertTriangle, Inbox, Loader2, X } from 'lucide-react'
import { ENTITY_META, STATUS_COLORS, titleCase } from '../../lib/format.js'

export function Card({ title, subtitle, actions, children, className = '', padded = true }) {
  return (
    <section className={`card ${className}`}>
      {(title || actions) && (
        <header className="flex flex-wrap items-center justify-between gap-2 border-b border-charcoal-600/60 px-4 py-3">
          <div>
            {title && <h2 className="text-sm font-semibold text-white">{title}</h2>}
            {subtitle && <p className="mt-0.5 text-xs text-slate-400">{subtitle}</p>}
          </div>
          {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
        </header>
      )}
      <div className={padded ? 'p-4' : ''}>{children}</div>
    </section>
  )
}

export function StatCard({ label, value, hint, icon: Icon, color = 'text-accent-soft', onClick }) {
  return (
    <div
      onClick={onClick}
      className={`card card-hover flex items-center gap-4 p-4 ${onClick ? 'cursor-pointer' : ''}`}
    >
      {Icon && (
        <div className={`flex h-11 w-11 shrink-0 items-center justify-center rounded-lg bg-charcoal-700 ${color}`}>
          <Icon className="h-5 w-5" />
        </div>
      )}
      <div className="min-w-0">
        <div className="stat-value">{value}</div>
        <div className="stat-label mt-0.5">{label}</div>
        {hint && <div className="mt-1 truncate text-[11px] text-slate-500">{hint}</div>}
      </div>
    </div>
  )
}

export function Badge({ children, color, className = '' }) {
  const style = color || STATUS_COLORS[children] || STATUS_COLORS.standard
  return <span className={`badge ${style} ${className}`}>{titleCase(children)}</span>
}

export function EntityChip({ entity, onClick, size = 'sm' }) {
  if (!entity) return null
  const color = ENTITY_META[entity.label]?.color || '#94a3b8'
  const padding = size === 'sm' ? 'px-2 py-0.5 text-xs' : 'px-3 py-1.5 text-sm'
  return (
    <button
      type="button"
      onClick={onClick}
      className={`inline-flex max-w-full items-center gap-2 rounded-full border border-charcoal-500 bg-charcoal-800 ${padding} font-medium text-slate-100 transition hover:border-accent/60 ${onClick ? '' : 'cursor-default'}`}
      title={`${entity.label} · ${entity.id}`}
    >
      <span className="h-2.5 w-2.5 shrink-0 rounded-full" style={{ backgroundColor: color }} />
      <span className="truncate">{entity.name}</span>
      <span className="hidden shrink-0 text-[11px] text-slate-400 sm:inline">{entity.id}</span>
    </button>
  )
}

export function Modal({ open, onClose, title, subtitle, children, footer, wide = false }) {
  useEffect(() => {
    if (!open) return undefined
    const onKey = (event) => event.key === 'Escape' && onClose?.()
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [open, onClose])
  if (!open) return null
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
      <div className="absolute inset-0 bg-navy-950/80 backdrop-blur-sm" onClick={onClose} />
      <div className={`card animate-fade-in relative z-10 flex max-h-[90vh] w-full flex-col ${wide ? 'max-w-3xl' : 'max-w-lg'}`}>
        <header className="flex items-start justify-between gap-4 border-b border-charcoal-600/60 px-5 py-4">
          <div>
            <h3 className="text-base font-semibold text-white">{title}</h3>
            {subtitle && <p className="mt-0.5 text-xs text-slate-400">{subtitle}</p>}
          </div>
          <button type="button" onClick={onClose} className="btn-ghost -mr-2 h-8 w-8 p-0" aria-label="Close">
            <X className="h-4 w-4" />
          </button>
        </header>
        <div className="overflow-y-auto px-5 py-4">{children}</div>
        {footer && <footer className="flex flex-wrap justify-end gap-2 border-t border-charcoal-600/60 px-5 py-3">{footer}</footer>}
      </div>
    </div>
  )
}

export function Field({ label, hint, error, children, className = '' }) {
  return (
    <div className={className}>
      {label && <label className="label">{label}</label>}
      {children}
      {hint && !error && <p className="mt-1 text-[11px] text-slate-500">{hint}</p>}
      {error && <p className="mt-1 text-[11px] text-red-400">{error}</p>}
    </div>
  )
}

export function EmptyState({ icon: Icon = Inbox, title, description, action }) {
  return (
    <div className="flex flex-col items-center justify-center px-6 py-12 text-center">
      <Icon className="mb-3 h-8 w-8 text-slate-500" />
      <p className="text-sm font-medium text-slate-200">{title}</p>
      {description && <p className="mt-1 max-w-md text-xs text-slate-400">{description}</p>}
      {action && <div className="mt-4">{action}</div>}
    </div>
  )
}

export function Spinner({ label = 'Loading…' }) {
  return (
    <div className="flex items-center justify-center gap-2 py-12 text-sm text-slate-400">
      <Loader2 className="h-5 w-5 animate-spin text-accent" />
      {label}
    </div>
  )
}

export function ErrorState({ message, onRetry }) {
  return (
    <div className="flex flex-col items-center justify-center gap-2 rounded-xl border border-red-500/30 bg-red-500/10 px-6 py-10 text-center">
      <AlertTriangle className="h-7 w-7 text-red-400" />
      <p className="text-sm font-medium text-red-200">{message || 'Something went wrong.'}</p>
      {onRetry && (
        <button type="button" onClick={onRetry} className="btn-secondary mt-2">
          Try again
        </button>
      )}
    </div>
  )
}

export function Tabs({ tabs, value, onChange }) {
  return (
    <div className="flex flex-wrap gap-1 border-b border-charcoal-600/60">
      {tabs.map((tab) => (
        <button
          key={tab.id}
          type="button"
          onClick={() => onChange(tab.id)}
          className={`-mb-px border-b-2 px-3 py-2 text-sm font-medium transition ${
            value === tab.id
              ? 'border-accent text-accent-soft'
              : 'border-transparent text-slate-400 hover:text-slate-200'
          }`}
        >
          {tab.label}
          {tab.count !== undefined && <span className="ml-1.5 text-xs text-slate-500">{tab.count}</span>}
        </button>
      ))}
    </div>
  )
}

export function Disclaimer({ text, className = '' }) {
  return (
    <div className={`flex gap-2 rounded-lg border border-amber-500/30 bg-amber-500/10 px-3 py-2 text-xs leading-relaxed text-amber-100/90 ${className}`}>
      <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-400" />
      <span>{text}</span>
    </div>
  )
}

export function PropertyTable({ properties, skip = [] }) {
  const rows = Object.entries(properties || {}).filter(([key]) => !skip.includes(key))
  return (
    <dl className="grid grid-cols-1 gap-x-6 gap-y-2 sm:grid-cols-2">
      {rows.map(([key, value]) => (
        <div key={key} className="flex flex-col border-b border-charcoal-600/40 py-1.5">
          <dt className="text-[11px] uppercase tracking-wide text-slate-500">{titleCase(key)}</dt>
          <dd className="text-sm break-words text-slate-100">
            {Array.isArray(value) ? value.join(', ') || '—' : value === null || value === '' ? '—' : formatValue(String(value))}
          </dd>
        </div>
      ))}
    </dl>
  )
}

/** Vocabulary values such as `under_investigation` read better title-cased. */
function formatValue(value) {
  return /^[a-z0-9]+(_[a-z0-9]+)+$/.test(value) ? titleCase(value) : value
}
