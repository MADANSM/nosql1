import { useCallback, useEffect, useState } from 'react'
import { Activity, Database, KeyRound, ShieldCheck, SlidersHorizontal, Users } from 'lucide-react'
import { api } from '../lib/api.js'
import { useAuth } from '../context/AuthContext.jsx'
import { useToast } from '../components/ui/Toast.jsx'
import { DEFAULT_PREFS, loadPrefs, savePrefs } from '../lib/prefs.js'
import { formatDateTime, titleCase } from '../lib/format.js'
import { Badge, Card, Disclaimer, EmptyState, ErrorState, Field, Modal, Spinner, Tabs } from '../components/ui/Primitives.jsx'

const ROLE_OPTIONS = [
  { value: 'viewer', label: 'Viewer — read-only, non-sensitive records' },
  { value: 'investigator', label: 'Investigator — read/write including sensitive records, reports' },
  { value: 'admin', label: 'Admin — everything plus user management and audit log' },
]

const VOCABULARY_LABELS = {
  person_statuses: 'Person statuses',
  sensitivity_levels: 'Sensitivity levels',
  incident_statuses: 'Incident statuses',
  incident_categories: 'Incident categories',
  org_types: 'Organization types',
  org_statuses: 'Organization statuses',
  evidence_statuses: 'Evidence statuses',
  location_types: 'Location types',
}

export default function Settings() {
  const { user, canAdmin, refresh } = useAuth()
  const toast = useToast()
  const [tab, setTab] = useState('account')
  const [schema, setSchema] = useState(null)
  const [engines, setEngines] = useState(null)
  const [health, setHealth] = useState(null)
  const [error, setError] = useState('')

  const loadMeta = useCallback(() => {
    Promise.all([api.get('/meta/schema'), api.get('/meta/engines'), api.get('/health')])
      .then(([s, e, h]) => { setSchema(s); setEngines(e); setHealth(h) })
      .catch((err) => setError(err.message))
  }, [])

  useEffect(() => {
    loadMeta()
  }, [loadMeta])

  const tabs = [
    { id: 'account', label: 'Account' },
    { id: 'schema', label: 'Graph schema' },
    { id: 'database', label: 'Database & analytics' },
    { id: 'preferences', label: 'Preferences' },
    ...(canAdmin ? [{ id: 'users', label: 'Users' }, { id: 'audit', label: 'Audit log' }] : []),
  ]

  return (
    <div className="space-y-4">
      <div>
        <h2 className="text-lg font-semibold text-white">Settings</h2>
        <p className="max-w-4xl text-sm text-slate-400">Your account, the graph model behind the application, the database status and — for administrators — user management and the audit log.</p>
      </div>
      {error && <ErrorState message={error} onRetry={loadMeta} />}
      <Tabs tabs={tabs} value={tab} onChange={setTab} />

      {tab === 'account' && <AccountPanel user={user} />}
      {tab === 'schema' && <SchemaPanel schema={schema} />}
      {tab === 'database' && <DatabasePanel schema={schema} engines={engines} health={health} onRetry={loadMeta} />}
      {tab === 'preferences' && <PreferencesPanel />}
      {tab === 'users' && canAdmin && <UsersPanel toast={toast} currentUser={user?.username} />}
      {tab === 'audit' && canAdmin && <AuditPanel />}
    </div>
  )
}

