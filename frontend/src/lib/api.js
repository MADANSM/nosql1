/* Thin fetch wrapper around the FastAPI backend.
 * - adds the bearer token
 * - turns the backend's {detail: {code, message}} errors into ApiError
 * - broadcasts 'cna:unauthorized' so the AuthContext can sign the user out
 */
const TOKEN_KEY = 'crime-network.token'

export function getToken() {
  return localStorage.getItem(TOKEN_KEY)
}

export function setToken(token) {
  if (token) localStorage.setItem(TOKEN_KEY, token)
  else localStorage.removeItem(TOKEN_KEY)
}

export class ApiError extends Error {
  constructor(message, status, code, errors) {
    super(message)
    this.status = status
    this.code = code
    this.errors = errors
  }
}

function buildUrl(path, params) {
  const url = new URL(`/api${path}`, window.location.origin)
  if (params) {
    Object.entries(params).forEach(([key, value]) => {
      if (value !== undefined && value !== null && value !== '') url.searchParams.set(key, value)
    })
  }
  return url.toString()
}

async function request(path, { method = 'GET', body, params, raw = false } = {}) {
  const headers = { Accept: raw ? '*/*' : 'application/json' }
  const token = getToken()
  if (token) headers.Authorization = `Bearer ${token}`
  if (body !== undefined) headers['Content-Type'] = 'application/json'

  const response = await fetch(buildUrl(path, params), {
    method,
    headers,
    body: body !== undefined ? JSON.stringify(body) : undefined,
  })

  if (response.status === 401 && !path.startsWith('/auth/login')) {
    window.dispatchEvent(new Event('cna:unauthorized'))
  }

  if (!response.ok) {
    let message = `${response.status} ${response.statusText}`
    let code = 'error'
    let errors
    try {
      const data = await response.json()
      const detail = typeof data.detail === 'string' ? { message: data.detail } : data.detail
      message = detail?.message || message
      code = detail?.code || code
      errors = detail?.errors
    } catch {
      /* non-JSON error body: keep the status text */
    }
    throw new ApiError(message, response.status, code, errors)
  }
  return raw ? response.blob() : response.json()
}

export const api = {
  get: (path, params) => request(path, { params }),
  post: (path, body) => request(path, { method: 'POST', body }),
  patch: (path, body) => request(path, { method: 'PATCH', body }),
  del: (path, params) => request(path, { method: 'DELETE', params }),
  download: (path, body) => request(path, { method: 'POST', body, raw: true }),
  downloadGet: (path, params) => request(path, { params, raw: true }),
}
