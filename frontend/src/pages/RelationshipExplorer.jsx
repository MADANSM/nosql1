import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Link, useNavigate, useSearchParams } from 'react-router-dom'
import { ArrowRightFromLine, ChevronDown, ChevronUp, Expand, Focus, Image as ImageIcon, Maximize2, RefreshCw, Route, Search, Share2, X } from 'lucide-react'
import { api } from '../lib/api.js'
import { ENTITY_META, REL_TYPES, REL_SHORT, downloadBlob, safeFilename } from '../lib/format.js'
import GraphCanvas, { LAYOUT_LABELS, LAYOUTS } from '../components/graph/GraphCanvas.jsx'
import { loadPrefs } from '../lib/prefs.js'
import { Badge, Card, Disclaimer, EmptyState, EntityChip, ErrorState, Spinner } from '../components/ui/Primitives.jsx'
import EntityPicker from '../components/forms/EntityPicker.jsx'

const edgeKey = (edge) => `${edge.source}|${edge.type}|${edge.target}`
const DISCLAIMER = 'This graph shows documented relationships between fictional records. A link between two records is a lead for an investigator to verify — it is not evidence that a person committed a crime.'

/** Build the list of nodes reachable through `id` through the expansion tree. */
function descendantsOf(addedBy, id) {
  const found = new Set()
  const walk = (parent) => {
    addedBy.forEach((nodeParent, nodeId) => {
      if (nodeParent === parent && !found.has(nodeId)) {
        found.add(nodeId)
        walk(nodeId)
      }
    })
  }
  walk(id)
  return found
}

