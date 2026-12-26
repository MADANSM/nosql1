import { useEffect, useRef, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { Pencil, Plus, Trash2, UserRound } from 'lucide-react'
import { api } from '../lib/api.js'
import { formatDate, formatDateTime, titleCase } from '../lib/format.js'
import { useAuth } from '../context/AuthContext.jsx'
import { useToast } from '../components/ui/Toast.jsx'
import { Badge, Card, EmptyState, Modal } from '../components/ui/Primitives.jsx'
import DataTable from '../components/ui/DataTable.jsx'
import EntityForm, { FORM_SCHEMAS } from '../components/forms/EntityForm.jsx'

/* How each entity type is listed: columns and filter controls. */
const LIST_CONFIG = {
  Person: {
    title: 'Criminal Profiles',
    description: 'Person records with aliases, status and sensitivity. Open a profile to see its connections and network metrics.',
    columns: [
      { key: 'name', header: 'Name / aliases', render: (row) => (
        <div className="flex items-center gap-2">
          <span className="h-2.5 w-2.5 shrink-0 rounded-full bg-[#3b82f6]" />
          <div>
            <p className="font-medium text-white">{row.name}</p>
            <p className="text-[11px] text-slate-500">{row.id}{row.properties.aliases?.length ? ` · ${row.properties.aliases.join(', ')}` : ''}</p>
          </div>
        </div>) },
      { key: 'status', header: 'Status', render: (row) => <Badge>{row.properties.status}</Badge> },
      { key: 'sensitivity', header: 'Sensitivity', render: (row) => <Badge>{row.properties.sensitivity || 'standard'}</Badge> },
      { key: 'age', header: 'Age', hideSm: true, render: (row) => row.properties.age ?? '—' },
      { key: 'degree', header: 'Links', render: (row) => <span className="tabular-nums">{row.degree}</span> },
      { key: 'created', header: 'Added', hideSm: true, render: (row) => formatDateTime(row.properties.created_at) },
    ],
    filters: [
      { key: 'status', label: 'Status', type: 'select', options: ['under_investigation', 'person_of_interest', 'witness', 'cleared'] },
      { key: 'sensitivity', label: 'Sensitivity', type: 'select', options: ['standard', 'sensitive'] },
    ],
    extraFields: ['notes'],
  },
  Organization: {
    title: 'Organizations',
    description: 'Documented organizations, crews and front companies. Open one to inspect members, associates and linked incidents.',
    columns: [
      { key: 'name', header: 'Name', render: (row) => (
        <div className="flex items-center gap-2">
          <span className="h-2.5 w-2.5 shrink-0 rounded-full bg-[#a855f7]" />
          <div>
            <p className="font-medium text-white">{row.name}</p>
            <p className="text-[11px] text-slate-500">{row.id}</p>
          </div>
        </div>) },
      { key: 'org_type', header: 'Type', render: (row) => <span className="capitalize">{titleCase(row.properties.org_type)}</span> },
      { key: 'status', header: 'Status', render: (row) => <Badge>{row.properties.status}</Badge> },
      { key: 'degree', header: 'Links', render: (row) => <span className="tabular-nums">{row.degree}</span> },
      { key: 'created', header: 'Added', hideSm: true, render: (row) => formatDateTime(row.properties.created_at) },
    ],
    filters: [
      { key: 'org_type', label: 'Type', type: 'select', options: ['criminal_network', 'street_crew', 'front_company', 'fraud_ring', 'burglary_crew', 'community_organization', 'other'] },
      { key: 'status', label: 'Status', type: 'select', options: ['active', 'dormant', 'dismantled'] },
    ],
    extraFields: ['notes'],
  },
  Location: {
    title: 'Locations',
    description: 'Addresses, facilities and meeting places with district and coordinates. Open one to see which entities are documented there.',
    columns: [
      { key: 'name', header: 'Name', render: (row) => (
        <div className="flex items-center gap-2">
          <span className="h-2.5 w-2.5 shrink-0 rounded-full bg-[#22c55e]" />
          <div>
            <p className="font-medium text-white">{row.name}</p>
            <p className="text-[11px] text-slate-500">{row.id} · {row.properties.address || '—'}</p>
          </div>
        </div>) },
      { key: 'district', header: 'District', render: (row) => row.properties.district },
      { key: 'location_type', header: 'Type', hideSm: true, render: (row) => <span className="capitalize">{titleCase(row.properties.location_type)}</span> },
      { key: 'degree', header: 'Entities', render: (row) => <span className="tabular-nums">{row.degree}</span> },
    ],
    filters: [
      { key: 'district', label: 'District', type: 'text', placeholder: 'e.g. Harborside' },
      { key: 'location_type', label: 'Type', type: 'select', options: ['residence', 'warehouse', 'port', 'public_market', 'office_park', 'shopping_arcade', 'shop', 'transit_station', 'pier', 'sports_facility', 'community_center', 'road_checkpoint', 'office', 'apartment_block', 'other'] },
    ],
  },
  Vehicle: {
    title: 'Vehicles',
    description: 'Vehicles documented in connection with persons, organizations or incidents.',
    columns: [
      { key: 'plate', header: 'Plate', render: (row) => (
        <div className="flex items-center gap-2">
          <span className="h-2.5 w-2.5 shrink-0 rounded-full bg-[#f59e0b]" />
          <div>
            <p className="font-medium text-white">{row.name}</p>
            <p className="text-[11px] text-slate-500">{row.id}</p>
          </div>
        </div>) },
      { key: 'vehicle', header: 'Vehicle', render: (row) => `${row.properties.make || ''} ${row.properties.model || ''}`.trim() || '—' },
      { key: 'year', header: 'Year', render: (row) => row.properties.year ?? '—' },
      { key: 'color', header: 'Color', hideSm: true, render: (row) => row.properties.color || '—' },
      { key: 'degree', header: 'Links', render: (row) => <span className="tabular-nums">{row.degree}</span> },
    ],
    filters: [{ key: 'vehicle_type', label: 'Type', type: 'text', placeholder: 'car, truck…' }],
  },
  PhoneNumber: {
    title: 'Phone Numbers',
    description: 'Phone numbers (all in the fictional 555-01xx range) and who used them.',
    columns: [
      { key: 'number', header: 'Number', render: (row) => (
        <div className="flex items-center gap-2">
          <span className="h-2.5 w-2.5 shrink-0 rounded-full bg-[#06b6d4]" />
          <div>
            <p className="font-mono font-medium text-white">{row.name}</p>
            <p className="text-[11px] text-slate-500">{row.id}</p>
          </div>
        </div>) },
      { key: 'carrier', header: 'Carrier', render: (row) => row.properties.carrier || '—' },
      { key: 'phone_type', header: 'Type', hideSm: true, render: (row) => row.properties.phone_type || '—' },
      { key: 'degree', header: 'Links', render: (row) => <span className="tabular-nums">{row.degree}</span> },
    ],
    filters: [{ key: 'phone_type', label: 'Type', type: 'text', placeholder: 'mobile, burner…' }],
  },
  Evidence: {
    title: 'Evidence',
    description: 'Evidence items with custody status and the incidents or persons they are linked to.',
    columns: [
      { key: 'description', header: 'Description', render: (row) => (
        <div className="flex items-center gap-2">
          <span className="h-2.5 w-2.5 shrink-0 rounded-full bg-[#f472b6]" />
          <div>
            <p className="font-medium text-white">{row.name.length > 70 ? `${row.name.slice(0, 68)}…` : row.name}</p>
            <p className="text-[11px] text-slate-500">{row.id} · {titleCase(row.properties.evidence_type)}</p>
          </div>
        </div>) },
      { key: 'collected_on', header: 'Collected', render: (row) => formatDate(row.properties.collected_on) },
      { key: 'status', header: 'Status', render: (row) => <Badge>{row.properties.status}</Badge> },
      { key: 'degree', header: 'Links', render: (row) => <span className="tabular-nums">{row.degree}</span> },
    ],
    filters: [
      { key: 'status', label: 'Status', type: 'select', options: ['in_custody', 'under_analysis', 'released', 'archived'] },
      { key: 'evidence_type', label: 'Type', type: 'text', placeholder: 'document, device…' },
    ],
  },
  Incident: {
    title: 'Crime Incidents',
    description: 'Incidents with category, date, status and the entities documented as involved. Filter by category, status or date range.',
    columns: [
      { key: 'title', header: 'Incident', render: (row) => (
        <div className="flex items-center gap-2">
          <span className="h-2.5 w-2.5 shrink-0 rounded-full bg-[#ef4444]" />
          <div>
            <p className="font-medium text-white">{row.name}</p>
            <p className="text-[11px] text-slate-500">{row.id}</p>
          </div>
        </div>) },
      { key: 'category', header: 'Category', render: (row) => row.properties.category },
      { key: 'date', header: 'Date', render: (row) => formatDate(row.properties.date) },
      { key: 'status', header: 'Status', render: (row) => <Badge>{row.properties.status}</Badge> },
      { key: 'sensitivity', header: 'Sensitivity', hideSm: true, render: (row) => <Badge>{row.properties.sensitivity || 'standard'}</Badge> },
      { key: 'degree', header: 'Entities', render: (row) => <span className="tabular-nums">{row.degree}</span> },
    ],
    filters: [
      { key: 'category', label: 'Category', type: 'select', options: ['Smuggling', 'Drug Distribution', 'Fraud', 'Burglary', 'Assault', 'Forgery', 'Money Laundering', 'Handling Stolen Property', 'Other'] },
      { key: 'status', label: 'Status', type: 'select', options: ['open', 'under_investigation', 'closed'] },
      { key: 'date_from', label: 'From', type: 'date' },
      { key: 'date_to', label: 'To', type: 'date' },
    ],
  },
}

export default function EntityList({ label }) {
  const config = LIST_CONFIG[label]
  const path = FORM_SCHEMAS[label].path
  const navigate = useNavigate()
  const toast = useToast()
  const { canWrite } = useAuth()
  const [items, setItems] = useState([])
  const [total, setTotal] = useState(0)
  const [page, setPage] = useState(1)
  const [pageSize] = useState(15)
  const [search, setSearch] = useState('')
  const [sort, setSort] = useState(label === 'Incident' ? 'recent' : 'name')
  const [filters, setFilters] = useState({})
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [modal, setModal] = useState(null) // { mode: 'create' | 'edit', record? }
  const [deleting, setDeleting] = useState(null)
  const debounce = useRef(null)

  const load = () => {
    setLoading(true)
    setError('')
    api.get(`/${path}`, { search, page, page_size: pageSize, sort, ...filters })
      .then((data) => {
        setItems(data.items)
        setTotal(data.total)
      })
      .catch((err) => setError(err.message))
      .finally(() => setLoading(false))
  }
  useEffect(load, [page, pageSize, sort, filters, path])

  // debounce the free-text search so we do not query on every keystroke
  useEffect(() => {
    clearTimeout(debounce.current)
    debounce.current = setTimeout(() => {
      setPage(1)
      load()
    }, 300)
    return () => clearTimeout(debounce.current)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [search])

  const setFilter = (key, value) => {
    setFilters((f) => ({ ...f, [key]: value }))
    setPage(1)
  }

  const create = async (payload) => {
    const created = await api.post(`/${path}`, payload)
    toast(`${label} '${created.name}' created.`)
    setModal(null)
    load()
    navigate(`/entities/${created.id}`)
  }

  const update = async (payload) => {
    const updated = await api.patch(`/${path}/${modal.record.id}`, payload)
    toast(`${label} '${updated.name}' updated.`)
    setModal(null)
    load()
  }

  const remove = async () => {
    await api.del(`/${path}/${deleting.id}`)
    toast(`${label} '${deleting.name}' deleted.`)
    setDeleting(null)
    load()
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className="text-lg font-semibold text-white">{config.title}</h2>
          <p className="max-w-3xl text-sm text-slate-400">{config.description}</p>
        </div>
        {canWrite && (
          <button type="button" className="btn-primary" onClick={() => setModal({ mode: 'create' })}>
            <Plus className="h-4 w-4" /> Add {label === 'Person' ? 'profile' : label.toLowerCase()}
          </button>
        )}
      </div>

      <Card padded={false}>
        <div className="flex flex-wrap items-end gap-3 border-b border-charcoal-600/60 p-3">
          <div className="min-w-[200px] flex-1">
            <label className="label">Search</label>
            <input className="input" placeholder="Name, alias, id, description…" value={search} onChange={(e) => setSearch(e.target.value)} />
          </div>
          {config.filters.map((filter) => (
            <div key={filter.key} className="w-40">
              <label className="label">{filter.label}</label>
              {filter.type === 'select' ? (
                <select className="input" value={filters[filter.key] || ''} onChange={(e) => setFilter(filter.key, e.target.value)}>
                  <option value="">All</option>
                  {filter.options.map((option) => (
                    <option key={option} value={option}>{filter.key === 'category' ? option : titleCase(option)}</option>
                  ))}
                </select>
              ) : (
                <input className="input" type={filter.type} placeholder={filter.placeholder} value={filters[filter.key] || ''} onChange={(e) => setFilter(filter.key, e.target.value)} />
              )}
            </div>
          ))}
          <div className="w-40">
            <label className="label">Sort by</label>
            <select className="input" value={sort} onChange={(e) => setSort(e.target.value)}>
              <option value="name">Name</option>
              <option value="degree">Most connected</option>
              <option value="recent">Recently added</option>
            </select>
          </div>
        </div>
        {error ? (
          <p className="p-6 text-sm text-red-300">{error}</p>
        ) : (
          <DataTable
            columns={[
              ...config.columns,
              ...(canWrite
                ? [{
                    key: 'actions',
                    header: '',
                    className: 'text-right',
                    render: (row) => (
                      <div className="flex justify-end gap-1" onClick={(e) => e.stopPropagation()}>
                        <button type="button" className="btn-ghost h-8 w-8 p-0" title="Edit" onClick={() => setModal({ mode: 'edit', record: row })}><Pencil className="h-4 w-4" /></button>
                        <button type="button" className="btn-ghost h-8 w-8 p-0 text-red-300" title="Delete" onClick={() => setDeleting(row)}><Trash2 className="h-4 w-4" /></button>
                      </div>
                    ),
                  }]
                : []),
            ]}
            rows={items}
            loading={loading}
            onRowClick={(row) => navigate(`/entities/${row.id}`)}
            page={page}
            pageSize={pageSize}
            total={total}
            onPageChange={setPage}
            emptyTitle={search || Object.values(filters).some(Boolean) ? 'No records match these filters.' : `No ${label.toLowerCase()} records yet.`}
          />
        )}
      </Card>

      <Modal
        open={Boolean(modal)}
        onClose={() => setModal(null)}
        title={modal?.mode === 'edit' ? `Edit ${label.toLowerCase()}` : `Add ${label === 'Person' ? 'criminal profile' : label.toLowerCase()}`}
        subtitle={modal?.record ? `${modal.record.id} · changes are written to the graph and audited` : 'Ids are generated automatically when left empty.'}
        wide
      >
        {modal && (
          <EntityForm
            label={label}
            initial={modal.mode === 'edit' ? modal.record : null}
            onSubmit={modal.mode === 'edit' ? update : create}
            onCancel={() => setModal(null)}
          />
        )}
      </Modal>

      <Modal
        open={Boolean(deleting)}
        onClose={() => setDeleting(null)}
        title="Delete record"
        footer={(
          <>
            <button type="button" className="btn-secondary" onClick={() => setDeleting(null)}>Cancel</button>
            <button type="button" className="btn-danger" onClick={remove}>Delete</button>
          </>
        )}
      >
        <p className="text-sm text-slate-200">
          Delete <strong className="text-white">{deleting?.name}</strong> ({deleting?.id})? All of its relationships are removed as well. This cannot be undone.
        </p>
      </Modal>
    </div>
  )
}
