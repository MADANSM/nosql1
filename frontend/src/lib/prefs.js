/* Per-browser display preferences (not security settings) kept in localStorage. */
const KEY = 'crime-network.prefs'

export const DEFAULT_PREFS = {
  layout: 'cose',
  edgeLabels: false,
  dimUnrelated: true,
  autoLayout: true,
}

export function loadPrefs() {
  try {
    return { ...DEFAULT_PREFS, ...JSON.parse(localStorage.getItem(KEY) || '{}') }
  } catch {
    return { ...DEFAULT_PREFS }
  }
}

export function savePrefs(patch) {
  const next = { ...loadPrefs(), ...patch }
  localStorage.setItem(KEY, JSON.stringify(next))
  return next
}
