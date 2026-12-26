import { useMemo, useState } from 'react'
import { Field } from '../ui/Primitives.jsx'
import EntityPicker from './EntityPicker.jsx'

const REL_TYPES = {
  KNOWS: { from: ['Person'], to: ['Person'], props: ['weight', 'since', 'notes'] },
  MEMBER_OF: { from: ['Person'], to: ['Organization'], props: ['role', 'since'] },
  ASSOCIATED_WITH: { from: ['Person', 'Organization'], to: ['Person', 'Organization'], props: ['role'] },
  INVOLVED_IN: { from: ['Person', 'Organization'], to: ['Incident'], props: ['role'] },
  LOCATED_AT: { from: ['Person', 'Organization', 'Incident', 'Evidence'], to: ['Location'], props: ['role'] },
  USED_VEHICLE: { from: ['Person', 'Organization'], to: ['Vehicle'], props: ['role'] },
  CONNECTED_TO: { from: ['Person'], to: ['PhoneNumber'], props: ['role', 'call_count', 'period'], phoneToPhone: true },
  LINKED_TO_EVIDENCE: { from: ['Person', 'Incident'], to: ['Evidence'], props: ['role'] },
}

export const REL_OPTIONS = Object.keys(REL_TYPES)

export function allowedTypes(source, target) {
  if (!source || !target) return REL_OPTIONS
  return REL_OPTIONS.filter((type) => {
    const rule = REL_TYPES[type]
    if (rule.phoneToPhone && source.label === 'PhoneNumber' && target.label === 'PhoneNumber') return true
    return rule.from.includes(source.label) && rule.to.includes(target.label)
  })
}

export default function RelationshipForm({ initialSource, onSubmit, onCancel }) {
  const [source, setSource] = useState(initialSource || null)
  const [target, setTarget] = useState(null)
  const [type, setType] = useState('')
  const [props, setProps] = useState({ weight: 5, since: '', role: '', notes: '', call_count: '', period: '' })
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const options = useMemo(() => allowedTypes(source, target), [source, target])

  const setProp = (key, value) => setProps((p) => ({ ...p, [key]: value }))

  const submit = async (event) => {
    event.preventDefault()
    setError('')
    if (!source || !target) return setError('Choose both entities.')
    if (!type) return setError('Choose a relationship type.')
    if (source.id === target.id) return setError('Choose two different entities.')
    const payload = { source_id: source.id, target_id: target.id, type }
    REL_TYPES[type].props.forEach((key) => {
      const value = props[key]
      if (value === '' || value === null) return
      payload[key] = key === 'weight' || key === 'since' || key === 'call_count' ? Number(value) : value
    })
    setBusy(true)
    try {
      await onSubmit(payload)
    } catch (err) {
      setError(err.message)
    } finally {
      setBusy(false)
    }
  }

  const fields = type ? REL_TYPES[type].props : []

  return (
    <form onSubmit={submit} className="space-y-4">
      {error && <p className="rounded-lg border border-red-500/40 bg-red-500/10 px-3 py-2 text-sm text-red-200">{error}</p>}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
        <Field label="From entity">
          <EntityPicker value={source} onChange={setSource} exclude={target?.id} />
        </Field>
        <Field label="To entity">
          <EntityPicker value={target} onChange={setTarget} exclude={source?.id} />
        </Field>
      </div>
      <Field label="Relationship type" hint={source && target ? 'Only types valid for these two entity types are listed.' : 'Pick both entities first.'}>
        <select className="input" value={type} onChange={(e) => setType(e.target.value)}>
          <option value="">— select —</option>
          {options.map((option) => (
            <option key={option} value={option}>{option.replace(/_/g, ' ').toLowerCase()}</option>
          ))}
        </select>
      </Field>
      {fields.length > 0 && (
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          {fields.map((key) => (
            <Field key={key} label={key.replace(/_/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase())} className={key === 'notes' ? 'sm:col-span-2' : ''}>
              {key === 'notes' ? (
                <textarea className="input" rows={2} value={props.notes} onChange={(e) => setProp('notes', e.target.value)} />
              ) : (
                <input
                  className="input"
                  type={key === 'weight' || key === 'since' || key === 'call_count' ? 'number' : 'text'}
                  min={key === 'weight' ? 1 : key === 'since' ? 1900 : key === 'call_count' ? 0 : undefined}
                  max={key === 'weight' ? 10 : key === 'since' ? 2100 : undefined}
                  value={props[key]}
                  placeholder={key === 'period' ? 'e.g. Mar–May 2025' : key === 'role' ? 'e.g. courier, leader, owner' : ''}
                  onChange={(e) => setProp(key, e.target.value)}
                />
              )}
            </Field>
          ))}
        </div>
      )}
      <div className="flex justify-end gap-2 border-t border-charcoal-600/60 pt-4">
        <button type="button" className="btn-secondary" onClick={onCancel}>Cancel</button>
        <button type="submit" className="btn-primary" disabled={busy}>Create relationship</button>
      </div>
    </form>
  )
}
