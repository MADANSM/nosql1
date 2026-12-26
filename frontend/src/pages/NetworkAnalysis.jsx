import { useEffect, useMemo, useState } from 'react'
import { useNavigate, useSearchParams } from 'react-router-dom'
import { AlertTriangle, ArrowRight, GitFork, Layers, Share2, Users } from 'lucide-react'
import { api } from '../lib/api.js'
import { ENTITY_META, REL_TYPES, formatNumber, titleCase } from '../lib/format.js'
import { Badge, Card, Disclaimer, EmptyState, EntityChip, ErrorState, Spinner, StatCard, Tabs } from '../components/ui/Primitives.jsx'
import EntityPicker from '../components/forms/EntityPicker.jsx'

const COLORS = ['#3b82f6', '#a855f7', '#22c55e', '#f59e0b', '#ef4444', '#06b6d4', '#f472b6', '#84cc16', '#f97316', '#14b8a6', '#eab308', '#8b5cf6']

function ScoreBar({ value, max }) {
  const pct = max > 0 ? Math.max(2, Math.round((value / max) * 100)) : 0
  return (
    <div className="flex items-center gap-2">
      <div className="h-1.5 w-full max-w-[160px] overflow-hidden rounded-full bg-charcoal-600">
        <div className="h-full rounded-full bg-gradient-to-r from-accent to-accent-soft" style={{ width: `${pct}%` }} />
      </div>
      <span className="w-14 text-right text-xs tabular-nums text-slate-300">{Number(value).toFixed(3)}</span>
    </div>
  )
}

