import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Link, useNavigate, useParams } from 'react-router-dom'
import {
  ArrowRight, Download, FileText, GitFork, Pencil, Plus, Share2, Trash2, TriangleAlert,
} from 'lucide-react'
import { api } from '../lib/api.js'
import { ENTITY_META, REL_SHORT, downloadBlob, formatDate, formatDateTime, safeFilename, titleCase } from '../lib/format.js'
import { useAuth } from '../context/AuthContext.jsx'
import { useToast } from '../components/ui/Toast.jsx'
import { Badge, Card, Disclaimer, EmptyState, EntityChip, ErrorState, Modal, PropertyTable, Spinner, Tabs } from '../components/ui/Primitives.jsx'
import EntityForm, { FORM_SCHEMAS } from '../components/forms/EntityForm.jsx'
import RelationshipForm from '../components/forms/RelationshipForm.jsx'
import EntityPicker from '../components/forms/EntityPicker.jsx'
import GraphCanvas, { LAYOUT_LABELS } from '../components/graph/GraphCanvas.jsx'

const TITLES = {
  Person: 'Criminal Profile', Organization: 'Organization', Incident: 'Incident record',
  Location: 'Location', Vehicle: 'Vehicle', PhoneNumber: 'Phone number', Evidence: 'Evidence item',
}
const AVATAR = { Person: 'PR', Organization: 'OR', Incident: 'IN', Location: 'LO', Vehicle: 'VE', PhoneNumber: 'PH', Evidence: 'EV' }

const SKIP_PROPS = ['id', 'fictional', 'data_source', 'created_by', 'created_at', 'updated_at']

function Stat({ label, value, hint }) {
  return (
    <div className="rounded-lg bg-charcoal-800/70 p-3">
      <p className="stat-label">{label}</p>
      <p className="mt-1 text-xl font-semibold tabular-nums text-white">{value}</p>
      {hint && <p className="mt-0.5 text-[11px] text-slate-500">{hint}</p>}
    </div>
  )
}