export default function RelationshipExplorer() {
  const navigate = useNavigate()
  const [params] = useSearchParams()
  const prefs = useMemo(loadPrefs, [])
  const canvasRef = useRef(null)
  const addedBy = useRef(new Map())
  const [expandedIds, setExpandedIds] = useState(() => new Set())
  const graphRef = useRef({ nodes: [], edges: [] })

  const [graph, setGraph] = useState({ nodes: [], edges: [] })
  const [loading, setLoading] = useState(true)
  const [busyId, setBusyId] = useState(null)
  const [error, setError] = useState('')
  const [selectedId, setSelectedId] = useState(null)
  const [panel, setPanel] = useState(null)
  const [panelLoading, setPanelLoading] = useState(false)
  const [panelError, setPanelError] = useState('')
  const [hiddenLabels, setHiddenLabels] = useState([])
  const [hiddenRelTypes, setHiddenRelTypes] = useState([])
  const [layout, setLayout] = useState(prefs.layout)
  const [showEdgeLabels, setShowEdgeLabels] = useState(prefs.edgeLabels)
  const [physics, setPhysics] = useState(prefs.autoLayout)
  const [dimUnrelated, setDimUnrelated] = useState(prefs.dimUnrelated)
  const [pairHighlight, setPairHighlight] = useState(null)
  const [pair, setPair] = useState({ a: null, b: null })
  const [pairResult, setPairResult] = useState(null)
  const [pairLoading, setPairLoading] = useState(false)
  const [activePath, setActivePath] = useState(0)
  const [filtersOpen, setFiltersOpen] = useState(true)

  graphRef.current = graph

  const commit = (next) => {
    graphRef.current = next
    setGraph(next)
  }

  /** Merge a /graph or path payload into the canvas; new nodes remember who pulled them in. */
  const mergeGraph = useCallback((data, parentId = null) => {
    const prev = graphRef.current
    const nodes = new Map(prev.nodes.map((n) => [n.id, n]))
    const edges = new Map(prev.edges.map((e) => [e.id, e]))
    ;(data.nodes || []).forEach((node) => {
      if (!nodes.has(node.id) && parentId) addedBy.current.set(node.id, parentId)
      const existing = nodes.get(node.id)
      nodes.set(node.id, existing ? { ...existing, ...node, degree: node.degree ?? existing.degree } : { ...node })
    })
    ;(data.edges || []).forEach((edge) => {
      const id = edgeKey(edge)
      edges.set(id, { ...edge, id })
    })
    commit({ nodes: [...nodes.values()], edges: [...edges.values()] })
  }, [])

  const loadInitial = useCallback(async () => {
    setLoading(true)
    setError('')
    try {
      const center = params.get('center')
      const data = await api.get('/graph', center ? { center, depth: 2, limit: 80 } : { limit: 40 })
      addedBy.current = new Map()
      setExpandedIds(new Set(center ? [center] : []))
      setPairHighlight(null)
      setPairResult(null)
      commit({ nodes: data.nodes, edges: data.edges.map((e) => ({ ...e, id: edgeKey(e) })) })
      if (center) selectNode(center)
    } catch (err) {
      setError(err.message)
    } finally {
      setLoading(false)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [params])

  useEffect(() => {
    loadInitial()
  }, [loadInitial])

  /** Show the direct connections of a node in the side panel (does not draw them). */
  const selectNode = useCallback(async (id) => {
    setSelectedId(id)
    setPanel(null)
    setPanelError('')
    if (!id) return
    setPanelLoading(true)
    try {
      setPanel(await api.get(`/graph/neighbors/${id}`))
    } catch (err) {
      setPanelError(err.message)
    } finally {
      setPanelLoading(false)
    }
  }, [])

  const expand = async (id) => {
    setBusyId(id)
    try {
      const data = await api.get('/graph', { center: id, depth: 1, limit: 40 })
      mergeGraph(data, id)
      setExpandedIds((prev) => new Set(prev).add(id))
      setPanel(await api.get(`/graph/neighbors/${id}`))
    } catch (err) {
      setPanelError(err.message)
    } finally {
      setBusyId(null)
    }
  }

  const collapse = (id) => {
    const candidates = descendantsOf(addedBy.current, id)
    const keep = new Set()
    graphRef.current.edges.forEach((edge) => {
      if (candidates.has(edge.source) && !candidates.has(edge.target) && edge.target !== id) keep.add(edge.source)
      if (candidates.has(edge.target) && !candidates.has(edge.source) && edge.source !== id) keep.add(edge.target)
    })
    const removing = [...candidates].filter((nodeId) => !keep.has(nodeId))
    removing.forEach((nodeId) => addedBy.current.delete(nodeId))
    setExpandedIds((prev) => {
      const next = new Set(prev)
      removing.forEach((nodeId) => next.delete(nodeId))
      next.delete(id)
      return next
    })
    const removed = new Set(removing)
    commit({
      nodes: graphRef.current.nodes.filter((n) => !removed.has(n.id)),
      edges: graphRef.current.edges.filter((e) => !removed.has(e.source) && !removed.has(e.target)),
    })
    if (removed.has(selectedId)) selectNode(null)
  }

  const focusOn = async (id) => {
    setBusyId(id)
    try {
      const data = await api.get('/graph', { center: id, depth: 2, limit: 80 })
      addedBy.current = new Map()
      setExpandedIds(new Set([id]))
      setPairHighlight(null)
      commit({ nodes: data.nodes, edges: data.edges.map((e) => ({ ...e, id: edgeKey(e) })) })
      canvasRef.current?.runLayout(layout)
      selectNode(id)
    } catch (err) {
      setError(err.message)
    } finally {
      setBusyId(null)
    }
  }

  const addEntity = async (entity) => {
    if (!entity) return
    setBusyId('add')
    try {
      const data = await api.get('/graph', { center: entity.id, depth: 1, limit: 40 })
      mergeGraph(data, null)
      selectNode(entity.id)
    } catch (err) {
      setError(err.message)
    } finally {
      setBusyId(null)
    }
  }

  const analyzePair = async () => {
    if (!pair.a || !pair.b) return
    if (pair.a.id === pair.b.id) {
      setPairResult({ error: 'Choose two different entities.' })
      return
    }
    setPairLoading(true)
    setPairResult(null)
    setError('')
    try {
      const query = { from: pair.a.id, to: pair.b.id }
      const [shortest, alternatives, shared, routes] = await Promise.all([
        api.get('/graph/shortest-path', query),
        api.get('/graph/shortest-paths', { ...query, limit: 5 }),
        api.get('/graph/shared-neighbors', { a: pair.a.id, b: pair.b.id }),
        api.get('/analytics/paths', { ...query, max_hops: 4, limit: 6 }),
      ])
      mergeGraph({ nodes: [shortest.found ? shortest.nodes : [pair.a, pair.b]].flat(), edges: shortest.found ? shortest.edges : [] })
      setActivePath(0)
      setPairResult({ shortest, alternatives, shared, routes })
      if (shortest.found) {
        setPairHighlight({ nodeIds: shortest.nodes.map((n) => n.id), edgeIds: shortest.edges.map(edgeKey) })
      } else {
        setPairHighlight(null)
      }
    } catch (err) {
      console.error(err)
      setPairResult({ error: err.message })
    } finally {
      setPairLoading(false)
    }
  }

  const showPath = (path, index) => {
    setActivePath(index)
    setPairHighlight({ nodeIds: path.nodes.map((n) => n.id), edgeIds: path.edges.map(edgeKey) })
  }

  const exportPng = async () => {
    const png = canvasRef.current?.png()
    if (!png) return
    const blob = await (await fetch(png)).blob()
    downloadBlob(blob, `relationship_explorer_${safeFilename(selectedId || 'graph')}.png`)
  }

  const toggle = (list, setList, value) => setList(list.includes(value) ? list.filter((v) => v !== value) : [...list, value])

  // Highlight: a selected pair path wins, otherwise the direct links of the selected node
  const neighbourHighlight = useMemo(() => {
    if (!panel || !selectedId || !dimUnrelated) return null
    const nodeIds = new Set([selectedId])
    const edgeIds = []
    panel.outgoing.forEach((entry) => { nodeIds.add(entry.entity.id); edgeIds.push(`${selectedId}|${entry.type}|${entry.entity.id}`) })
    panel.incoming.forEach((entry) => { nodeIds.add(entry.entity.id); edgeIds.push(`${entry.entity.id}|${entry.type}|${selectedId}`) })
    return { nodeIds: [...nodeIds], edgeIds }
  }, [panel, selectedId, dimUnrelated])
  const highlight = pairHighlight || neighbourHighlight
  // Names for every node the page has seen (canvas + path/shared-connection results)
  const nameOf = useMemo(() => {
    const names = new Map(graph.nodes.map((n) => [n.id, n.name]))
    const result = pairResult && !pairResult.error ? pairResult : null
    if (result) {
      const collect = (node) => { if (node?.id && node.name) names.set(node.id, node.name) }
      result.shortest?.nodes?.forEach(collect)
      result.alternatives?.paths?.forEach((path) => path.nodes.forEach(collect))
      result.shared?.shared?.forEach(collect)
    }
    return (id) => names.get(id) || id
  }, [graph, pairResult])
  const selectedEntity = panel?.entity

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className="text-lg font-semibold text-white">Relationship Explorer</h2>
          <p className="max-w-4xl text-sm text-slate-400">
            Click a node to see its direct connections, expand it one hop at a time, or pick two entities to trace every route between them.
          </p>
        </div>
        <Disclaimer className="max-w-xl flex-1" text={DISCLAIMER} />
      </div>

      {error && <ErrorState message={error} onRetry={loadInitial} />}

      <div className="grid grid-cols-1 gap-4 xl:grid-cols-[minmax(0,1fr)_360px]">
        <Card padded={false} className="min-w-0">
          <header className="flex flex-wrap items-center gap-2 border-b border-charcoal-600/60 px-4 py-3">
            <div className="flex items-center gap-2 text-xs text-slate-400">
              <span className="badge bg-charcoal-700 border-charcoal-500/60 text-slate-200">{graph.nodes.length} nodes</span>
              <span className="badge bg-charcoal-700 border-charcoal-500/60 text-slate-200">{graph.edges.length} links</span>
            </div>
            <div className="ml-auto flex flex-wrap items-center gap-2">
              <div className="w-56">
                <EntityPicker onChange={addEntity} placeholder="Add an entity to the canvas…" />
              </div>
              <select className="input w-44" value={layout} onChange={(e) => { setLayout(e.target.value); canvasRef.current?.runLayout(e.target.value) }} aria-label="Layout">
                {Object.entries(LAYOUT_LABELS).map(([key, label]) => <option key={key} value={key}>{label} layout</option>)}
              </select>
              <button type="button" className="btn-secondary" onClick={() => canvasRef.current?.fit()} title="Fit graph to view"><Maximize2 className="h-4 w-4" /><span className="hidden sm:inline">Fit</span></button>
              <button type="button" className="btn-secondary" onClick={exportPng} title="Export PNG"><ImageIcon className="h-4 w-4" /><span className="hidden sm:inline">PNG</span></button>
              <button type="button" className="btn-secondary" onClick={loadInitial} title="Reload the initial graph"><RefreshCw className="h-4 w-4" /><span className="hidden sm:inline">Reset</span></button>
              <button type="button" className="btn-ghost lg:hidden" onClick={() => setFiltersOpen(!filtersOpen)} aria-label="Toggle filters">
                {filtersOpen ? <ChevronUp className="h-4 w-4" /> : <ChevronDown className="h-4 w-4" />}
              </button>
            </div>
          </header>

          <div className={`${filtersOpen ? 'block' : 'hidden'} border-b border-charcoal-600/60 px-4 py-3 lg:block`}>
            <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
              <div>
                <p className="label">Entity types</p>
                <div className="flex flex-wrap gap-1.5">
                  {Object.entries(ENTITY_META).map(([label, meta]) => {
                    const hidden = hiddenLabels.includes(label)
                    return (
                      <button key={label} type="button" onClick={() => toggle(hiddenLabels, setHiddenLabels, label)}
                        className={`badge cursor-pointer transition ${hidden ? 'border-charcoal-600 bg-charcoal-800 text-slate-500 line-through' : 'border-charcoal-500 bg-charcoal-800 text-slate-200 hover:border-slate-400'}`}>
                        <span className="h-2 w-2 rounded-full" style={{ background: hidden ? '#475569' : meta.color }} />{meta.title}
                      </button>
                    )
                  })}
                </div>
              </div>
              <div>
                <p className="label">Relationship types</p>
                <div className="flex flex-wrap gap-1.5">
                  {REL_TYPES.map((type) => {
                    const hidden = hiddenRelTypes.includes(type)
                    return (
                      <button key={type} type="button" onClick={() => toggle(hiddenRelTypes, setHiddenRelTypes, type)}
                        className={`badge cursor-pointer transition ${hidden ? 'border-charcoal-600 bg-charcoal-800 text-slate-500 line-through' : 'border-charcoal-500 bg-charcoal-800 text-slate-200 hover:border-slate-400'}`}>
                        {REL_SHORT[type]}
                      </button>
                    )
                  })}
                </div>
              </div>
              <div>
                <p className="label">Display</p>
                <div className="flex flex-wrap gap-x-4 gap-y-2 text-sm text-slate-300">
                  <label className="flex items-center gap-2"><input type="checkbox" className="accent-accent" checked={showEdgeLabels} onChange={(e) => setShowEdgeLabels(e.target.checked)} />Link labels</label>
                  <label className="flex items-center gap-2"><input type="checkbox" className="accent-accent" checked={physics} onChange={(e) => setPhysics(e.target.checked)} />Auto layout</label>
                  <label className="flex items-center gap-2"><input type="checkbox" className="accent-accent" checked={dimUnrelated} onChange={(e) => setDimUnrelated(e.target.checked)} />Dim unrelated</label>
                </div>
              </div>
            </div>
          </div>

          <div className="relative h-[560px] bg-navy-950/60">
            {loading ? <div className="absolute inset-0 flex items-center justify-center"><Spinner label="Loading network…" /></div> : (
              <GraphCanvas
                ref={canvasRef}
                data={graph}
                selectedId={selectedId}
                onSelect={selectNode}
                layout={layout}
                hiddenLabels={hiddenLabels}
                hiddenRelTypes={hiddenRelTypes}
                highlight={highlight}
                showEdgeLabels={showEdgeLabels}
                physics={physics}
              />
            )}
            <div className="pointer-events-none absolute bottom-3 left-3 flex flex-wrap gap-2 rounded-lg border border-charcoal-600/60 bg-navy-900/90 px-3 py-2 text-[11px] text-slate-300">
              {Object.entries(ENTITY_META).map(([label, meta]) => (
                <span key={label} className="flex items-center gap-1"><span className="h-2.5 w-2.5 rounded-full" style={{ background: meta.color }} />{meta.title}</span>
              ))}
            </div>
            {pairHighlight && (
              <button type="button" className="btn-secondary absolute right-3 top-3" onClick={() => setPairHighlight(null)}><X className="h-3.5 w-3.5" />Clear path highlight</button>
            )}
          </div>
        </Card>

        <div className="space-y-4">
          <Card padded={false} title="Selected node" subtitle={selectedEntity ? `${selectedEntity.label} · ${selectedEntity.id}` : 'Click a node in the graph'}>
            {!selectedId && <EmptyState icon={Search} title="Nothing selected" description="Click a node to list its direct connections." />}
            {selectedId && panelLoading && <Spinner label="Loading connections…" />}
            {panelError && <ErrorState message={panelError} />}
            {panel && (
              <div>
                <div className="border-b border-charcoal-600/60 px-4 py-3">
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <p className="truncate text-base font-semibold text-white">{selectedEntity.name}</p>
                      <p className="text-xs text-slate-400">{selectedEntity.id} · {panel.total} direct links</p>
                    </div>
                    <Link to={`/entities/${selectedEntity.id}`} className="btn-secondary shrink-0 text-xs">Open record</Link>
                  </div>
                  <div className="mt-3 flex flex-wrap gap-2">
                    {expandedIds.has(selectedId)}
                      ? <button type="button" className="btn-secondary" onClick={() => collapse(selectedId)}><ChevronUp className="h-4 w-4" />Collapse</button>
                      : <button type="button" className="btn-secondary" disabled={busyId === selectedId} onClick={() => expand(selectedId)}>{busyId === selectedId ? <RefreshCw className="h-4 w-4 animate-spin" /> : <Expand className="h-4 w-4" />}Expand</button>}
                    <button type="button" className="btn-secondary" disabled={busyId === selectedId} onClick={() => focusOn(selectedId)}><Focus className="h-4 w-4" />Focus</button>
                    <button type="button" className="btn-secondary" onClick={() => setPair((p) => ({ ...p, a: panel.entity }))}><Route className="h-4 w-4" />Use as A</button>
                    <button type="button" className="btn-secondary" onClick={() => setPair((p) => ({ ...p, b: panel.entity }))}><Route className="h-4 w-4" />Use as B</button>
                  </div>
                  <p className="mt-2 text-[11px] text-slate-500">Expand adds the direct connections to the canvas; Focus redraws the canvas around this entity (2 hops); A/B feed the connection finder below.</p>
                </div>
                <div className="max-h-[420px] overflow-y-auto px-4 py-3">
                  {panel.total === 0 && <p className="py-4 text-center text-sm text-slate-500">No documented connections.</p>}
                  {panel.outgoing.length > 0 && <p className="label mt-1">Outgoing ({panel.outgoing.length})</p>}
                  {panel.outgoing.map((entry, index) => (
                    <NeighbourRow key={`o-${index}`} entry={entry} direction="out" onClick={() => navigate(`/entities/${entry.entity.id}`)} />
                  ))}
                  {panel.incoming.length > 0 && <p className="label mt-3">Incoming ({panel.incoming.length})</p>}
                  {panel.incoming.map((entry, index) => (
                    <NeighbourRow key={`i-${index}`} entry={entry} direction="in" onClick={() => navigate(`/entities/${entry.entity.id}`)} />
                  ))}
                </div>
              </div>
            )}
          </Card>

          <Card padded={false} title="Connection finder" subtitle="Shortest route, alternatives and shared connections between two entities">
            <div className="space-y-3 p-4">
              <div>
                <p className="label">Entity A</p>
                <EntityPicker value={pair.a} onChange={(a) => { setPair((p) => ({ ...p, a })); setPairResult(null) }} placeholder="Search entity A…" />
              </div>
              <div>
                <p className="label">Entity B</p>
                <EntityPicker value={pair.b} onChange={(b) => { setPair((p) => ({ ...p, b })); setPairResult(null) }} placeholder="Search entity B…" />
              </div>
              <button type="button" className="btn-primary w-full" disabled={!pair.a || !pair.b || pairLoading} onClick={analyzePair}>
                {pairLoading ? <RefreshCw className="h-4 w-4 animate-spin" /> : <Share2 className="h-4 w-4" />}
                {pairLoading ? 'Analyzing…' : 'Find connections'}
              </button>
            </div>
            {pairResult?.error && <div className="px-4 pb-4"><ErrorState message={pairResult.error} /></div>}
            {pairResult && !pairResult.error && (
              <div className="space-y-4 border-t border-charcoal-600/60 p-4">
                <div>
                  <p className="label">Shortest path</p>
                  {pairResult.shortest.found ? (
                    <ol className="flex flex-wrap items-center gap-1.5">
                      {pairResult.shortest.nodes.map((node, index) => (
                        <li key={node.id} className="flex items-center gap-1.5">
                          {index > 0 && <span className="text-[11px] text-slate-500">{REL_SHORT[pairResult.shortest.edges[index - 1]?.type] || '→'}</span>}
                          <EntityChip entity={node} onClick={() => navigate(`/entities/${node.id}`)} />
                        </li>
                      ))}
                      <li className="ml-auto text-xs text-slate-400">{pairResult.shortest.hops} hop{pairResult.shortest.hops === 1 ? '' : 's'}</li>
                    </ol>
                  ) : <p className="text-sm text-amber-200/90">{pairResult.shortest.message}</p>}
                </div>

                <div>
                  <p className="label">Alternative shortest paths ({pairResult.alternatives.count})</p>
                  {pairResult.alternatives.paths.length === 0
                    ? <p className="text-xs text-slate-500">No route found.</p>
                    : <ul className="space-y-1.5">
                      {pairResult.alternatives.paths.map((path, index) => (
                        <li key={index}>
                          <button type="button" onClick={() => showPath(path, index)}
                            className={`flex w-full flex-wrap items-center gap-1 rounded-lg border px-2 py-1.5 text-left transition ${activePath === index && pairHighlight ? 'border-accent/60 bg-accent/10' : 'border-charcoal-600/60 hover:border-slate-400'}`}>
                            <span className="text-[11px] text-slate-500">#{index + 1}</span>
                            {path.nodes.map((node, nodeIndex) => (
                              <span key={node.id} className="flex items-center gap-1 text-xs text-slate-200">
                                {nodeIndex > 0 && <ArrowRightFromLine className="h-3 w-3 text-slate-500" />}
                                {node.name}
                              </span>
                            ))}
                          </button>
                        </li>
                      ))}
                    </ul>}
                </div>

                <div>
                  <p className="label">Shared connections ({pairResult.shared.count})</p>
                  {pairResult.shared.shared.length === 0
                    ? <p className="text-xs text-slate-500">No entity is directly linked to both.</p>
                    : <div className="flex flex-wrap gap-1.5">{pairResult.shared.shared.map((node) => (
                      <EntityChip key={node.id} entity={node} onClick={() => navigate(`/entities/${node.id}`)} />
                    ))}</div>}
                </div>

                <div>
                  <p className="label">All routes up to {pairResult.routes.max_hops} hops ({pairResult.routes.count}{pairResult.routes.truncated ? ', truncated' : ''})</p>
                  {pairResult.routes.paths.length === 0
                    ? <p className="text-xs text-slate-500">No route within {pairResult.routes.max_hops} hops.</p>
                    : <ul className="space-y-1 text-xs text-slate-300">
                      {pairResult.routes.paths.map((path, index) => (
                        <li key={index} className="flex flex-wrap items-center gap-1">
                          <span className="text-slate-500">{path.length}h</span>
                          {path.nodes.map((id, nodeIndex) => (
                            <span key={`${id}-${nodeIndex}`} className="flex items-center gap-1">
                              {nodeIndex > 0 && <span className="text-slate-500">·{path.hops[nodeIndex - 1].types.map((t) => REL_SHORT[t] || t).join('/')}·</span>}
                              <button type="button" className="text-accent-soft hover:underline" onClick={() => navigate(`/entities/${id}`)}>{nameOf(id)}</button>
                            </span>
                          ))}
                        </li>
                      ))}
                    </ul>}
                </div>
                <p className="text-[11px] leading-relaxed text-slate-500">Routes are computed over documented links only. A short path means two records are close in the data, not that the people cooperate.</p>
              </div>
            )}
          </Card>
        </div>
      </div>
    </div>
  )
}

function NeighbourRow({ entry, direction, onClick }) {
  const props = entry.properties || {}
  const details = [
    props.weight ? `weight ${props.weight}` : null,
    props.since ? `since ${props.since}` : null,
    props.role ? props.role.replace(/_/g, ' ') : null,
    props.call_count ? `${props.call_count} calls` : null,
  ].filter(Boolean).join(' · ')
  return (
    <div className="flex items-center gap-2 py-1.5">
      <span className="text-[11px] text-slate-500">{direction === 'out' ? '→' : '←'}</span>
      <Badge>{REL_SHORT[entry.type] || entry.type}</Badge>
      <EntityChip entity={entry.entity} onClick={onClick} />
      {details && <span className="truncate text-[11px] text-slate-500">{details}</span>}
    </div>
  )
}

