import { Link } from 'react-router-dom'
import { Compass } from 'lucide-react'

export default function NotFound() {
  return (
    <div className="flex flex-col items-center justify-center py-24 text-center">
      <Compass className="mb-4 h-10 w-10 text-slate-500" />
      <h2 className="text-xl font-semibold text-white">Page not found</h2>
      <p className="mt-1 text-sm text-slate-400">The page you requested does not exist.</p>
      <Link to="/" className="btn-primary mt-4">Back to dashboard</Link>
    </div>
  )
}