export default function EntityDetail() {
  const { id } = useParams()
  const navigate = useNavigate()
  const toast = useToast()
  const { canWrite } = useAuth()
  const [entity, setEntity] = useState(null)
  const [relationships, setRelationships] = useState([])
  const [metrics, setMetrics] = useState(null)
  const [strength, setStrength] = useState(null)
  const [graph, setGraph] = useState(null)
  const [tab, setTab] = useState('overview')
  const [error, setError] = useState('')
  const [modal, setModal] = useState(null)
  const [deletingRel, setDeletingRel] = useState(null)
  const [pathTarget, setPathTarget] = useState(null)
  const [path, setPath] = useState(null)
  const [highlight, setHighlight] = useState(null)
  const [depth, setDepth] = useState(2)
  const [layout, setLayout] = useState('cose')
  const [busy, setBusy] = useState(false)
  const canvasRef = useRef(null)

  const loadGraph = useCallback((centerId, d) => api.get('/graph', { center: centerId, depth: d }).then(setGraph).catch(() => {}), [])

  const load = useCallback(() => {
    setError('')
    // Resolve the record type from the id, then load it from its own endpoint.
    api.get('/search', { q: id, limit: 50 })
      .then((data) => {
        const hit = data.items.find((item) => item.id === id)
        if (!hit) throw Object.assign(new Error(`Record '${id}' was not found or is restricted.`), { status: 404 })
        return api.get(`/${FORM_SCHEMAS[hit.label].path}/${id}`)
      })
      .then((data) => {
        setEntity(data)
        setTab('overview')
        setDepth(2)
        loadGraph(id, 2)
        return Promise.all([
          api.get(`/graph/relationships/${id}`),
          api.get(`/analytics/node/${id}`),
          api.get(`/analytics/strength/${id}`),
        ])
      })
      .then(([rels, node, str]) => {
        setRelationships(rels)
        setMetrics(node)
        setStrength(str)
      })
      .catch((err) => setError(err.message))
  }, [id, loadGraph])
  useEffect(() => {
    load()
    setPath(null)
    setPathTarget(null)
    setHighlight(null)
  }, [load])

  const grouped = useMemo(() => {
    const map = {}
    relationships.forEach((rel) => {
      map[rel.type] = map[rel.type] || []
      map[rel.type].push(rel)
    })
    return Object.entries(map).sort((a, b) => b[1].length - a[1].length)
  }, [relationships])

  const refreshRelationships = () => {
    api.get(`/graph/relationships/${id}`).then(setRelationships)
    api.get(`/analytics/strength/${id}`).then(setStrength)
    loadGraph(id, depth)
    api.get(`/${FORM_SCHEMAS[entity.label].path}/${id}`).then(setEntity)
  }

  const createRelationship = async (payload) => {
    await api.post('/graph/relationships', payload)
    toast('Relationship created.')
    setModal(null)
    refreshRelationships()
  }

  const deleteRelationship = async () => {
    const rel = deletingRel
    const params = { source: rel.source, type: rel.type, target: rel.target }
    if (rel.rel_id) params.rel_id = rel.rel_id
    await api.del('/graph/relationships', params)
    toast('Relationship removed.')
    setDeletingRel(null)
    refreshRelationships()
  }

  const update = async (payload) => {
    const updated = await api.patch(`/${FORM_SCHEMAS[entity.label].path}/${id}`, payload)
    setEntity(updated)
    setModal(null)
    toast('Record updated.')
  }

  const remove = async () => {
    await api.del(`/${FORM_SCHEMAS[entity.label].path}/${id}`)
    toast('Record deleted.')
    navigate(-1)
  }

  const exportPdf = async () => {
    setBusy(true)
    try {
      const blob = await api.download('/reports/pdf', { entity_id: id, include_graph: true, path_to: pathTarget?.id || undefined })
      downloadBlob(blob, `${safeFilename(entity.name)}_report.pdf`)
      toast('PDF report exported.')
    } catch (err) {
      toast(err.message, 'error')
    } finally {
      setBusy(false)
    }
  }

  const findPath = async () => {
    if (!pathTarget) return
    const result = await api.get('/graph/shortest-path', { from: id, to: pathTarget.id })
    setPath(result)
    if (result.found) {
      // make sure every node of the path is on the canvas, then highlight it
      const present = new Set(graph?.nodes.map((n) => n.id))
      const missing = result.nodes.filter((n) => !present.has(n.id))
      if (missing.length) loadGraph(id, Math.max(depth, 2))
      const edgeIds = new Set()
      result.edges.forEach((edge) => edgeIds.add(`${edge.source}|${edge.type}|${edge.target}`))
      setHighlight({ nodeIds: result.nodes.map((n) => n.id), edgeIds: [...edgeIds].map((e) => `${e}|0`) })
      setTab('network')
    } else {
      setHighlight(null)
    }
  }

  if (error) return <ErrorState message={error} onRetry={load} />
  if (!entity) return <Spinner label="Loading record…" />
  const props = entity.properties
  const color = ENTITY_META[entity.label]?.color

  return (
    <div className="space-y-4">
      {/* header */}
      <div className="card p-5">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="flex items-start gap-4">
            <div className="mt-1 flex h-12 w-12 shrink-0 items-center justify-center rounded-xl text-xs font-bold text-white" style={{ background: color }}>
              {AVATAR[entity.label] || entity.label.slice(0, 2).toUpperCase()}
            </div>
            <div>
              <p className="text-xs font-medium uppercase tracking-wider text-slate-500">{TITLES[entity.label]} · {entity.id}</p>
              <h2 className="text-2xl font-semibold text-white">{entity.name}</h2>
              <div className="mt-2 flex flex-wrap items-center gap-2">
                {props.aliases?.length > 0 && <span className="text-sm text-slate-300">aka {props.aliases.join(', ')}</span>}
                {props.status && <Badge>{props.status}</Badge>}
                {props.sensitivity && <Badge>{props.sensitivity}</Badge>}
                {props.category && <Badge color="bg-red-500/15 text-red-300 border-red-500/30">{props.category}</Badge>}
                {props.date && <span className="text-sm text-slate-300">{formatDate(props.date)}</span>}
                {props.org_type && <Badge color="bg-purple-500/15 text-purple-300 border-purple-500/30">{titleCase(props.org_type)}</Badge>}
                {props.district && <Badge color="bg-green-500/15 text-green-300 border-green-500/30">{props.district}</Badge>}
              </div>
            </div>
          </div>
          <div className="flex flex-wrap gap-2">
            {canWrite && (
              <>
                <button type="button" className="btn-secondary" onClick={() => setModal('edit')}><Pencil className="h-4 w-4" /> Edit</button>
                <button type="button" className="btn-secondary" onClick={() => setModal('relationship')}><Plus className="h-4 w-4" /> Add relationship</button>
                <button type="button" className="btn-secondary" onClick={() => setModal('delete')}><Trash2 className="h-4 w-4" /> Delete</button>
              </>
            )}
            <Link to={`/reports?entity=${entity.id}`} className="btn-secondary"><FileText className="h-4 w-4" /> Report</Link>
            <button type="button" className="btn-primary" onClick={exportPdf} disabled={busy}><Download className="h-4 w-4" /> {busy ? 'Exporting…' : 'Export PDF'}</button>
          </div>
        </div>
        {props.notes && <p className="mt-4 max-w-4xl text-sm leading-relaxed text-slate-300">{props.notes}</p>}
        <p className="mt-2 text-[11px] text-slate-500">
          Added {formatDateTime(props.created_at)}{props.created_by ? ` by ${props.created_by}` : ''} · synthetic record · degree {entity.degree}
        </p>
      </div>

      <Tabs
        value={tab}
        onChange={setTab}
        tabs={[
          { id: 'overview', label: 'Overview' },
          { id: 'connections', label: 'Connections', count: relationships.length },
          { id: 'network', label: 'Network' },
          { id: 'strength', label: 'Strength & paths' },
        ]}
      />

      {tab === 'overview' && (
        <div className="grid grid-cols-1 items-start gap-4 xl:grid-cols-3">
          <Card title="Record details" className="xl:col-span-2">
            <PropertyTable properties={props} skip={[...SKIP_PROPS, 'notes']} />
          </Card>
          <div className="space-y-4">
            <Card title="Network position">
              <div className="grid grid-cols-2 gap-2">
                <Stat label="Degree" value={metrics?.degree ?? '—'} hint="documented links" />
                <Stat label="Degree rank" value={metrics?.degree_rank ?? '—'} hint="most connected first" />
                <Stat label="Betweenness" value={metrics?.betweenness ?? '—'} hint="bridge score 0–1" />
                <Stat label="Community" value={metrics?.community ? `#${metrics.community.id}` : '—'} hint={`${metrics?.community?.size ?? 0} members`} />
              </div>
              <p className="mt-3 text-[11px] leading-relaxed text-slate-500">{metrics?.disclaimer}</p>
            </Card>
            <Card title="Connections by type">
              {grouped.length === 0 ? <p className="text-sm text-slate-500">No documented relationships.</p> : (
                <ul className="space-y-2">
                  {grouped.map(([type, rels]) => (
                    <li key={type} className="flex items-center justify-between text-sm">
                      <span className="capitalize text-slate-200">{REL_SHORT[type] || type}</span>
                      <span className="rounded-full bg-charcoal-700 px-2 py-0.5 text-xs tabular-nums text-slate-300">{rels.length}</span>
                    </li>
                  ))}
                </ul>
              )}
              {canWrite && <button type="button" className="btn-secondary mt-3 w-full" onClick={() => setModal('relationship')}><Plus className="h-4 w-4" /> Add relationship</button>}
            </Card>
          </div>
        </div>
      )}

      {tab === 'connections' && (
        <Card padded={false} title="Documented relationships" subtitle="Direction shows which record the relationship starts from.">
          {grouped.length === 0 && <EmptyState title="No relationships yet" description={canWrite ? 'Add one to connect this record to the network.' : undefined} action={canWrite && <button type="button" className="btn-primary" onClick={() => setModal('relationship')}><Plus className="h-4 w-4" /> Add relationship</button>} />}
          <div className="divide-y divide-charcoal-600/60">
            {grouped.map(([type, rels]) => (
              <div key={type} className="px-4 py-3">
                <p className="mb-2 text-xs font-semibold uppercase tracking-wider text-accent-soft">{type.replace(/_/g, ' ').toLowerCase()} <span className="text-slate-500">· {rels.length}</span></p>
                <ul className="space-y-2">
                  {rels.map((rel, index) => (
                    <li key={`${rel.type}-${rel.other.id}-${index}`} className="flex flex-wrap items-center gap-2 text-sm">
                      <span className="flex items-center gap-1 text-slate-400">
                        {rel.direction === 'outgoing' ? <><span className="text-slate-300">this</span><ArrowRight className="h-3.5 w-3.5" /></> : <><ArrowRight className="h-3.5 w-3.5 rotate-180" /><span className="text-slate-300">this</span></>}
                      </span>
                      <EntityChip entity={rel.other} onClick={() => navigate(`/entities/${rel.other.id}`)} />
                      <span className="text-xs text-slate-500">
                        {Object.entries(rel.properties || {})
                          .filter(([key]) => !['created_by', 'created_at', 'rel_id'].includes(key))
                          .map(([key, value]) => `${titleCase(key)}: ${value}`)
                          .join(' · ') || 'no properties'}
                      </span>
                      {canWrite && (
                        <button type="button" className="btn-ghost ml-auto h-7 w-7 p-0 text-red-300" title="Remove relationship" onClick={() => setDeletingRel(rel)}>
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      )}
                    </li>
                  ))}
                </ul>
              </div>
            ))}
          </div>
        </Card>
      )}

      {tab === 'network' && (
        <div className="grid grid-cols-1 gap-4 xl:grid-cols-4">
          <Card padded={false} className="xl:col-span-3">
            <div className="flex flex-wrap items-center gap-2 border-b border-charcoal-600/60 px-4 py-2">
              <span className="text-sm font-medium text-white">Network within {depth} hop{depth > 1 ? 's' : ''}</span>
              <div className="ml-auto flex flex-wrap items-center gap-1">
                <button type="button" className={`btn-ghost ${depth === 1 ? 'bg-charcoal-700 text-white' : ''}`} onClick={() => { setDepth(1); loadGraph(id, 1) }}>1 hop</button>
                <button type="button" className={`btn-ghost ${depth === 2 ? 'bg-charcoal-700 text-white' : ''}`} onClick={() => { setDepth(2); loadGraph(id, 2) }}>2 hops</button>
                <button type="button" className={`btn-ghost ${depth === 3 ? 'bg-charcoal-700 text-white' : ''}`} onClick={() => { setDepth(3); loadGraph(id, 3) }}>3 hops</button>
                <select className="input ml-2 w-36" value={layout} onChange={(e) => setLayout(e.target.value)}>
                  {Object.entries(LAYOUT_LABELS).map(([name, label]) => <option key={name} value={name}>{label}</option>)}
                </select>
                <button type="button" className="btn-secondary" onClick={() => canvasRef.current?.fit()}>Fit</button>
                <button type="button" className="btn-secondary" onClick={async () => { const png = canvasRef.current?.png(); if (!png) return; const blob = await (await fetch(png)).blob(); downloadBlob(blob, `${safeFilename(entity.name)}_network.png`) }}>PNG</button>
              </div>
            </div>
            <div className="h-[540px]">
              {graph ? <GraphCanvas ref={canvasRef} data={graph} selectedId={id} layout={layout} highlight={highlight} showEdgeLabels onSelect={(nodeId) => nodeId && navigate(`/entities/${nodeId}`)} /> : <Spinner />}
            </div>
            <div className="flex flex-wrap gap-3 border-t border-charcoal-600/60 px-4 py-2 text-[11px] text-slate-400">
              {Object.entries(ENTITY_META).map(([label, meta]) => <span key={label} className="flex items-center gap-1"><span className="h-2.5 w-2.5 rounded-full" style={{ background: meta.color }} />{meta.title}</span>)}
              <span className="ml-auto">Click a node to open its record. Drag to arrange, scroll to zoom.</span>
            </div>
          </Card>
          <Card title="Shortest path">
            <EntityPicker value={pathTarget} onChange={setPathTarget} exclude={id} placeholder="Search a target entity…" />
            <button type="button" className="btn-primary mt-3 w-full" onClick={findPath} disabled={!pathTarget}>Find shortest path</button>
            {path && (
              <div className="mt-4 space-y-2 text-sm">
                {path.found ? (
                  <>
                    <p className="text-slate-200">{path.hops} hop{path.hops === 1 ? '' : 's'}:</p>
                    <ol className="space-y-1">
                      {path.nodes.map((node, index) => (
                        <li key={node.id} className="flex items-center gap-2">
                          <span className="w-4 text-xs text-slate-500">{index + 1}</span>
                          <EntityChip entity={node} onClick={() => navigate(`/entities/${node.id}`)} />
                          {path.edges[index] && <span className="text-[11px] text-slate-500">{REL_SHORT[path.edges[index].type]}</span>}
                        </li>
                      ))}
                    </ol>
                    <button type="button" className="btn-ghost text-xs" onClick={() => { setHighlight(null); setPath(null) }}>Clear highlight</button>
                  </>
                ) : <p className="text-slate-400">{path.message}</p>}
              </div>
            )}
            <div className="mt-4 flex items-start gap-2 text-[11px] text-slate-500">
              <TriangleAlert className="mt-0.5 h-3.5 w-3.5 shrink-0 text-amber-400" />
              A path shows how records are linked; it is a lead for further investigation, not evidence of coordination.
            </div>
          </Card>
        </div>
      )}

      {tab === 'strength' && (
        <div className="grid grid-cols-1 gap-4 xl:grid-cols-3">
          <Card padded={false} title="Strongest documented connections" subtitle="Ranked by the transparent strength formula" className="xl:col-span-2">
            <table className="w-full">
              <thead>
                <tr className="bg-charcoal-800/80">
                  <th className="table-th">Entity</th><th className="table-th">Link types</th><th className="table-th">Strength</th><th className="table-th">Level</th>
                </tr>
              </thead>
              <tbody>
                {strength?.neighbours.map((neighbour) => (
                  <tr key={neighbour.id} className="table-row cursor-pointer" onClick={() => navigate(`/entities/${neighbour.id}`)}>
                    <td className="table-td"><EntityChip entity={neighbour} onClick={() => navigate(`/entities/${neighbour.id}`)} /></td>
                    <td className="table-td text-xs text-slate-400">{neighbour.types.map((t) => REL_SHORT[t] || t).join(', ')}</td>
                    <td className="table-td">
                      <div className="flex items-center gap-2">
                        <div className="h-1.5 w-24 overflow-hidden rounded-full bg-charcoal-600"><div className="h-full rounded-full bg-accent" style={{ width: `${Math.round(neighbour.score * 100)}%` }} /></div>
                        <span className="tabular-nums text-slate-300">{neighbour.score.toFixed(2)}</span>
                      </div>
                    </td>
                    <td className="table-td"><Badge>{neighbour.level}</Badge></td>
                  </tr>
                ))}
              </tbody>
            </table>
            {strength && strength.neighbours.length === 0 && <EmptyState title="No documented connections" />}
            <p className="border-t border-charcoal-600/60 px-4 py-2 text-[11px] text-slate-500">{strength?.formula}</p>
          </Card>
          <div className="space-y-4">
            <Card title="Connection levels">
              <div className="grid grid-cols-3 gap-2 text-center">
                {['strong', 'moderate', 'weak'].map((level) => (
                  <div key={level} className="rounded-lg bg-charcoal-800/70 p-3">
                    <p className="text-xl font-semibold text-white">{strength?.levels?.[level] ?? 0}</p>
                    <p className="text-[11px] capitalize text-slate-400">{level}</p>
                  </div>
                ))}
              </div>
            </Card>
            <Disclaimer text={strength?.disclaimer} />
            <Card title="Open in">
              <div className="flex flex-wrap gap-2">
                <Link to={`/explorer?center=${entity.id}`} className="btn-secondary"><Share2 className="h-4 w-4" /> Relationship explorer</Link>
                <Link to={`/network?entity=${entity.id}`} className="btn-secondary"><GitFork className="h-4 w-4" /> Network analysis</Link>
              </div>
            </Card>
          </div>
        </div>
      )}

      <Modal open={modal === 'edit'} onClose={() => setModal(null)} title={`Edit ${entity.label.toLowerCase()}`} wide>
        {modal === 'edit' && <EntityForm label={entity.label} initial={entity} onSubmit={update} onCancel={() => setModal(null)} />}
      </Modal>
      <Modal open={modal === 'relationship'} onClose={() => setModal(null)} title="Add relationship" subtitle={`Start from ${entity.name} or pick two other entities`} wide>
        {modal === 'relationship' && (
          <RelationshipForm
            initialSource={entity}
            onSubmit={createRelationship}
            onCancel={() => setModal(null)}
          />
        )}
      </Modal>
      <Modal
        open={modal === 'delete'}
        onClose={() => setModal(null)}
        title="Delete record"
        footer={<><button type="button" className="btn-secondary" onClick={() => setModal(null)}>Cancel</button><button type="button" className="btn-danger" onClick={remove}>Delete</button></>}
      >
        <p className="text-sm text-slate-200">Delete <strong className="text-white">{entity.name}</strong> and all {entity.degree} of its relationships? This cannot be undone.</p>
      </Modal>
      <Modal
        open={Boolean(deletingRel)}
        onClose={() => setDeletingRel(null)}
        title="Remove relationship"
        footer={<><button type="button" className="btn-secondary" onClick={() => setDeletingRel(null)}>Cancel</button><button type="button" className="btn-danger" onClick={deleteRelationship}>Remove</button></>}
      >
        {deletingRel && <p className="text-sm text-slate-200">Remove the {REL_SHORT[deletingRel.type]} link between <strong className="text-white">{entity.name}</strong> and <strong className="text-white">{deletingRel.other.name}</strong>?</p>}
      </Modal>
    </div>
  )
}
