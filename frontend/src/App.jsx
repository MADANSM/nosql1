import { Navigate, Route, Routes, useLocation } from 'react-router-dom'
import { useAuth } from './context/AuthContext.jsx'
import AppShell from './components/layout/AppShell.jsx'
import Login from './pages/Login.jsx'
import Dashboard from './pages/Dashboard.jsx'
import EntityList from './pages/EntityList.jsx'
import EntityDetail from './pages/EntityDetail.jsx'
import NetworkAnalysis from './pages/NetworkAnalysis.jsx'
import RelationshipExplorer from './pages/RelationshipExplorer.jsx'
import Incidents from './pages/Incidents.jsx'
import Reports from './pages/Reports.jsx'
import Settings from './pages/Settings.jsx'
import NotFound from './pages/NotFound.jsx'

function RequireAuth({ children }) {
  const { user, loading } = useAuth()
  const location = useLocation()
  if (loading) {
    return (
      <div className="flex h-screen items-center justify-center">
        <div className="h-10 w-10 animate-spin rounded-full border-2 border-charcoal-500 border-t-accent" />
      </div>
    )
  }
  if (!user) return <Navigate to="/login" replace state={{ from: location.pathname }} />
  return children
}

export default function App() {
  return (
    <Routes>
      <Route path="/login" element={<Login />} />
      <Route
        element={
          <RequireAuth>
            <AppShell />
          </RequireAuth>
        }
      >
        <Route path="/" element={<Dashboard />} />
        <Route path="/profiles" element={<EntityList label="Person" />} />
        <Route path="/organizations" element={<EntityList label="Organization" />} />
        <Route path="/locations" element={<EntityList label="Location" />} />
        <Route path="/vehicles" element={<EntityList label="Vehicle" />} />
        <Route path="/phone-numbers" element={<EntityList label="PhoneNumber" />} />
        <Route path="/evidence" element={<EntityList label="Evidence" />} />
        <Route path="/incidents" element={<Incidents />} />
        <Route path="/network" element={<NetworkAnalysis />} />
        <Route path="/explorer" element={<RelationshipExplorer />} />
        <Route path="/reports" element={<Reports />} />
        <Route path="/settings" element={<Settings />} />
        <Route path="/entities/:id" element={<EntityDetail />} />
        <Route path="*" element={<NotFound />} />
      </Route>
    </Routes>
  )
}
