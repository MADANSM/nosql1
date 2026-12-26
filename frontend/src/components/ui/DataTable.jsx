import { ChevronLeft, ChevronRight } from 'lucide-react'

/** Generic data table with paging. columns: [{ key, header, render(row), className, hideSm }] */
export default function DataTable({ columns, rows, loading, onRowClick, emptyTitle = 'No records found', page, pageSize, total, onPageChange, rowClassName }) {
  return (
    <div className="overflow-x-auto">
      <table className="w-full min-w-[640px] border-collapse">
        <thead>
          <tr className="bg-charcoal-800/80">
            {columns.map((column) => (
              <th key={column.key} className={`table-th ${column.hideSm ? 'hidden md:table-cell' : ''} ${column.className || ''}`}>
                {column.header}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((row, index) => (
            <tr
              key={row.id || index}
              onClick={() => onRowClick?.(row)}
              className={`table-row ${onRowClick ? 'cursor-pointer' : ''} ${rowClassName ? rowClassName(row) : ''}`}
            >
              {columns.map((column) => (
                <td key={column.key} className={`table-td align-middle ${column.hideSm ? 'hidden md:table-cell' : ''} ${column.className || ''}`}>
                  {column.render ? column.render(row) : row[column.key]}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
      {!loading && rows.length === 0 && (
        <p className="px-4 py-12 text-center text-sm text-slate-500">{emptyTitle}</p>
      )}
      {loading && (
        <p className="px-4 py-12 text-center text-sm text-slate-500">Loading records…</p>
      )}
      {total > pageSize && (
        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-charcoal-600/60 px-3 py-2 text-xs text-slate-400">
          <span>
            Page {page} · {total} record{total === 1 ? '' : 's'}
          </span>
          <div className="flex items-center gap-1">
            <button type="button" className="btn-ghost h-8 w-8 p-0" disabled={page <= 1} onClick={() => onPageChange(page - 1)} aria-label="Previous page">
              <ChevronLeft className="h-4 w-4" />
            </button>
            <button type="button" className="btn-ghost h-8 w-8 p-0" disabled={page * pageSize >= total} onClick={() => onPageChange(page + 1)} aria-label="Next page">
              <ChevronRight className="h-4 w-4" />
            </button>
          </div>
        </div>
      )}
    </div>
  )
}
