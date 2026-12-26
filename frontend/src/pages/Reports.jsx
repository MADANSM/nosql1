import { useCallback, useEffect, useState } from 'react'
import { Link, useNavigate, useSearchParams } from 'react-router-dom'
import { FileDown, FileJson, FileText, RefreshCw, Trash2 } from 'lucide-react'
import { api } from '../lib/api.js'
import { ENTITY_META, REL_SHORT, formatDateTime, downloadBlob, safeFilename, titleCase } from '../lib/format.js'
import { useAuth } from '../context/AuthContext.jsx'
import { useToast } from '../components/ui/Toast.jsx'
import GraphCanvas from '../components/graph/GraphCanvas.jsx'
import { Badge, Card, Disclaimer, EmptyState, EntityChip, ErrorState, PropertyTable, Spinner } from '../components/ui/Primitives.jsx'
import EntityPicker from '../components/forms/EntityPicker.jsx'

function Metric({ label, value }) {
  return (
    <div className="rounded-lg border border-charcoal-600/60 bg-charcoal-800/60 px-3 py-2">
      <p className="text-[11px] uppercase tracking-wide text-slate-500">{label}</p>
      <p className="mt-0.5 text-lg font-semibold tabular-nums text-white">{value ?? '—'}</p>
    </div>
  )
}

