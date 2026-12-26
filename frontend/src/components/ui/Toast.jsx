import { createContext, useCallback, useContext, useState } from 'react'
import { CheckCircle2, Info, XCircle } from 'lucide-react'

const ToastContext = createContext(null)

export function ToastProvider({ children }) {
  const [toasts, setToasts] = useState([])

  const push = useCallback((message, kind = 'success') => {
    const id = Date.now() + Math.random()
    setToasts((list) => [...list, { id, message, kind }])
    setTimeout(() => setToasts((list) => list.filter((t) => t.id !== id)), 4200)
  }, [])

  return (
    <ToastContext.Provider value={push}>
      {children}
      <div className="pointer-events-none fixed bottom-4 right-4 z-[100] flex w-80 flex-col gap-2">
        {toasts.map((toast) => (
          <div
            key={toast.id}
            className="animate-fade-in pointer-events-auto flex items-start gap-2 rounded-lg border border-charcoal-500 bg-charcoal-800 px-3 py-2.5 text-sm shadow-card"
          >
            {toast.kind === 'success' && <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-400" />}
            {toast.kind === 'error' && <XCircle className="mt-0.5 h-4 w-4 shrink-0 text-red-400" />}
            {toast.kind === 'info' && <Info className="mt-0.5 h-4 w-4 shrink-0 text-accent-soft" />}
            <span className="text-slate-100">{toast.message}</span>
          </div>
        ))}
      </div>
    </ToastContext.Provider>
  )
}

export function useToast() {
  return useContext(ToastContext)
}