export default function NetworkAnalysis() {
  const navigate = useNavigate()
  const [params] = useSearchParams()
  const [labels, setLabels] = useState([])
  const [relTypes, setRelTypes] = useState([])
  const [engine, setEngine] = useState('')
  const [tab, setTab] = useState(params.get('entity') ? 'strength' : 'degree')
  const [summary, setSummary] = useState(null)
  const [centrality, setCentrality] = useState(null)
  const [communities, setCommunities] = useState(null)
  const [engines, setEngines] = useState(null)
  const [strengthEntity, setStrengthEntity] = useState(null)
  const [strength, setStrength] = useState(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')

  const query = useMemo(() => ({
    ...(labels.length ? { labels: labels.join(',') } : {}),
    ...(relTypes.length ? { rel_types: relTypes.join(',') } : {}),
    ...(engine ? { engine } : {}),
  }), [labels, relTypes, engine])

  useEffect(() => {
    setLoading(true)
    setError('')
    Promise.all([
      api.get('/analytics/summary', query),
      api.get('/analytics/engines'),
      api.get(`/analytics/centrality?metric=${tab === 'betweenness' ? 'betweenness' : tab === 'pagerank' ? 'pagerank' : 'degree'}&limit=20`, query),
      api.get('/analytics/communities', query),
    ])
      .then(([s, e, c, com]) => {
        setSummary(s)
        setEngines(e)
        setCentrality(c)
        setCommunities(com)
      })
      .catch((err) => setError(err.message))
      .finally(() => setLoading(false))
  }, [query, tab])

  // Resolve an entity linked from another page (e.g. a profile's "Network analysis" button)
  useEffect(() => {
    const id = params.get('entity')
    if (!id) return
    api.get('/search', { q: id, limit: 50 })
      .then((data) => setStrengthEntity(data.items.find((item) => item.id === id) || null))
      .catch(() => setStrengthEntity(null))
  }, [params])

  useEffect(() => {
    if (tab !== 'strength' || !strengthEntity) return
    api.get(`/analytics/strength/${strengthEntity.id}`).then(setStrength).catch((err) => setError(err.message))
  }, [tab, strengthEntity])

  const toggle = (list, setList, value) => setList(list.includes(value) ? list.filter((v) => v !== value) : [...list, value])
  const maxScore = Math.max(...(centrality?.items.map((i) => i.score) || [1]), 0.0001)

  return (
    <div className="space-y-4">
      <div>
        <h2 className="text-lg font-semibold text-white">Network Analysis</h2>
        <p className="max-w-4xl text-sm text-slate-400">
          Centrality, communities and relationship strength computed on the live graph. Metrics describe how records are wired together — they are
          investigative leads, never proof of criminal activity.
        </p>
      </div>

      <Card>
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
          <div>
            <p className="label">Entity types (empty = all)</p>
            <div className="flex flex-wrap gap-1.5">
              {Object.entries(ENTITY_META).map(([label, meta]) => (
                <button
                  key={label}
                  type="button"
                  onClick={() => toggle(labels, setLabels, label)}
                  className={`badge cursor-pointer transition ${labels.includes(label) ? 'border-accent bg-accent/20 text-white' : 'border-charcoal-500 bg-charcoal-800 text-slate-300 hover:border-slate-400'}`}
                >
                  <span className="h-2 w-2 rounded-full" style={{ background: meta.color }} />{meta.title}
                </button>
              ))}
            </div>
          </div>
          <div>
            <p className="label">Relationship types (empty = all)</p>
            <div className="flex flex-wrap gap-1.5">
              {REL_TYPES.map((type) => (
                <button
                  key={type}
                  type="button"
                  onClick={() => toggle(relTypes, setRelTypes, type)}
                  className={`badge cursor-pointer transition ${relTypes.includes(type) ? 'border-accent bg-accent/20 text-white' : 'border-charcoal-500 bg-charcoal-800 text-slate-300 hover:border-slate-400'}`}
                >
                  {type.replace(/_/g, ' ').toLowerCase()}
                </button>
              ))}
            </div>
          </div>
          <div>
            <p className="label">Analytics engine</p>
            <select className="input max-w-xs" value={engine} onChange={(e) => setEngine(e.target.value)}>
              <option value="">Auto ({engines?.active || '…'})</option>
              <option value="networkx">NetworkX (Python, always available)</option>
              <option value="gds" disabled={!engines?.gds_available}>Neo4j GDS {engines?.gds_available ? `(installed ${engines.gds_version})` : '(plugin not installed)'}</option>
            </select>
            <p className="mt-2 text-[11px] text-slate-500">
              {engines?.gds_available
                ? `The Graph Data Science plugin (${engines.gds_version}) is installed, so GDS can run the algorithms inside Neo4j; NetworkX is the portable fallback.`
                : 'GDS plugin not detected: NetworkX is used. Install the plugin to run algorithms inside the database.'}
              {centrality?.note ? ` ${centrality.note}` : ''}
            </p>
          </div>
        </div>
      </Card>

      {error && <ErrorState message={error} />}
      {loading && !summary ? <Spinner label="Computing network metrics…" /> : summary && (
        <>
          <div className="grid grid-cols-2 gap-3 md:grid-cols-4 2xl:grid-cols-7">
            <StatCard label="Nodes" value={formatNumber(summary.nodes)} icon={Users} color="text-accent-soft" />
            <StatCard label="Edges" value={formatNumber(summary.edges)} icon={Share2} color="text-emerald-400" />
            <StatCard label="Density" value={summary.density} hint="edges / possible edges" icon={GitFork} color="text-purple-400" />
            <StatCard label="Avg. degree" value={summary.avg_degree} icon={ArrowRight} color="text-amber-400" />
            <StatCard label="Components" value={summary.components} hint={`largest ${summary.largest_component}`} icon={Layers} color="text-cyan-400" />
            <StatCard label="Isolated" value={summary.isolated_nodes} icon={AlertTriangle} color="text-red-400" />
            <StatCard label="Communities" value={summary.community_count} hint={`modularity ${summary.modularity ?? '—'}`} icon={Layers} color="text-pink-400" />
          </div>

          <Tabs
            value={tab}
            onChange={setTab}
            tabs={[
              { id: 'degree', label: 'Degree centrality' },
              { id: 'betweenness', label: 'Betweenness centrality' },
              { id: 'pagerank', label: 'PageRank' },
              { id: 'communities', label: 'Communities', count: communities?.count },
              { id: 'strength', label: 'Relationship strength' },
            ]}
          />

          {['degree', 'betweenness', 'pagerank'].includes(tab) && (
            <Card
              padded={false}
              title={titleCase(tab === 'pagerank' ? 'pagerank' : `${tab} centrality`)}
              subtitle={
                tab === 'degree'
                  ? 'Degree = number of documented links. Degree centrality = degree / (nodes − 1). Entities with many links are hubs of information in the records.'
                  : tab === 'betweenness'
                    ? 'Share of all shortest routes between other entities that pass through this one (0–1). High values mark bridges between groups.'
                    : 'PageRank weighs a link by how connected the linked entity is, so links to well-connected entities count more.'
              }
              actions={<Badge color="bg-charcoal-600/40 text-slate-200 border-charcoal-500/60">{centrality?.engine === 'gds' ? 'Neo4j GDS' : 'NetworkX'}</Badge>}
            >
              {centrality?.items.length ? (
                <table className="w-full">
                  <thead><tr className="bg-charcoal-800/80"><th className="table-th w-10">#</th><th className="table-th">Entity</th><th className="table-th hidden md:table-cell">Type</th><th className="table-th">Degree</th><th className="table-th">Score</th></tr></thead>
                  <tbody>
                    {centrality.items.map((item, index) => (
                      <tr key={item.id} className="table-row cursor-pointer" onClick={() => navigate(`/entities/${item.id}`)}>
                        <td className="table-td text-xs text-slate-500">{index + 1}</td>
                        <td className="table-td"><EntityChip entity={item} onClick={() => navigate(`/entities/${item.id}`)} /></td>
                        <td className="table-td hidden text-xs capitalize text-slate-400 md:table-cell">{item.label}</td>
                        <td className="table-td tabular-nums text-slate-300">{item.degree ?? '—'}</td>
                        <td className="table-td"><ScoreBar value={item.score} max={maxScore} /></td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              ) : <EmptyState title="No entities match the selected filters." />}
              <div className="border-t border-charcoal-600/60 p-3"><Disclaimer text={centrality?.disclaimer} /></div>
            </Card>
          )}

          {tab === 'communities' && communities && (
            <div className="space-y-3">
              <Disclaimer text={`Community detection (${communities.algorithm}, engine ${communities.engine}) found ${communities.count} groups with modularity ${communities.modularity}. Communities are groups of densely connected records; membership is a structural observation, not a finding about any person.`} />
              <div className="grid grid-cols-1 gap-3 lg:grid-cols-2">
                {communities.communities.map((community, index) => (
                  <Card key={community.id} padded={false}>
                    <header className="flex items-center gap-3 border-b border-charcoal-600/60 px-4 py-3">
                      <span className="h-4 w-4 rounded" style={{ background: COLORS[index % COLORS.length] }} />
                      <div className="flex-1">
                        <p className="text-sm font-semibold text-white">Community #{community.id} <span className="font-normal text-slate-400">· {community.size} members</span></p>
                        <p className="text-[11px] text-slate-500">{Object.entries(community.label_counts).map(([label, count]) => `${count} ${label}${count > 1 ? 's' : ''}`).join(', ')}</p>
                      </div>
                      {community.core && <span className="text-[11px] text-slate-400">core: <button type="button" className="text-accent-soft hover:underline" onClick={() => navigate(`/entities/${community.core.id}`)}>{community.core.name}</button></span>}
                    </header>
                    <div className="flex flex-wrap gap-1.5 p-3">
                      {community.members.map((member) => (
                        <EntityChip key={member.id} entity={member} onClick={() => navigate(`/entities/${member.id}`)} />
                      ))}
                    </div>
                  </Card>
                ))}
              </div>
            </div>
          )}

          {tab === 'strength' && (
            <div className="grid grid-cols-1 gap-4 xl:grid-cols-3">
              <Card padded={false} title="Relationship strength" subtitle="Rank the documented connections of one entity" className="xl:col-span-2">
                <div className="flex flex-wrap items-end gap-3 border-b border-charcoal-600/60 p-3">
                  <div className="min-w-[240px] flex-1">
                    <EntityPicker value={strengthEntity} onChange={setStrengthEntity} placeholder="Search an entity…" />
                  </div>
                </div>
                {strength && strength.entity.id === strengthEntity?.id ? (
                  <>
                    <table className="w-full">
                      <thead><tr className="bg-charcoal-800/80"><th className="table-th">Connected entity</th><th className="table-th">Link types</th><th className="table-th">Score</th><th className="table-th">Level</th></tr></thead>
                      <tbody>
                        {strength.neighbours.map((neighbour) => (
                          <tr key={neighbour.id} className="table-row cursor-pointer" onClick={() => navigate(`/entities/${neighbour.id}`)}>
                            <td className="table-td"><EntityChip entity={neighbour} onClick={() => navigate(`/entities/${neighbour.id}`)} /></td>
                            <td className="table-td text-xs text-slate-400">{neighbour.types.map((t) => t.replace(/_/g, ' ').toLowerCase()).join(', ')}</td>
                            <td className="table-td"><ScoreBar value={neighbour.score} max={1} /></td>
                            <td className="table-td"><Badge>{neighbour.level}</Badge></td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                    <div className="border-t border-charcoal-600/60 p-3">
                      <div className="mb-2 flex gap-3 text-xs text-slate-400">
                        <Badge>strong</Badge><span className="self-center">{strength.levels.strong}</span>
                        <Badge>moderate</Badge><span className="self-center">{strength.levels.moderate}</span>
                        <Badge>weak</Badge><span className="self-center">{strength.levels.weak}</span>
                      </div>
                      <p className="text-[11px] leading-relaxed text-slate-500">{strength.formula}</p>
                    </div>
                  </>
                ) : <EmptyState title="Choose an entity to rank its connections" description="Strength combines link types, KNOWS weights and call volumes into a 0–1 score." />}
              </Card>
              <div className="space-y-4">
                <Card title="Top bridges">
                  <ul className="space-y-2">
                    {summary.top_betweenness.map((item, index) => (
                      <li key={item.id} className="flex items-center gap-2 text-sm">
                        <span className="w-4 text-xs text-slate-500">{index + 1}</span>
                        <EntityChip entity={item} onClick={() => navigate(`/entities/${item.id}`)} />
                        <span className="ml-auto text-xs tabular-nums text-slate-400">{item.score.toFixed(3)}</span>
                      </li>
                    ))}
                  </ul>
                </Card>
                <Card title="Top hubs">
                  <ul className="space-y-2">
                    {summary.top_degree.map((item, index) => (
                      <li key={item.id} className="flex items-center gap-2 text-sm">
                        <span className="w-4 text-xs text-slate-500">{index + 1}</span>
                        <EntityChip entity={item} onClick={() => navigate(`/entities/${item.id}`)} />
                        <span className="ml-auto text-xs tabular-nums text-slate-400">{item.degree} links</span>
                      </li>
                    ))}
                  </ul>
                </Card>
              </div>
            </div>
          )}
        </>
      )}
    </div>
  )
}