function AccountPanel({ user, on }) {
  const toast = useToast()
  const [current, setCurrent] = useState('')
  const [next, setNext] = useState('')
  const [confirm, setConfirm] = useState('')
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')
  const submit = async (event) => {
    event.preventDefault()
    setError('')
    if (next.length < 8) { setError('The new password must be at least 8 characters long.'); return }
    if (next !== confirm) { setError('The two password fields do not match.'); return }
    setSaving(true)
    try {
      await api.post('/auth/change-password', { current_password: current, new_password: next })
      toast('Password changed.')
      setCurrent(''); setNext(''); setConfirm('')
    } catch (err) {
      setError(err.message)
    } finally {
      setSaving(false)
    }
  }
  return (
    <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
      <Card title="Signed in as" subtitle="Role and permissions come from the server on every request">
        <dl className="grid grid-cols-1 gap-y-2 text-sm">
          <div className="flex justify-between border-b border-charcoal-600/40 py-1.5"><dt className="text-slate-400">Username</dt><dd className="font-mono text-slate-100">{user?.username}</dd></div>
          <div className="flex justify-between border-b border-charcoal-600/40 py-1.5"><dt className="text-slate-400">Full name</dt><dd className="text-slate-100">{user?.full_name || '—'}</dd></div>
          <div className="flex justify-between border-b border-charcoal-600/40 py-1.5"><dt className="text-slate-400">Role</dt><dd><Badge>{user?.role}</Badge></dd></div>
          <div className="flex justify-between py-1.5"><dt className="text-slate-400">Status</dt><dd className="text-slate-100">{user?.is_active ? 'Active' : 'Inactive'}</dd></div>
        </dl>
        <div className="mt-4 space-y-2 text-xs text-slate-400">
          <p className="flex gap-2"><ShieldCheck className="h-4 w-4 shrink-0 text-accent-soft" />Passwords are stored as PBKDF2-HMAC-SHA256 hashes with a random salt — never in plain text.</p>
          <p className="flex gap-2"><KeyRound className="h-4 w-4 shrink-0 text-accent-soft" />Every API call carries a signed token; write actions, sensitive records and administration are checked server-side by role.</p>
        </div>
      </Card>
      <Card title="Change password" subtitle="Minimum 8 characters">
        <form onSubmit={submit} className="space-y-3">
          <Field label="Current password" error={error}><input type="password" className="input" autoComplete="current-password" value={current} onChange={(e) => setCurrent(e.target.value)} required /></Field>
          <Field label="New password"><input type="password" className="input" autoComplete="new-password" value={next} onChange={(e) => setNext(e.target.value)} required minLength={8} /></Field>
          <Field label="Confirm new password"><input type="password" className="input" autoComplete="new-password" value={confirm} onChange={(e) => setConfirm(e.target.value)} required /></Field>
          <button type="submit" className="btn-primary" disabled={saving || !current || !next}>{saving ? 'Saving…' : 'Update password'}</button>
        </form>
      </Card>
    </div>
  )
}

