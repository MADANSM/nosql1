import { useState } from 'react'
import { NavLink, Outlet, useLocation } from 'react-router-dom'
import Sidebar, { NAV_ITEMS } from './Sidebar.jsx'
import Topbar from './Topbar.jsx'

export default function AppShell() {
  const [sidebarOpen, setSidebarOpen] = useState(false)
  const location = useLocation()
  const current = NAV_ITEMS.find((item) => location.pathname.startsWith(item.to) && item.to !== '/') || NAV_ITEMS[0]

  return (
    <div className="flex min-h-screen bg-navy-950">
      <Sidebar open={sidebarOpen} onClose={() => setSidebarOpen(false)} />
      <div className="flex min-w-0 flex-1 flex-col lg:pl-64">
        <Topbar title={current.label} onMenu={() => setSidebarOpen(true)} />
        <div className="border-b border-amber-500/20 bg-amber-500/[0.07] px-4 py-1.5 text-[11px] text-amber-100/80 lg:px-6">
          Synthetic training data: every person, organization, incident and location in this system is fictional.
          Investigative decision support only — network metrics are leads, never proof of criminal activity.
        </div>
        <main className="mx-auto w-full max-w-[1600px] flex-1 px-4 py-5 lg:px-6">
          <Outlet />
        </main>
        <footer className="px-4 py-3 text-center text-[11px] text-slate-600 lg:px-6">
          Crime Network Relationship Analysis · Neo4j · FastAPI · React · synthetic data
        </footer>
      </div>
    </div>
  )
}