export default function Reports() {
  const navigate = useNavigate()
  const toast = useToast()
  const { user, canWrite } = useAuth()
  const [params] = useSearchParams()
  const [entity, setEntity] = useState(null)
  const [pathTo, setPathTo] = useState(null)
  const [includeCommunities, setIncludeCommunities] = useState(true)
  const [includeGraph, setIncludeGraph] = useState(true)
  const [title, setTitle] = useState('')
  const [report, setReport] = useState(null)
  const [generating, setGenerating] = useState(false)
  const [exporting, setExporting] = useState(false)
  const [error, setError] = useState('')
  const [history, setHistory] = useState([])
  const [historyLoading, setHistoryLoading] = useState(true)

  const payload = useCallback(() => ({
    entity_id: entity?.id,
    path_to: pathTo?.id || null,
    include_communities: includeCommunities,
    include_graph: includeGraph,
    title: title.trim() || null,
  }), [entity, pathTo, includeCommunities, includeGraph, title])

  const loadHistory = useCallback(() => {
    setHistoryLoading(true)
    api.get('/reports')
      .then((data) => setHistory(data.items))
      .catch((err) => toast(err.message, 'error'))
      .finally(() => setHistoryLoading(false))
  }, []) // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    loadHistory()
    const id = params.get('entity')
    if (!id) return
    // Pre-select the entity that another page linked from (e.g. a profile's "Report" button)
    api.get('/search', { q: id, limit: 50 })
      .then((data) => setEntity(data.items.find((item) => item.id === id) || { id, label: 'Person', name: id }))
      .catch(() => setEntity({ id, label: 'Person', name: id }))
  }, [params, loadHistory])

  const generate = async () => {
    if (!entity) {
      setError('Choose the entity the report is about.')
      return
    }
    setGenerating(true)
    setError('')
    try {
      const data = await api.post('/reports', payload())
      setReport(data)
      toast('Report generated and saved to history.')
      loadHistory()
    } catch (err) {
      setError(err.message)
    } finally {
      setGenerating(false)
    }
  }

  const exportPdf = async () => {
    if (!entity) {
      setError('Choose the entity the report is about.')
      return
    }
    setExporting(true)
    setError('')
    try {
      const blob = await api.download('/reports/pdf', payload())
      downloadBlob(blob, `${safeFilename(title || `${entity.name}_network_report`)}.pdf`)
      toast('PDF downloaded.')
      loadHistory()
    } catch (err) {
      setError(err.message)
    } finally {
      setExporting(false)
    }
  }

  const exportJson = () => {
    if (!report) return
    const blob = new Blob([JSON.stringify(report, null, 2)], { type: 'application/json' })
    downloadBlob(blob, `${safeFilename(report.title)}.json`)
  }

  const openHistory = async (item) => {
    try {
      setReport(await api.get(`/reports/${item.id}`))
      setError('')
      window.scrollTo({ top: 0, behavior: 'smooth' })
    } catch (err) {
      toast(err.message, 'error')
    }
  }

  const pdfFromHistory = async (item) => {
    try {
      const blob = await api.downloadGet(`/reports/${item.id}/pdf`)
      downloadBlob(blob, `${safeFilename(item.title)}.pdf`)
    } catch (err) {
      toast(err.message, 'error')
    }
  }

  const removeHistory = async (item) => {
    if (!window.confirm(`Delete report ${item.id} from history?`)) return
    try {
      await api.del(`/reports/${item.id}`)
      toast('Report deleted.')
      if (report?.id === item.id) setReport(null)
      loadHistory()
    } catch (err) {
      toast(err.message, 'error')
    }
  }

  const snapshot = report?.snapshot
  const snapshotData = snapshot
    ? { nodes: snapshot.nodes.map((n) => ({ ...n, degree: 1 })), edges: snapshot.edges.map((e, i) => ({ ...e, id: `${e.source}|${e.type}|${e.target}|${i}` })) }
    : null

  return (
    <div className="space-y-4">
      <div>
        <h2 className="text-lg font-semibold text-white">Reports &amp; Analytics</h2>
        <p className="max-w-4xl text-sm text-slate-400">
          Bundle an entity's profile, its connections, network metrics, optional shortest path and community results into one report, then export it as PDF.
        </p>
      </div>

      <div className="grid grid-cols-1 gap-4 xl:grid-cols-[380px_minmax(0,1fr)]">
        <div className="space-y-4">
          <Card padded={false} title="Generate a report" subtitle={canWrite ? 'Reports are stored in the report history' : 'Viewers can open and export existing reports'}>
            <div className="space-y-3 p-4">
              <div>
                <p className="label">Subject entity</p>
                <EntityPicker value={entity} onChange={setEntity} placeholder="Search the entity…" />
              </div>
              <div>
                <p className="label">Shortest path to (optional)</p>
                <EntityPicker value={pathTo} onChange={setPathTo} exclude={entity?.id} placeholder="Second entity for the path section…" />
              </div>
              <div>
                <p className="label">Title (optional)</p>
                <input className="input" value={title} onChange={(e) => setTitle(e.target.value)} placeholder={entity ? `Network Relationship Report: ${entity.name}` : 'Network Relationship Report: …'} />
              </div>
              <div className="flex flex-wrap gap-x-4 gap-y-2 text-sm text-slate-300">
                <label className="flex items-center gap-2"><input type="checkbox" className="accent-accent" checked={includeCommunities} onChange={(e) => setIncludeCommunities(e.target.checked)} />Community detection</label>
                <label className="flex items-center gap-2"><input type="checkbox" className="accent-accent" checked={includeGraph} onChange={(e) => setIncludeGraph(e.target.checked)} />Network snapshot</label>
              </div>
              {error && <ErrorState message={error} />}
              {canWrite ? (
                <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                  <button type="button" className="btn-primary" disabled={generating || !entity} onClick={generate}>
                    {generating ? <RefreshCw className="h-4 w-4 animate-spin" /> : <FileText className="h-4 w-4" />}Preview report
                  </button>
                  <button type="button" className="btn-secondary" disabled={exporting || !entity} onClick={exportPdf}>
                    {exporting ? <RefreshCw className="h-4 w-4 animate-spin" /> : <FileDown className="h-4 w-4" />}Export PDF
                  </button>
                </div>
              ) : <p className="rounded-lg border border-charcoal-600/60 bg-charcoal-800/60 px-3 py-2 text-xs text-slate-400">Your role ({user?.role}) is read-only: previewing existing reports and exporting PDFs is allowed, generating new ones requires the investigator or admin role.</p>}
            </div>
          </Card>

          <Card padded={false} title="Report history" actions={<button type="button" className="btn-ghost" onClick={loadHistory} aria-label="Refresh"><RefreshCw className="h-4 w-4" /></button>}>
            {historyLoading && <Spinner label="Loading history…" />}
            {!historyLoading && history.length === 0 && <EmptyState title="No reports yet" description="Generated reports are listed here." />}
            {history.length > 0 && (
              <ul className="divide-y divide-charcoal-600/60">
                {history.map((item) => (
                  <li key={item.id} className="flex items-center gap-3 px-4 py-2.5">
                    <div className="min-w-0 flex-1">
                      <button type="button" onClick={() => openHistory(item)} className="block w-full truncate text-left text-sm font-medium text-slate-100 hover:text-accent-soft">{item.title}</button>
                      <p className="truncate text-[11px] text-slate-500">{item.id} · {formatDateTime(item.created_at)} · {item.username} · {item.format}</p>
                    </div>
                    <button type="button" className="btn-ghost h-8 w-8 p-0" title="Download PDF" onClick={() => pdfFromHistory(item)}><FileDown className="h-4 w-4" /></button>
                    {canWrite && <button type="button" className="btn-ghost h-8 w-8 p-0 text-red-300" title="Delete" onClick={() => removeHistory(item)}><Trash2 className="h-4 w-4" /></button>}
                  </li>
                ))}
              </ul>
            )}
          </Card>
        </div>

        <div className="min-w-0 space-y-4">
          {!report && (
            <Card><EmptyState icon={FileText} title="No report open" description="Choose a subject entity and press Preview report, or open one from the history." /></Card>
          )}
          {report && (
            <>
              <Card
                padded={false}
                title={report.title}
                subtitle={`Ref. ${report.id || '—'} · generated ${report.generated_at} by ${report.generated_by}`}
                actions={(
                  <>
                    <button type="button" className="btn-secondary" onClick={exportJson}><FileJson className="h-4 w-4" />JSON</button>
                    <button type="button" className="btn-secondary" onClick={() => pdfFromHistory({ id: report.id, title: report.title })} disabled={!report.id}><FileDown className="h-4 w-4" />PDF</button>
                  </>
                )}
              >
                <div className="space-y-5 p-4">
                  <section>
                    <h3 className="mb-2 text-sm font-semibold text-white">1. Entity information</h3>
                    <div className="flex flex-wrap items-center gap-2">
                      <EntityChip entity={report.entity} size="md" onClick={() => navigate(`/entities/${report.entity.id}`)} />
                      <Badge>{report.entity.label}</Badge>
                      {report.sensitivity === 'sensitive' && <Badge color="bg-rose-500/15 text-rose-300 border-rose-500/30">sensitive</Badge>}
                      {report.fictional && <Badge>fictional record</Badge>}
                    </div>
                    <div className="mt-3"><PropertyTable properties={report.entity.properties} skip={['fictional', 'data_source', 'created_by']} /></div>
                  </section>

                  <section>
                    <h3 className="mb-2 text-sm font-semibold text-white">2. Connected entities</h3>
                    <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
                      <div>
                        <p className="label">By relationship type</p>
                        <table className="w-full">
                          <thead><tr className="bg-charcoal-800/80"><th className="table-th">Type</th><th className="table-th">Count</th><th className="table-th hidden md:table-cell">Meaning</th></tr></thead>
                          <tbody>
                            {report.relationship_summary.map((row) => (
                              <tr key={row.type} className="table-row">
                                <td className="table-td"><Badge>{REL_SHORT[row.type] || row.type}</Badge></td>
                                <td className="table-td tabular-nums">{row.count}</td>
                                <td className="table-td hidden text-xs text-slate-400 md:table-cell">{row.description}</td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                      <div>
                        <p className="label">By entity type</p>
                        <ul className="space-y-1.5">
                          {report.connected_labels.map((row) => (
                            <li key={row.label} className="flex items-center gap-2 text-sm">
                              <span className="h-2.5 w-2.5 rounded-full" style={{ background: ENTITY_META[row.label]?.color }} />
                              <span className="text-slate-200">{row.label}</span>
                              <span className="ml-auto tabular-nums text-slate-400">{row.count}</span>
                            </li>
                          ))}
                        </ul>
                      </div>
                    </div>
                  </section>

                  <section>
                    <h3 className="mb-2 text-sm font-semibold text-white">3. Relationship summary (strongest first)</h3>
                    <table className="w-full">
                      <thead><tr className="bg-charcoal-800/80"><th className="table-th">Connected entity</th><th className="table-th">Link</th><th className="table-th">Score</th><th className="table-th">Level</th></tr></thead>
                      <tbody>
                        {report.strength.top.map((row) => (
                          <tr key={row.id} className="table-row">
                            <td className="table-td"><EntityChip entity={row} onClick={() => navigate(`/entities/${row.id}`)} /></td>
                            <td className="table-td text-xs text-slate-400">{row.types.map((t) => REL_SHORT[t] || t).join(', ')}</td>
                            <td className="table-td tabular-nums">{row.score.toFixed(2)}</td>
                            <td className="table-td"><Badge>{row.level}</Badge></td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </section>

                  <section>
                    <h3 className="mb-2 text-sm font-semibold text-white">4. Network metrics</h3>
                    <div className="grid grid-cols-2 gap-2 md:grid-cols-4">
                      <Metric label="Degree" value={report.metrics.degree} />
                      <Metric label="Degree centrality" value={report.metrics.degree_centrality} />
                      <Metric label="Betweenness" value={report.metrics.betweenness} />
                      <Metric label="Degree rank" value={report.metrics.degree_rank} />
                      <Metric label="Betweenness rank" value={report.metrics.betweenness_rank} />
                      <Metric label="Community" value={report.metrics.community ? `#${report.metrics.community.id} (${report.metrics.community.size})` : '—'} />
                      <Metric label="Clustering" value={report.metrics.clustering} />
                      <Metric label="Network density" value={report.metrics.density} />
                    </div>
                  </section>

                  <section>
                    <h3 className="mb-2 text-sm font-semibold text-white">5. Shortest path {report.path ? `to ${report.path.to}` : ''}</h3>
                    {!report.path && <p className="text-sm text-slate-500">No second entity was selected, so no path section is included.</p>}
                    {report.path && !report.path.found && <p className="text-sm text-amber-200/90">{report.path.message}</p>}
                    {report.path?.found && (
                      <ol className="flex flex-wrap items-center gap-1.5">
                        {report.path.nodes.map((node, index) => (
                          <li key={node.id} className="flex items-center gap-1.5">
                            {index > 0 && <span className="text-[11px] text-slate-500">{REL_SHORT[report.path.edges[index - 1]?.type] || '→'}</span>}
                            <EntityChip entity={node} onClick={() => navigate(`/entities/${node.id}`)} />
                          </li>
                        ))}
                        <li className="ml-auto text-xs text-slate-400">{report.path.hops} hop{report.path.hops === 1 ? '' : 's'}</li>
                      </ol>
                    )}
                  </section>

                  {report.communities && (
                    <section>
                      <h3 className="mb-2 text-sm font-semibold text-white">6. Community detection ({titleCase(report.communities.algorithm)}, {report.communities.count} communities, modularity {report.communities.modularity})</h3>
                      <div className="grid grid-cols-1 gap-2 md:grid-cols-2">
                        {report.communities.items.map((community) => (
                          <div key={community.id} className={`rounded-lg border px-3 py-2 ${community.is_own ? 'border-accent/60 bg-accent/10' : 'border-charcoal-600/60 bg-charcoal-800/60'}`}>
                            <p className="text-sm font-medium text-white">Community #{community.id} <span className="font-normal text-slate-400">· {community.size} members{community.is_own ? ' · contains the subject' : ''}</span></p>
                            <p className="text-[11px] text-slate-500">{Object.entries(community.label_counts).map(([label, count]) => `${count} ${label}${count > 1 ? 's' : ''}`).join(', ')}{community.core ? ` · core: ${community.core}` : ''}</p>
                            <p className="mt-1 text-xs text-slate-300">{community.members.join(', ')}{community.size > community.members.length ? ', …' : ''}</p>
                          </div>
                        ))}
                      </div>
                    </section>
                  )}

                  {snapshotData && (
                    <section>
                      <h3 className="mb-2 text-sm font-semibold text-white">{report.communities ? '7' : '6'}. Network graph snapshot (2 hops around the subject)</h3>
                      <div className="h-[360px] overflow-hidden rounded-lg border border-charcoal-600/60 bg-navy-950/60">
                        <GraphCanvas data={snapshotData} selectedId={snapshot.center} layout="concentric" showEdgeLabels={false} />
                      </div>
                    </section>
                  )}

                  <Disclaimer text={report.disclaimer} />
                </div>
              </Card>
            </>
          )}
        </div>
      </div>
    </div>
  )
}
