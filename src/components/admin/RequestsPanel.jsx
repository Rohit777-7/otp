import { ChevronRight, Inbox } from 'lucide-react'
import { useState } from 'react'
import { useAsyncData } from '../../hooks/useAsyncData'
import { useDebouncedValue } from '../../hooks/useDebouncedValue'
import { friendlyDbError } from '../../lib/errors'
import { formatDate } from '../../lib/format'
import { fetchAccessRequests } from '../../services/admin'
import Alert from '../ui/Alert'
import Button from '../ui/Button'
import Spinner from '../ui/Spinner'
import StatusBadge from '../ui/StatusBadge'
import RequestDetailDialog from './RequestDetailDialog'
import Toolbar from './Toolbar'

const FILTERS = [
  { value: 'pending', label: 'Pending' },
  { value: 'approved', label: 'Approved' },
  { value: 'rejected', label: 'Rejected' },
  { value: 'all', label: 'All' },
]

export default function RequestsPanel({ refreshKey, onChanged }) {
  const [filter, setFilter] = useState('pending')
  const [search, setSearch] = useState('')
  const term = useDebouncedValue(search, 300)
  const [selected, setSelected] = useState(null)

  const list = useAsyncData(
    () => fetchAccessRequests({ status: filter, search: term }),
    `${filter}|${term}|${refreshKey}`,
  )
  const rows = list.data ?? []

  return (
    <section aria-label="Access requests" className="space-y-6">
      <Toolbar
        filters={FILTERS}
        filter={filter}
        onFilter={setFilter}
        search={search}
        onSearch={setSearch}
        searchLabel="Search requests by name or email"
      >
        {list.loading && !list.initialLoading && <Spinner className="size-4 text-gold" label="Updating" />}
      </Toolbar>

      {list.error && (
        <div className="space-y-3">
          <Alert tone="error">{friendlyDbError(list.error)}</Alert>
          <Button size="sm" onClick={list.reload}>Try again</Button>
        </div>
      )}

      <div className="border border-line">
        {list.initialLoading ? (
          <div className="flex justify-center py-16 text-gold">
            <Spinner className="size-5" label="Loading requests" />
          </div>
        ) : rows.length === 0 ? (
          <div className="px-6 py-16 text-center">
            <Inbox aria-hidden="true" strokeWidth={1} className="mx-auto mb-4 size-7 text-gold/60" />
            <p className="font-display text-2xl text-cream">{term ? 'No matches' : 'Nothing to review'}</p>
            <p className="mt-2 text-sm text-muted">
              {term ? 'Try a different name or email.' : 'Requests matching this filter will appear here.'}
            </p>
          </div>
        ) : (
          <ul className="divide-y divide-line">
            {rows.map((r) => (
              <li key={r.id}>
                <button
                  type="button"
                  onClick={() => setSelected(r)}
                  className="group grid w-full grid-cols-[1fr_auto] items-center gap-x-6 gap-y-2 px-5 py-4 text-left transition-colors duration-300 hover:bg-ink-raised sm:grid-cols-[minmax(0,1.2fr)_minmax(0,1.4fr)_7rem_6.5rem_1rem] sm:px-6"
                >
                  <span className="min-w-0">
                    <span className="block truncate text-[0.9375rem] text-cream">{r.full_name}</span>
                    <span className="block truncate text-xs text-faint sm:hidden">{r.email}</span>
                  </span>
                  <span className="hidden min-w-0 truncate text-sm text-muted sm:block">{r.email}</span>
                  <span className="hidden text-xs tabular-nums text-faint sm:block">{formatDate(r.created_at)}</span>
                  <span className="justify-self-end sm:justify-self-start">
                    <StatusBadge status={r.status} />
                  </span>
                  <ChevronRight
                    aria-hidden="true"
                    strokeWidth={1.5}
                    className="hidden size-4 text-faint transition-transform duration-300 group-hover:translate-x-0.5 group-hover:text-gold sm:block"
                  />
                </button>
              </li>
            ))}
          </ul>
        )}
      </div>
      {rows.length >= 200 && <p className="text-xs text-faint">Showing the 200 most recent. Use search to narrow down.</p>}

      <RequestDetailDialog
        key={selected?.id}
        request={selected}
        onClose={() => setSelected(null)}
        onDone={(message) => {
          setSelected(null)
          onChanged(message)
        }}
      />
    </section>
  )
}
