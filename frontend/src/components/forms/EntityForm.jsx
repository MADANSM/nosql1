import { useState } from 'react'
import { api } from '../../lib/api.js'
import { Field } from '../ui/Primitives.jsx'
import EntityPicker from './EntityPicker.jsx'

/* Field definitions per entity type: the same generic form renders every record type. */
export const FORM_SCHEMAS = {
  Person: {
    path: 'persons',
    idHint: 'P-### (auto)',
    fields: [
      { key: 'name', label: 'Full name', type: 'text', required: true },
      { key: 'aliases', label: 'Aliases / pseudonyms', type: 'tags', hint: 'Press Enter to add each alias.' },
      { key: 'age', label: 'Age', type: 'number', min: 0, max: 130, half: true },
      { key: 'status', label: 'Investigation status', type: 'select', options: ['under_investigation', 'person_of_interest', 'witness', 'cleared'], half: true },
      { key: 'sensitivity', label: 'Sensitivity', type: 'select', options: ['standard', 'sensitive'], half: true, hint: 'Sensitive records are hidden from viewers.' },
      { key: 'notes', label: 'Notes', type: 'textarea' },
      { key: 'location_id', label: 'Known location', type: 'entity', target: 'Location', createOnly: true, half: true },
      { key: 'organization_id', label: 'Member of organization', type: 'entity', target: 'Organization', createOnly: true, half: true },
      { key: 'organization_role', label: 'Role in that organization', type: 'text', createOnly: true, half: true },
    ],
  },
  Organization: {
    path: 'organizations',
    idHint: 'ORG-## (auto)',
    fields: [
      { key: 'name', label: 'Name', type: 'text', required: true },
      { key: 'org_type', label: 'Type', type: 'select', options: ['criminal_network', 'street_crew', 'front_company', 'fraud_ring', 'burglary_crew', 'community_organization', 'other'], half: true },
      { key: 'status', label: 'Status', type: 'select', options: ['active', 'dormant', 'dismantled'], half: true },
      { key: 'notes', label: 'Notes', type: 'textarea' },
      { key: 'location_id', label: 'Based at location', type: 'entity', target: 'Location', createOnly: true },
    ],
  },
  Location: {
    path: 'locations',
    idHint: 'LOC-## (auto)',
    fields: [
      { key: 'name', label: 'Name', type: 'text', required: true },
      { key: 'address', label: 'Address', type: 'text' },
      { key: 'district', label: 'District', type: 'text', required: true, half: true },
      { key: 'location_type', label: 'Type', type: 'select', options: ['residence', 'warehouse', 'port', 'public_market', 'office_park', 'shopping_arcade', 'shop', 'transit_station', 'pier', 'sports_facility', 'community_center', 'road_checkpoint', 'office', 'apartment_block', 'other'], half: true },
      { key: 'lat', label: 'Latitude', type: 'number', step: 'any', half: true },
      { key: 'lng', label: 'Longitude', type: 'number', step: 'any', half: true },
    ],
  },
  Vehicle: {
    path: 'vehicles',
    idHint: 'VEH-### (auto)',
    fields: [
      { key: 'plate', label: 'Plate', type: 'text', required: true, half: true },
      { key: 'vehicle_type', label: 'Type', type: 'text', half: true, placeholder: 'car, truck, van…' },
      { key: 'make', label: 'Make', type: 'text', half: true },
      { key: 'model', label: 'Model', type: 'text', half: true },
      { key: 'year', label: 'Year', type: 'number', min: 1900, max: 2100, half: true },
      { key: 'color', label: 'Color', type: 'text', half: true },
    ],
  },
  PhoneNumber: {
    path: 'phone-numbers',
    idHint: 'PH-### (auto)',
    fields: [
      { key: 'number', label: 'Number', type: 'text', required: true, half: true, placeholder: '+1-555-01xx (fictional range)' },
      { key: 'phone_type', label: 'Type', type: 'text', half: true, placeholder: 'mobile, landline, burner…' },
      { key: 'carrier', label: 'Carrier', type: 'text' },
    ],
  },
  Evidence: {
    path: 'evidence',
    idHint: 'EV-### (auto)',
    fields: [
      { key: 'evidence_type', label: 'Evidence type', type: 'text', required: true, half: true, placeholder: 'document, device, cctv…' },
      { key: 'status', label: 'Status', type: 'select', options: ['in_custody', 'under_analysis', 'released', 'archived'], half: true },
      { key: 'description', label: 'Description', type: 'textarea', required: true },
      { key: 'collected_on', label: 'Collected on', type: 'date', half: true },
      { key: 'incident_id', label: 'Linked incident', type: 'entity', target: 'Incident', createOnly: true, half: true },
    ],
  },
  Incident: {
    path: 'incidents',
    idHint: 'INC-YYYY-### (auto)',
    fields: [
      { key: 'title', label: 'Title', type: 'text', required: true },
      { key: 'category', label: 'Category', type: 'select', required: true, options: ['Smuggling', 'Drug Distribution', 'Fraud', 'Burglary', 'Assault', 'Forgery', 'Money Laundering', 'Handling Stolen Property', 'Other'], half: true },
      { key: 'date', label: 'Date', type: 'date', required: true, half: true },
      { key: 'status', label: 'Status', type: 'select', options: ['open', 'under_investigation', 'closed'], half: true },
      { key: 'sensitivity', label: 'Sensitivity', type: 'select', options: ['standard', 'sensitive'], half: true },
      { key: 'description', label: 'Description', type: 'textarea' },
      { key: 'notes', label: 'Notes', type: 'textarea' },
      { key: 'location_id', label: 'Location', type: 'entity', target: 'Location', createOnly: true },
    ],
  },
}

