import { useMemo, useState } from 'react';
import { ChevronUp, ChevronDown, ChevronsUpDown } from 'lucide-react';
import { SearchInput, Pagination, EmptyState, LoadingState, ErrorState } from './ui.jsx';

export default function DataTable({
  columns,
  data = [],
  loading,
  error,
  onRetry,
  searchValue,
  onSearchChange,
  searchPlaceholder = 'Search...',
  filters,
  actions,
  rowKey = (row) => row.id,
  emptyTitle = 'No records found',
  emptyMessage = 'Try adjusting your search or filters.',
  emptyAction,
  total,
  page,
  pageSize,
  onPageChange,
  sortable = true,
}) {
  const [sortKey, setSortKey] = useState('');
  const [sortDir, setSortDir] = useState('asc');

  const isServerPaged = typeof onPageChange === 'function' && typeof total === 'number';
  const rows = Array.isArray(data) ? data : [];

  const sorted = useMemo(() => {
    if (!sortable || !sortKey || isServerPaged) return rows;
    const col = columns.find((c) => (c.sortKey || c.key || c.accessor) === sortKey);
    if (!col) return rows;
    const getter = col.sortValue || col.accessor || ((r) => r[sortKey]);
    return [...rows].sort((a, b) => {
      const av = getter(a) ?? '';
      const bv = getter(b) ?? '';
      if (typeof av === 'number' && typeof bv === 'number') return sortDir === 'asc' ? av - bv : bv - av;
      return sortDir === 'asc'
        ? String(av).localeCompare(String(bv))
        : String(bv).localeCompare(String(av));
    });
  }, [rows, sortKey, sortDir, columns, sortable, isServerPaged]);

  const handleSort = (col) => {
    const key = col.sortKey || col.key || col.accessorKey;
    if (!key || col.sortable === false) return;
    if (sortKey === key) setSortDir((d) => (d === 'asc' ? 'desc' : 'asc'));
    else {
      setSortKey(key);
      setSortDir('asc');
    }
  };

  const displayRows = useMemo(() => {
    if (isServerPaged) return sorted;
    const p = page || 1;
    const ps = pageSize || 20;
    return sorted.slice((p - 1) * ps, p * ps);
  }, [sorted, isServerPaged, page, pageSize]);

  const effectiveTotal = isServerPaged ? total : rows.length;
  const effectivePage = page || 1;
  const effectivePageSize = pageSize || 20;

  return (
    <div className="rounded-2xl border border-slate-200/80 bg-white shadow-sm">
      {(onSearchChange || filters || actions) && (
        <div className="flex flex-col gap-3 border-b border-slate-100 p-4 sm:flex-row sm:items-center sm:justify-between sm:px-6">
          <div className="flex flex-1 flex-col gap-3 sm:flex-row sm:items-center">
            {onSearchChange && (
              <SearchInput
                value={searchValue || ''}
                onChange={onSearchChange}
                placeholder={searchPlaceholder}
                className="w-full sm:max-w-xs"
              />
            )}
            {filters && <div className="flex flex-wrap items-center gap-3">{filters}</div>}
          </div>
          {actions && <div className="flex items-center gap-3">{actions}</div>}
        </div>
      )}

      {loading ? (
        <LoadingState message="Loading records..." />
      ) : error ? (
        <ErrorState message={error} onRetry={onRetry} />
      ) : rows.length === 0 ? (
        <EmptyState title={emptyTitle} message={emptyMessage} action={emptyAction} />
      ) : (
        <>
          <div className="overflow-x-auto">
            <table className="min-w-full divide-y divide-slate-200">
              <thead className="bg-slate-50/80">
                <tr>
                  {columns.map((col) => {
                    const key = col.sortKey || col.key || col.accessorKey;
                    const canSort = sortable && col.sortable !== false && key;
                    const active = sortKey === key;
                    return (
                      <th
                        key={col.key || col.header}
                        className={`px-5 py-3.5 text-left text-xs font-semibold uppercase tracking-wider text-slate-500 ${col.className || ''}`}
                      >
                        {canSort ? (
                          <button
                            type="button"
                            onClick={() => handleSort(col)}
                            className="inline-flex items-center gap-1.5 hover:text-slate-800"
                          >
                            {col.header}
                            {active ? (
                              sortDir === 'asc' ? <ChevronUp className="h-3.5 w-3.5" /> : <ChevronDown className="h-3.5 w-3.5" />
                            ) : (
                              <ChevronsUpDown className="h-3.5 w-3.5 text-slate-300" />
                            )}
                          </button>
                        ) : (
                          col.header
                        )}
                      </th>
                    );
                  })}
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 bg-white">
                {displayRows.map((row, idx) => (
                  <tr key={rowKey(row, idx)} className="hover:bg-slate-50/70">
                    {columns.map((col) => (
                      <td key={col.key || col.header} className={`whitespace-nowrap px-5 py-3.5 text-sm text-slate-700 ${col.cellClassName || ''}`}>
                        {col.render ? col.render(row) : col.accessor ? col.accessor(row) : row[col.key] ?? '—'}
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {onPageChange && (
            <Pagination
              page={effectivePage}
              pageSize={effectivePageSize}
              total={effectiveTotal}
              onPageChange={onPageChange}
            />
          )}
        </>
      )}
    </div>
  );
}
