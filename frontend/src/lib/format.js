/* Shared formatting helpers and static schema knowledge for the UI. */

export const ENTITY_META = {
  Person: { color: '#3b82f6', plural: 'persons', title: 'Person' },
  Organization: { color: '#a855f7', plural: 'organizations', title: 'Organization' },
  Incident: { color: '#ef4444', plural: 'incidents', title: 'Incident' },
  Location: { color: '#22c55e', plural: 'locations', title: 'Location' },
  Vehicle: { color: '#f59e0b', plural: 'vehicles', title: 'Vehicle' },
  PhoneNumber: { color: '#06b6d4', plural: 'phone-numbers', title: 'Phone Number' },
  Evidence: { color: '#f472b6', plural: 'evidence', title: 'Evidence' },
}

export const REL_TYPES = [
  'KNOWS', 'MEMBER_OF', 'ASSOCIATED_WITH', 'INVOLVED_IN',
  'LOCATED_AT', 'USED_VEHICLE', 'CONNECTED_TO', 'LINKED_TO_EVIDENCE',
]

export const REL_SHORT = {
  KNOWS: 'knows',
  MEMBER_OF: 'member of',
  ASSOCIATED_WITH: 'associated with',
  INVOLVED_IN: 'involved in',
  LOCATED_AT: 'located at',
  USED_VEHICLE: 'used vehicle',
  CONNECTED_TO: 'connected to',
  LINKED_TO_EVIDENCE: 'linked to evidence',
}

export const STATUS_COLORS = {
  under_investigation: 'bg-amber-500/15 text-amber-300 border-amber-500/30',
  person_of_interest: 'bg-orange-500/15 text-orange-300 border-orange-500/30',
  witness: 'bg-sky-500/15 text-sky-300 border-sky-500/30',
  cleared: 'bg-emerald-500/15 text-emerald-300 border-emerald-500/30',
  cold_case: 'bg-slate-500/15 text-slate-300 border-slate-500/30',
  open: 'bg-red-500/15 text-red-300 border-red-500/30',
  closed: 'bg-emerald-500/15 text-emerald-300 border-emerald-500/30',
  active: 'bg-emerald-500/15 text-emerald-300 border-emerald-500/30',
  dormant: 'bg-slate-500/15 text-slate-300 border-slate-500/30',
  dismantled: 'bg-slate-600/20 text-slate-400 border-slate-600/40',
  sensitive: 'bg-rose-500/15 text-rose-300 border-rose-500/30',
  standard: 'bg-charcoal-600/40 text-slate-300 border-charcoal-500/60',
  in_custody: 'bg-sky-500/15 text-sky-300 border-sky-500/30',
  under_analysis: 'bg-amber-500/15 text-amber-300 border-amber-500/30',
  released: 'bg-slate-500/15 text-slate-300 border-slate-500/30',
  archived: 'bg-slate-600/20 text-slate-400 border-slate-600/40',
  strong: 'bg-emerald-500/15 text-emerald-300 border-emerald-500/30',
  moderate: 'bg-amber-500/15 text-amber-300 border-amber-500/30',
  weak: 'bg-slate-500/15 text-slate-300 border-slate-500/30',
}

export function titleCase(value) {
  return String(value ?? '').replace(/_/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase())
}

export function formatDate(value) {
  if (!value) return '—'
  const text = String(value)
  return text.length >= 10 ? text.slice(0, 10) : text
}

export function formatDateTime(value) {
  if (!value) return '—'
  return String(value).replace('T', ' ').slice(0, 16)
}

export function formatNumber(value, digits = 0) {
  if (value === null || value === undefined || Number.isNaN(Number(value))) return '—'
  return Number(value).toLocaleString('en-US', { maximumFractionDigits: digits, minimumFractionDigits: 0 })
}

export function displayName(entity) {
  if (!entity) return ''
  return entity.name || entity.properties?.name || entity.properties?.title || entity.id
}

export function downloadBlob(blob, filename) {
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = filename
  document.body.appendChild(a)
  a.click()
  a.remove()
  setTimeout(() => URL.revokeObjectURL(url), 2000)
}

export function safeFilename(text) {
  return String(text || 'report').replace(/[^a-zA-Z0-9-_]+/g, '_').slice(0, 60)
}
