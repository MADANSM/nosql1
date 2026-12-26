import { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react'
import { api, getToken, setToken } from '../lib/api.js'

const AuthContext = createContext(null)

export function AuthProvider({ children }) {
  const [user, setUser] = useState(null)
  const [loading, setLoading] = useState(Boolean(getToken()))

  const logout = useCallback(() => {
    setToken(null)
    setUser(null)
  }, [])

  // Sign out automatically when the API rejects our token
  useEffect(() => {
    const handler = () => logout()
    window.addEventListener('cna:unauthorized', handler)
    return () => window.removeEventListener('cna:unauthorized', handler)
  }, [logout])

  // Restore the session on page load
  useEffect(() => {
    if (!getToken()) return
    api.get('/auth/me')
      .then(setUser)
      .catch(() => logout())
      .finally(() => setLoading(false))
  }, [logout])

  const login = useCallback(async (username, password) => {
    const data = await api.post('/auth/login', { username, password })
    setToken(data.access_token)
    setUser(data.user)
    return data.user
  }, [])

  const value = useMemo(() => ({
    user,
    loading,
    login,
    logout,
    canWrite: user?.role === 'admin' || user?.role === 'investigator',
    canAdmin: user?.role === 'admin',
    canViewSensitive: user?.role === 'admin' || user?.role === 'investigator',
  }), [user, loading, login, logout])

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>
}

export function useAuth() {
  const context = useContext(AuthContext)
  if (!context) throw new Error('useAuth must be used inside AuthProvider')
  return context
}