function SchemaPanel({ schema }) {
  if (!schema) return <Spinner label="Loading schema…" />
  return (
    <div className="space-y-4">
      <Card padded={false} title="Node labels" subtitle="Every record carries the base label Entity plus one type label; the id property is unique per type">
        <table className="w-full">
          <thead><tr className="bg-charcoal-800/80"><th className="table-th">Label</th><th className="table-th">Id prefix</th><th className="table-th">API path</th><th className="table-th">Display</th></tr></thead>
          <tbody>
            {schema.entity_types.map((type) => (
              <tr key={type.label} className="table-row">
                <td className="table-td"><span className="mr-2 inline-block h-2.5 w-2.5 rounded-full" style={{ background: type.color }} />{type.label}</td>
                <td className="table-td font-mono text-xs text-slate-300">{type.id_prefix}</td>
                <td className="table-td font-mono text-xs text-slate-300">/api/{type.plural}</td>
                <td className="table-td text-slate-400">{type.display}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </Card>
      <Card padded={false} title="Relationship types" subtitle="Direction and allowed endpoints are enforced by the API whitelist">
        <table className="w-full">
          <thead><tr className="bg-charcoal-800/80"><th className="table-th">Type</th><th className="table-th">From → To</th><th className="table-th hidden md:table-cell">Properties</th><th className="table-th hidden lg:table-cell">Meaning</th></tr></thead>
          <tbody>
            {schema.relationship_types.map((rel) => (
              <tr key={rel.type} className="table-row">
                <td className="table-td font-mono text-xs text-accent-soft">{rel.type}</td>
                <td className="table-td text-xs text-slate-300">{(rel.from || []).join(', ')} → {(rel.to || []).join(', ')}</td>
                <td className="table-td hidden text-xs text-slate-400 md:table-cell">{(rel.properties || []).join(', ') || '—'}</td>
                <td className="table-td hidden text-xs text-slate-400 lg:table-cell">{rel.description}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </Card>
      <Card padded={false} title="Controlled vocabularies" subtitle="Values accepted by the forms and validated by the API">
        <div className="grid grid-cols-1 gap-4 p-4 md:grid-cols-2">
          {Object.entries(VOCABULARY_LABELS).map(([key, label]) => (
            <div key={key}>
              <p className="label">{label}</p>
              <div className="flex flex-wrap gap-1.5">{(schema.vocabularies[key] || []).map((value) => <Badge key={value}>{value}</Badge>)}</div>
            </div>
          ))}
        </div>
      </Card>
    </div>
  )
}

function DatabasePanel({ schema, engines, health, onRetry }) {
  return (
    <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
      <Card title="Neo4j connection" subtitle="Configured through environment variables (.env)" actions={<button type="button" className="btn-secondary" onClick={onRetry}><Activity className="h-4 w-4" />Re-check</button>}>
        {!schema && <Spinner label="Checking…" />}
        {schema && (
          <dl className="grid grid-cols-1 gap-y-2 text-sm">
            <div className="flex justify-between border-b border-charcoal-600/40 py-1.5"><dt className="text-slate-400">Status</dt><dd className="text-emerald-300">{health?.status === 'ok' ? 'Connected' : 'Unknown'}</dd></div>
            <div className="flex justify-between border-b border-charcoal-600/40 py-1.5"><dt className="text-slate-400">Bolt URI</dt><dd className="font-mono text-xs text-slate-100">{schema.database.uri}</dd></div>
            <div className="flex justify-between border-b border-charcoal-600/40 py-1.5"><dt className="text-slate-400">Database</dt><dd className="font-mono text-xs text-slate-100">{schema.database.name}</dd></div>
            <div className="flex justify-between border-b border-charcoal-600/40 py-1.5"><dt className="text-slate-400">Entity nodes</dt><dd className="tabular-nums text-slate-100">{schema.database.entities}</dd></div>
            <div className="flex justify-between py-1.5"><dt className="text-slate-400">Relationships</dt><dd className="tabular-nums text-slate-100">{schema.database.relationships}</dd></div>
          </dl>
        )}
        <p className="mt-3 flex gap-2 text-xs text-slate-400"><Database className="h-4 w-4 shrink-0 text-accent-soft" />Constraints guarantee unique ids per label; indexes speed up name, alias and status lookups (see database/schema.cypher).</p>
      </Card>
      <Card title="Analytics engine" subtitle="Graph algorithms run inside Neo4j when the GDS plugin is present">
        {!engines && <Spinner label="Checking…" />}
        {engines && (
          <dl className="grid grid-cols-1 gap-y-2 text-sm">
            <div className="flex justify-between border-b border-charcoal-600/40 py-1.5"><dt className="text-slate-400">Configured (ANALYTICS_ENGINE)</dt><dd className="font-mono text-xs text-slate-100">{engines.configured}</dd></div>
            <div className="flex justify-between border-b border-charcoal-600/40 py-1.5"><dt className="text-slate-400">Active engine</dt><dd><Badge color={engines.active === 'gds' ? 'bg-emerald-500/15 text-emerald-300 border-emerald-500/30' : undefined}>{engines.active === 'gds' ? 'Neo4j GDS' : 'NetworkX'}</Badge></dd></div>
            <div className="flex justify-between border-b border-charcoal-600/40 py-1.5"><dt className="text-slate-400">GDS plugin</dt><dd className="text-slate-100">{engines.gds_available ? `Installed (${engines.gds_version})` : 'Not installed'}</dd></div>
          </dl>
        )}
        {engines?.note && <p className="mt-3 text-xs text-amber-200/90">{engines.note}</p>}
        <p className="mt-3 text-xs text-slate-400">NetworkX (Python) always works and produces the same metrics; GDS runs degree, betweenness, PageRank and Louvain inside the database for larger graphs.</p>
      </Card>
      <Card className="lg:col-span-2" title="Role model" subtitle="Server-side authorization">
        <div className="grid grid-cols-1 gap-3 md:grid-cols-3">
          {ROLE_OPTIONS.map((role) => (
            <div key={role.value} className="rounded-lg border border-charcoal-600/60 bg-charcoal-800/60 p-3">
              <p className="text-sm font-semibold capitalize text-white">{role.value}</p>
              <p className="mt-1 text-xs leading-relaxed text-slate-400">{role.label.split('—')[1]}</p>
            </div>
          ))}
        </div>
        <Disclaimer className="mt-3" text={schema?.disclaimer || 'Metrics describe the structure of the data; they are not proof of criminal activity.'} />
      </Card>
    </div>
  )
}

function PreferencesPanel() {
  const [prefs, setPrefs] = useState(loadPrefs)
  const update = (patch) => setPrefs(savePrefs(patch))
  const Toggle = ({ field, label, hint }) => (
    <label className="flex cursor-pointer items-start gap-3 rounded-lg border border-charcoal-600/60 bg-charcoal-800/60 px-3 py-2.5">
      <input type="checkbox" className="mt-0.5 accent-accent" checked={prefs[field]} onChange={(e) => update({ [field]: e.target.checked })} />
      <span><span className="block text-sm text-slate-100">{label}</span><span className="block text-xs text-slate-400">{hint}</span></span>
    </label>
  )
  return (
    <Card title="Display preferences" subtitle="Stored in this browser only (localStorage); they affect the Relationship Explorer" actions={<button type="button" className="btn-secondary" onClick={() => setPrefs(savePrefs(DEFAULT_PREFS))}><SlidersHorizontal className="h-4 w-4" />Reset</button>}>
      <div className="space-y-2">
        <div>
          <p className="label">Default layout</p>
          <select className="input max-w-xs" value={prefs.layout} onChange={(e) => update({ layout: e.target.value })}>
            <option value="cose">Force-directed</option>
            <option value="breadthfirst">Hierarchy</option>
            <option value="concentric">Concentric</option>
            <option value="circle">Circle</option>
            <option value="grid">Grid</option>
          </select>
        </div>
        <Toggle field="edgeLabels" label="Show link labels" hint="Print the relationship type on every link in the explorer." />
        <Toggle field="dimUnrelated" hint="Fade nodes that are not directly linked to the selected node." label="Dim unrelated nodes" />
        <Toggle field="autoLayout" hint="Re-run the layout when nodes are added; off keeps the current positions." label="Automatic layout" />
      </div>
    </Card>
  )
}

const EMPTY_USER = { username: '', full_name: '', password: '', role: 'viewer' }

function UsersPanel({ toast, currentUser }) {
  const [users, setUsers] = useState([])
  const [loading, setLoading] = useState(true)
  const [form, setForm] = useState(EMPTY_USER)
  const [editing, setEditing] = useState(null) // { username, full_name, role, is_active, password }
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')

  const load = useCallback(() => {
    api.get('/users').then(setUsers).catch((err) => toast(err.message, 'error')).finally(() => setLoading(false))
  }, []) // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { load() }, [load])

  const create = async (event) => {
    event.preventDefault()
    setSaving(true); setError('')
    try {
      await api.post('/users', form)
      toast(`User ${form.username} created.`)
      setForm(EMPTY_USER)
      load()
    } catch (err) {
      setError(err.message)
    } finally { setSaving(false) }
  }
  const saveEdit = async () => {
    setSaving(true); setError('')
    try {
      const patch = { full_name: editing.full_name, role: editing.role, is_active: editing.is_active }
      if (editing.password) patch.password = editing.password
      await api.patch(`/users/${editing.username}`, patch)
      toast(`User ${editing.username} updated.`)
      setEditing(null)
      load()
    } catch (err) { setError(err.message) } finally { setSaving(false) }
  }
  const deactivate = async (username) => {
    if (!window.confirm(`Deactivate ${username}? They will no longer be able to sign in.`)) return
    try {
      await api.del(`/users/${username}`)
      toast(`${username} deactivated.`)
      load()
    } catch (err) { toast(err.message, 'error') }
  }

  return (
    <div className="grid grid-cols-1 gap-4 xl:grid-cols-[360px_minmax(0,1fr)]">
      <Card padded={false} title="Create user" subtitle="New accounts start with the role you choose">
        <form onSubmit={create} className="space-y-3 p-4">
          <Field label="Username"><input className="input" value={form.username} onChange={(e) => setForm({ ...form, username: e.target.value })} required minLength={3} pattern="[A-Za-z0-9_.-]+" /></Field>
          <Field label="Full name"><input className="input" value={form.full_name} onChange={(e) => setForm({ ...form, full_name: e.target.value })} required /></Field>
          <Field label="Temporary password" hint="At least 8 characters; ask the user to change it after the first login"><input type="password" className="input" autoComplete="new-password" value={form.password} onChange={(e) => setForm({ ...form, password: e.target.value })} required minLength={8} /></Field>
          <Field label="Role">
            <select className="input" value={form.role} onChange={(e) => setForm({ ...form, role: e.target.value })}>
              {ROLE_OPTIONS.map((role) => <option key={role.value} value={role.value}>{role.label}</option>)}
            </select>
          </Field>
          {error && <ErrorState message={error} />}
          <button type="submit" className="btn-primary w-full" disabled={saving}>{saving ? 'Saving…' : 'Create user'}</button>
        </form>
      </Card>
      <Card padded={false} title="Accounts" subtitle={`${users.length} user accounts`} actions={<button type="button" className="btn-ghost" onClick={load}><Users className="h-4 w-4" /></button>}>
        {loading && <Spinner label="Loading users…" />}
        {!loading && users.length === 0 && <EmptyState title="No users" />}
        {users.length > 0 && (
          <table className="w-full">
            <thead><tr className="bg-charcoal-800/80"><th className="table-th">Username</th><th className="table-th">Full name</th><th className="table-th">Role</th><th className="table-th">Status</th><th className="table-th text-right">Actions</th></tr></thead>
            <tbody>
              {users.map((row) => (
                <tr key={row.username} className="table-row">
                  <td className="table-td font-mono text-xs text-slate-100">{row.username}{row.username === currentUser && <span className="ml-2 text-[11px] text-slate-500">(you)</span>}</td>
                  <td className="table-td">{row.full_name}</td>
                  <td className="table-td"><Badge>{row.role}</Badge></td>
                  <td className="table-td">{row.is_active ? <span className="text-emerald-300">Active</span> : <span className="text-slate-500">Inactive</span>}</td>
                  <td className="table-td text-right">
                    <button type="button" className="btn-ghost" onClick={() => { setEditing({ ...row, password: '' }); setError('') }}>Edit</button>
                    <button type="button" className="btn-ghost text-red-300 disabled:opacity-40" disabled={row.username === currentUser || !row.is_active} onClick={() => deactivate(row.username)}>Deactivate</button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </Card>
      <Modal open={!!editing} onClose={() => setEditing(null)} title={`Edit ${editing?.username || ''}`} subtitle="Leave the password empty to keep the current one"
        footer={<><button type="button" className="btn-secondary" onClick={() => setEditing(null)}>Cancel</button><button type="button" className="btn-primary" onClick={saveEdit} disabled={saving}>{saving ? 'Saving…' : 'Save'}</button></>}>
        {editing && (
          <div className="space-y-3">
            <Field label="Full name"><input className="input" value={editing.full_name} onChange={(e) => setEditing({ ...editing, full_name: e.target.value })} /></Field>
            <Field label="Role">
              <select className="input" value={editing.role} onChange={(e) => setEditing({ ...editing, role: e.target.value })}>
                {ROLE_OPTIONS.map((role) => <option key={role.value} value={role.value}>{role.label}</option>)}
              </select>
            </Field>
            <label className="flex items-center gap-2 text-sm text-slate-200"><input type="checkbox" className="accent-accent" checked={editing.is_active} onChange={(e) => setEditing({ ...editing, is_active: e.target.checked })} />Account active</label>
            <Field label="New password" hint="At least 8 characters"><input type="password" className="input" autoComplete="new-password" value={editing.password} onChange={(e) => setEditing({ ...editing, password: e.target.value })} minLength={8} /></Field>
            {error && <ErrorState message={error} />}
          </div>
        )}
      </Modal>
    </div>
  )
}

const PAGE_SIZE = 25

function AuditPanel() {
  const [items, setItems] = useState([])
  const [total, setTotal] = useState(0)
  const [page, setPage] = useState(1)
  const [action, setAction] = useState('')
  const [username, setUsername] = useState('')
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')

  useEffect(() => {
    setLoading(true)
    api.get('/audit', { page, page_size: PAGE_SIZE, action: action || undefined, username: username || undefined })
      .then((data) => { setItems(data.items); setTotal(data.total) })
      .catch((err) => setError(err.message))
      .finally(() => setLoading(false))
  }, [page, action, username])

  const pages = Math.max(1, Math.ceil(total / PAGE_SIZE))
  return (
    <Card padded={false} title="Audit log" subtitle="Logins, record changes, relationship edits, report generation and access to sensitive records">
      <div className="flex flex-wrap gap-2 border-b border-charcoal-600/60 p-3">
        <input className="input max-w-[220px]" placeholder="Filter by username…" value={username} onChange={(e) => { setUsername(e.target.value); setPage(1) }} />
        <input className="input max-w-[220px]" placeholder="Filter by action (e.g. login.failed)…" value={action} onChange={(e) => { setAction(e.target.value); setPage(1) }} />
        <span className="self-center text-xs text-slate-400">{total} entries</span>
      </div>
      {error && <ErrorState message={error} />}
      {loading && <Spinner label="Loading audit log…" />}
      {!loading && items.length === 0 && <EmptyState title="No audit entries match the filters." />}
      {items.length > 0 && (
        <table className="w-full">
          <thead><tr className="bg-charcoal-800/80"><th className="table-th">Time (UTC)</th><th className="table-th">User</th><th className="table-th">Action</th><th className="table-th">Target</th><th className="table-th hidden md:table-cell">Details</th></tr></thead>
          <tbody>
            {items.map((entry) => (
              <tr key={entry.id} className="table-row">
                <td className="table-td text-xs tabular-nums text-slate-300">{formatDateTime(entry.timestamp)}</td>
                <td className="table-td font-mono text-xs">{entry.username}</td>
                <td className="table-td"><Badge color={entry.action.endsWith('failed') || entry.action === 'sensitive.view' ? 'bg-amber-500/15 text-amber-300 border-amber-500/30' : undefined}>{entry.action}</Badge></td>
                <td className="table-td text-xs text-slate-300">{entry.target_type ? `${titleCase(entry.target_type)} ${entry.target_id}` : '—'}</td>
                <td className="table-td hidden text-xs text-slate-400 md:table-cell">{entry.details || '—'}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
      <div className="flex items-center justify-between border-t border-charcoal-600/60 px-4 py-3 text-xs text-slate-400">
        <button type="button" className="btn-secondary" disabled={page <= 1} onClick={() => setPage(page - 1)}>Previous</button>
        <span>Page {page} of {pages}</span>
        <button type="button" className="btn-secondary" disabled={page >= pages} onClick={() => setPage(page + 1)}>Next</button>
      </div>
    </Card>
  )
}
