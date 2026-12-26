import { NavLink } from 'react-router-dom'
import {
  AlertTriangle, Building2, Car, FileText, Fingerprint, LayoutDashboard, MapPin, Network,
  Phone, Settings, Share2, Users, X,
} from 'lucide-react'

// The nine main menu items (numbers are shown in the sidebar, see below)
export const NAV_ITEMS = [
  { n: 1, label: 'Dashboard', to: '/', icon: LayoutDashboard },
  { n: 2, label: 'Criminal Profiles', to: '/profiles', icon: Users },
  { n: 3, label: 'Network Analysis', to: '/network', icon: Network },
  { n: 4, label: 'Relationship Explorer', to: '/explorer', icon: Share2 },
  { n: 5, label: 'Crime Incidents', to: '/incidents', icon: AlertTriangle },
  { n: 6, label: 'Organizations', to: '/organizations', icon: Building2 },
  { n: 7, label: 'Locations', to: '/locations', icon: MapPin },
  { n: 8, label: 'Reports', to: '/reports', icon: FileText },
  { n: 9, label: 'Settings', to: '/settings', icon: Settings },
]

// Supporting records that are managed from the same sidebar (unnumbered group)
export const ASSET_ITEMS = [
  { label: 'Vehicles', to: '/vehicles', icon: Car },
  { label: 'Phone Numbers', to: '/phone-numbers', icon: Phone },
  { label: 'Evidence', to: '/evidence', icon: Fingerprint },
]

function Item({ item, onClose }) {
  const to = item.to
  return (
    <NavLink to={to} end={to === '/'} onClick={onClose} className={({ isActive }) => `sidebar-item ${isActive ? 'sidebar-item-active' : ''}`}>
      {item.n && <span className="w-4 text-[11px] font-semibold tabular-nums text-slate-500">{item.n}</span>}
      <item.icon className="h-4 w-4 shrink-0" />
      <span className="truncate">{item.label}</span>
    </NavLink>
  )
}

export default function Sidebar({ open, onClose }) {
  return (
    <>
      {open && <div className="fixed inset-0 z-30 bg-navy-950/70 lg:hidden" onClick={onClose} />}
      <aside
        className={`fixed inset-y-0 left-0 z-40 flex w-64 flex-col border-r border-charcoal-600/60 bg-navy-900 transition-transform duration-200 lg:translate-x-0 ${
          open ? 'translate-x-0' : '-translate-x-full'
        }`}
      >
        <div className="flex items-center gap-3 border-b border-charcoal-600/60 px-4 py-4">
          <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-gradient-to-br from-accent to-indigo-600 shadow-glow">
            <Network className="h-5 w-5 text-white" />
          </div>
          <div className="min-w-0 flex-1">
            <p className="text-sm font-semibold leading-tight text-white">Crime Network<br />Analysis</p>
            <p className="text-[11px] text-slate-500">Investigator workbench</p>
          </div>
          <button type="button" onClick={onClose} className="btn-ghost h-8 w-8 p-0 lg:hidden" aria-label="Close menu">
            <X className="h-4 w-4" />
          </button>
        </div>
        <nav className="flex-1 space-y-0.5 overflow-y-auto px-3 py-4">
          {NAV_ITEMS.map((item) => (
            <Item key={item.label} item={item} onClose={onClose} />
          ))}
          <p className="mt-4 mb-1 px-3 text-[10px] font-semibold uppercase tracking-widest text-slate-500">Assets &amp; evidence</p>
          {ASSET_ITEMS.map((item) => (
            <Item key={item.label} item={item} onClose={onClose} />
          ))}
        </nav>
        <div className="border-t border-charcoal-600/60 px-4 py-3 text-[11px] leading-relaxed text-slate-500">
          Synthetic dataset · Neo4j graph database
          <br />
          Decision support only — not a guilt-detection system.
        </div>
      </aside>
    </>
  )
}