function TagsInput({ value, onChange, placeholder }) {
  const [draft, setDraft] = useState('')
  const tags = Array.isArray(value) ? value : []
  const add = () => {
    const text = draft.trim()
    if (!text || tags.includes(text)) return setDraft('')
    onChange([...tags, text])
    setDraft('')
  }
  return (
    <div className="flex flex-wrap items-center gap-1.5 rounded-lg border border-charcoal-600 bg-charcoal-800 px-2 py-1.5 focus-within:border-accent focus-within:ring-2 focus-within:ring-accent/30">
      {tags.map((tag) => (
        <span key={tag} className="badge bg-accent/15 text-accent-soft border-accent/30">
          {tag}
          <button type="button" className="ml-1 text-accent-soft/70 hover:text-white" onClick={() => onChange(tags.filter((t) => t !== tag))} aria-label={`Remove ${tag}`}>×</button>
        </span>
      ))}
      <input
        value={draft}
        onChange={(event) => setDraft(event.target.value)}
        onKeyDown={(event) => {
          if (event.key === 'Enter' || event.key === ',') {
            event.preventDefault()
            add()
          }
          if (event.key === 'Backspace' && !draft && tags.length) onChange(tags.slice(0, -1))
        }}
        onBlur={add}
        placeholder={tags.length ? '' : placeholder}
        className="min-w-[120px] flex-1 bg-transparent text-sm text-slate-100 placeholder-slate-500 outline-none"
      />
    </div>
  )
}

export default function EntityForm({ label, initial, onSubmit, onCancel, submitting }) {
  const schema = FORM_SCHEMAS[label]
  const isEdit = Boolean(initial)
  const [form, setForm] = useState(() => {
    const start = {}
    schema.fields.forEach((field) => {
      if (field.createOnly && isEdit) return
      if (field.type === 'entity') {
        start[field.key] = null
      } else {
        start[field.key] = initial?.properties?.[field.key] ?? (field.type === 'tags' ? [] : field.type === 'number' ? '' : '')
      }
    })
    if (isEdit && initial?.properties?.organization_role) delete start.organization_role
    return start
  })
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)

  const set = (key, value) => setForm((f) => ({ ...f, [key]: value }))

  const submit = async (event) => {
    event.preventDefault()
    setError('')
    // minimal client-side check; the API validates everything again
    for (const field of schema.fields) {
      if (field.createOnly && isEdit) continue
      const value = form[field.key]
      if (field.required && (value === '' || value === null || value === undefined || (Array.isArray(value) && !value.length))) {
        setError(`${field.label} is required.`)
        return
      }
    }
    const payload = {}
    schema.fields.forEach((field) => {
      if (field.createOnly && isEdit) return
      const value = form[field.key]
      if (field.type === 'entity') {
        if (value) payload[field.key] = value.id
      } else if (field.type === 'number') {
        payload[field.key] = value === '' || value === null ? null : Number(value)
      } else if (value !== '' || isEdit) {
        payload[field.key] = value
      }
    })
    setBusy(true)
    try {
      await onSubmit(payload)
    } catch (err) {
      setError(err.message || 'Could not save the record.')
    } finally {
      setBusy(false)
    }
  }

  return (
    <form onSubmit={submit} className="space-y-4">
      {error && <p className="rounded-lg border border-red-500/40 bg-red-500/10 px-3 py-2 text-sm text-red-200">{error}</p>}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
        {schema.fields
          .filter((field) => !(field.createOnly && isEdit))
          .map((field) => (
            <Field key={field.key} label={field.label} hint={field.hint} className={field.half ? '' : 'sm:col-span-2'}>
              {field.type === 'text' && (
                <input className="input" value={form[field.key] ?? ''} placeholder={field.placeholder} onChange={(e) => set(field.key, e.target.value)} />
              )}
              {field.type === 'number' && (
                <input className="input" type="number" step={field.step || 1} min={field.min} max={field.max} value={form[field.key] ?? ''} onChange={(e) => set(field.key, e.target.value)} />
              )}
              {field.type === 'date' && (
                <input className="input" type="date" value={form[field.key] ?? ''} onChange={(e) => set(field.key, e.target.value)} />
              )}
              {field.type === 'textarea' && (
                <textarea className="input min-h-[96px]" rows={3} value={form[field.key] ?? ''} onChange={(e) => set(field.key, e.target.value)} />
              )}
              {field.type === 'select' && (
                <select className="input" value={form[field.key] ?? ''} onChange={(e) => set(field.key, e.target.value)}>
                  <option value="">— select —</option>
                  {field.options.map((option) => (
                    <option key={option} value={option}>{option.replace(/_/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase())}</option>
                  ))}
                </select>
              )}
              {field.type === 'tags' && (
                <TagsInput value={form[field.key]} onChange={(tags) => set(field.key, tags)} placeholder={field.hint} />
              )}
              {field.type === 'entity' && (
                <EntityPicker label={field.target} value={form[field.key]} onChange={(value) => set(field.key, value)} />
              )}
            </Field>
          ))}
      </div>
      <div className="flex justify-end gap-2 border-t border-charcoal-600/60 pt-4">
        <button type="button" className="btn-secondary" onClick={onCancel}>Cancel</button>
        <button type="submit" className="btn-primary" disabled={busy || submitting}>
          {isEdit ? 'Save changes' : `Create ${schema.idHint ? label.toLowerCase() : 'record'}`}
        </button>
      </div>
    </form>
  )
}

export function emptyRecord(label) {
  return { id: '', label, name: '', properties: {}, degree: 0 }
}

export { api }
