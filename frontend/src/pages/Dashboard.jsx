import { useEffect, useMemo, useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import {
  AlertTriangle, Building2, FileText, Fingerprint, GitFork, MapPin, Network, Phone, Search, Share2, UserRound, Users,
} from 'lucide-react'
import { api } from '../lib/api.js'
import { ENTITY_META, formatDateTime, titleCase } from '../lib/format.js'
import { Card, EntityChip, ErrorState, Spinner, StatCard } from '../components/ui/Primitives.jsx'
import { DonutChart, HBarChart, MapScatter, TimelineChart } from '../components/charts/Charts.jsx'

const DISTRICT_COLORS = ['#22c55e', '#3b82f6', '#a855f7', '#f59e0b', '#ef4444', '#06b6d4', '#f472b6', '#84cc16']

export default function Dashboard() {
  const navigate = useNavigate()
  const [data, setData] = useState(null)
  const [summary, setSummary] = useState(null)
  const [incidents, setIncidents] = useState([])
  const [locations, setLocations] = useState([])
  const [error, setError] = useState('')

  const load = () => {
    setError('')
    Promise.all([
      api.get('/dashboard'),
      api.get('/analytics/summary'),
      api.get('/incidents', { page_size: 100 }),
      api.get('/locations', { page_size: 100 }),
    ])
      .then(([dash, sum, inc, loc]) => {
        setData(dash)
        setSummary(sum)
        setIncidents(inc.items)
        setLocations(loc.items)
      })
      .catch((err) => setError(err.message))
  }
  useEffect(load, [])

  const timeline = useMemo(() => {
    const counts = {}
    incidents.forEach((incident) => {
      const month = String(incident.properties.date || '').slice(0, 7)
      if (/^\d{4}-\d{2}$/.test(month)) counts[month] = (counts[month] || 0) + 1
    })
    const months = Object.keys(counts).sort()
    if (months.length === 0) return []
    // Fill the gaps so quiet months show as zero instead of being skipped
    const filled = []
    let [year, month] = months[0].split('-').map(Number)
    const [endYear, endMonth] = months[months.length - 1].split('-').map(Number)
    while (year < endYear || (year === endYear && month <= endMonth)) {
      const key = `${year}-${String(month).padStart(2, '0')}`
      filled.push({ month: key, incidents: counts[key] || 0 })
      month += 1
      if (month > 12) { month = 1; year += 1 }
    }
    return filled
  }, [incidents])

  const mapPoints = useMemo(() => {
    const districts = [...new Set(locations.map((l) => l.properties.district))]
    return locations
      .filter((l) => l.properties.lat && l.properties.lng)
      .map((l) => ({ id: l.id, name: l.name, lat: l.properties.lat, lng: l.properties.lng, color: DISTRICT_COLORS[districts.indexOf(l.properties.district) % DISTRICT_COLORS.length] }))
  }, [locations])

  if (error) return <ErrorState message={error} onRetry={load} />
  if (!data || !summary) return <Spinner label="Loading dashboard statistics…" />

  const totals = data.totals
  const connection = data.connection

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-end justify-between gap-2">
        <div>
          <h2 className="text-lg font-semibold text-white">Investigator Dashboard</h2>
          <p className="text-sm text-slate-400">Live figures from the Neo4j graph — nothing on this page is hard-coded.</p>
        </div>
        <span className="text-xs text-slate-500">Updated {new Date().toLocaleTimeString()}</span>
      </div>

      <div className="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-6">
        <StatCard label="Total entities" value={totals.entities} icon={Network} color="text-accent-soft" onClick={() => navigate('/profiles')} />
        <StatCard label="Persons" value={totals.persons} icon={Users} color="text-sky-400" />
        <StatCard label="Organizations" value={totals.organizations} icon={Building2} color="text-purple-400" />
        <StatCard label="Incidents" value={totals.incidents} icon={AlertTriangle} color="text-red-400" />
        <StatCard label="Relationships" value={totals.relationships} icon={GitFork} color="text-emerald-400" />
        <StatCard label="Avg. connections / entity" value={connection.avg_degree} hint={`densest record: ${connection.max_degree} links`} icon={Share2} color="text-amber-400" />
      </div>

      <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
        <StatCard label="Locations" value={totals.locations} icon={MapPin} color="text-green-400" />
        <StatCard label="Vehicles" value={totals.vehicles} icon={FileText} color="text-yellow-400" />
        <StatCard label="Phone numbers" value={totals.phone_numbers} icon={Phone} color="text-cyan-400" />
        <StatCard label="Evidence items" value={totals.evidence} icon={Fingerprint} color="text-pink-400" />
      </div>

      <div className="grid grid-cols-1 gap-4 xl:grid-cols-3">
        <Card title="Entity types" subtitle="Records by type">
          <DonutChart data={data.by_label.map((d) => ({ name: d.label, value: d.count }))} colors={Object.fromEntries(Object.entries(ENTITY_META).map(([k, v]) => [k, v.color]))} />
        </Card>
        <Card title="Crime categories" subtitle="Incidents by category">
          <HBarChart data={data.incident_categories.map((c) => ({ name: c.category, value: c.count }))} color="#ef4444" />
        </Card>
        <Card title="Network structure" subtitle="Whole-graph statistics">
          <dl className="grid grid-cols-2 gap-3 text-sm">
            <div className="rounded-lg bg-charcoal-800/70 p-3"><dt className="stat-label">Density</dt><dd className="mt-1 text-xl font-semibold text-white">{summary.density}</dd></div>
            <div className="rounded-lg bg-charcoal-800/70 p-3"><dt className="stat-label">Communities</dt><dd className="mt-1 text-xl font-semibold text-white">{summary.community_count}</dd></div>
            <div className="rounded-lg bg-charcoal-800/70 p-3"><dt className="stat-label">Components</dt><dd className="mt-1 text-xl font-semibold text-white">{summary.components}</dd></div>
            <div className="rounded-lg bg-charcoal-800/70 p-3"><dt className="stat-label">Isolated nodes</dt><dd className="mt-1 text-xl font-semibold text-white">{summary.isolated_nodes}</dd></div>
            <div className="col-span-2 rounded-lg bg-charcoal-800/70 p-3"><dt className="stat-label">Average clustering</dt><dd className="mt-1 text-xl font-semibold text-white">{summary.avg_clustering}</dd></div>
          </dl>
          <p className="mt-3 text-[11px] leading-relaxed text-slate-500">{summary.disclaimer}</p>
        </Card>
      </div>

      <div className="grid grid-cols-1 gap-4 xl:grid-cols-3">
        <Card title="Geographic distribution" subtitle="Documented entities per district" className="xl:col-span-2">
          <HBarChart data={data.districts.map((d) => ({ name: d.district, value: d.entities }))} color="#22c55e" height={Math.max(220, data.districts.length * 34)} />
        </Card>
        <Card title="District map" subtitle="Fictional coordinates of recorded locations">
          <MapScatter locations={mapPoints} height={Math.max(220, data.districts.length * 34)} />
        </Card>
      </div>

      <div className="grid grid-cols-1 gap-4 xl:grid-cols-3">
        <Card title="Relationship types" subtitle="How records are connected">
          <HBarChart data={data.relationship_types.map((r) => ({ name: r.type.replace(/_/g, ' ').toLowerCase(), value: r.count }))} color="#3b82f6" />
        </Card>
        <Card title="Incident timeline" subtitle="Incidents per month">
          <TimelineChart data={timeline} />
        </Card>
        <Card title="Connection statistics" subtitle="Most connected entities">
          <ul className="divide-y divide-charcoal-600/60">
            {connection.most_connected.map((entity, index) => (
              <li key={entity.id}>
                <Link to={`/entities/${entity.id}`} className="flex items-center gap-3 py-2 text-sm hover:text-white">
                  <span className="w-4 text-xs text-slate-500">{index + 1}</span>
                  <span className="h-2.5 w-2.5 rounded-full" style={{ background: ENTITY_META[entity.label]?.color }} />
                  <span className="truncate text-slate-200">{entity.name}</span>
                  <span className="ml-auto text-xs tabular-nums text-slate-400">{entity.degree} links</span>
                </Link>
              </li>
            ))}
          </ul>
          <div className="mt-3 grid grid-cols-2 gap-2 text-xs text-slate-400">
            <div className="rounded-lg bg-charcoal-800/70 p-2">Avg. degree <span className="float-right font-semibold text-white">{connection.avg_degree}</span></div>
            <div className="rounded-lg bg-charcoal-800/70 p-2">Isolated <span className="float-right font-semibold text-white">{connection.isolated_nodes}</span></div>
          </div>
        </Card>
      </div>

      <div className="grid grid-cols-1 gap-4 xl:grid-cols-3">
        <Card title="Recently added records" subtitle="Newest entries in the database" className="xl:col-span-2">
          <ul className="divide-y divide-charcoal-600/60">
            {data.recent.map((entity) => (
              <li key={entity.id} className="flex flex-wrap items-center gap-3 py-2">
                <EntityChip entity={entity} onClick={() => navigate(`/entities/${entity.id}`)} />
                <span className="text-xs capitalize text-slate-500">{entity.label}</span>
                <span className="ml-auto text-xs text-slate-500">{formatDateTime(entity.properties.created_at)}</span>
              </li>
            ))}
          </ul>
        </Card>
        <Card title="Investigation status" subtitle="Persons by status">
          <ul className="space-y-2">
            {data.persons_by_status.map((row) => (
              <li key={row.status} className="flex items-center justify-between text-sm">
                <span className="capitalize text-slate-200">{titleCase(row.status)}</span>
                <span className="rounded-full bg-charcoal-700 px-2 py-0.5 text-xs tabular-nums text-slate-300">{row.count}</span>
              </li>
            ))}
          </ul>
          <h3 className="mt-4 mb-2 text-xs font-semibold uppercase tracking-wider text-slate-500">Incidents by status</h3>
          <ul className="space-y-2">
            {data.incident_statuses.map((row) => (
              <li key={row.status} className="flex items-center justify-between text-sm">
                <span className="capitalize text-slate-200">{titleCase(row.status)}</span>
                <span className="rounded-full bg-charcoal-700 px-2 py-0.5 text-xs tabular-nums text-slate-300">{row.count}</span>
              </li>
            ))}
          </ul>
        </Card>
      </div>

      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
        {[
          { to: '/profiles', icon: UserRound, title: 'Criminal profiles', text: 'Open, edit and link person records' },
          { to: '/explorer', icon: Share2, title: 'Relationship explorer', text: 'Interactive graph with paths and shared connections' },
          { to: '/network', icon: Network, title: 'Network analysis', text: 'Centrality, communities and relationship strength' },
          { to: '/reports', icon: FileText, title: 'Reports', text: 'Generate and export investigation reports' },
        ].map((shortcut) => (
          <Link key={shortcut.to} to={shortcut.to} className="card card-hover flex items-center gap-3 p-4">
            <shortcut.icon className="h-5 w-5 text-accent-soft" />
            <div>
              <p className="text-sm font-medium text-white">{shortcut.title}</p>
              <p className="text-xs text-slate-400">{shortcut.text}</p>
            </div>
          </Link>
        ))}
      </div>

      <div className="flex items-start gap-2 rounded-lg border border-charcoal-600/60 bg-charcoal-800/50 px-3 py-2 text-xs text-slate-400">
        <Search className="mt-0.5 h-4 w-4 shrink-0 text-slate-500" />
        Use the search box in the top bar to find any record by id, name, alias, plate, phone number or description.
      </div>
    </div>
  )
}
