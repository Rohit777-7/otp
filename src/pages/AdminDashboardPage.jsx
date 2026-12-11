import { useCallback, useEffect, useState } from 'react'
import MembersPanel from '../components/admin/MembersPanel'
import RequestsPanel from '../components/admin/RequestsPanel'
import StatCard from '../components/admin/StatCard'
import AppShell from '../components/layout/AppShell'
import Alert from '../components/ui/Alert'
import { useAsyncData } from '../hooks/useAsyncData'
import { useDocumentTitle } from '../hooks/useDocumentTitle'
import { friendlyDbError } from '../lib/errors'
import { fetchAdminStats } from '../services/admin'

const TABS = [
  { id: 'requests', label: 'Requests' },
  { id: 'members', label: 'Members' },
]

export default function AdminDashboardPage() {
  useDocumentTitle('Admin')
  const [tab, setTab] = useState('requests')
  const [refreshKey, setRefreshKey] = useState(0)
  const [notice, setNotice] = useState(null)
  const stats = useAsyncData(fetchAdminStats, `stats|${refreshKey}`)
  const s = stats.data

  const handleChanged = useCallback((message) => {
    setNotice(message)
    setRefreshKey((k) => k + 1)
  }, [])

  useEffect(() => {
    if (!notice) return undefined
    const id = setTimeout(() => setNotice(null), 5000)
    return () => clearTimeout(id)
  }, [notice])

  return (
    <AppShell>
      <header className="animate-fade-up">
        <p className="label-caps text-gold">Administration</p>
        <h1 className="mt-4 font-display text-4xl font-light text-cream sm:text-5xl">Access & members</h1>
        <p className="mt-3 max-w-xl text-[0.9375rem] leading-relaxed text-muted">
          Review requests, approve or decline them, and manage who can enter. Every action is verified by the database.
        </p>
      </header>

      <section aria-label="Summary" className="mt-10 animate-fade-up [animation-delay:80ms]">
        {stats.error && <Alert tone="error" className="mb-4">{friendlyDbError(stats.error)}</Alert>}
        <div className="grid grid-cols-2 gap-px border border-line bg-line lg:grid-cols-4">
          <StatCard label="Total requests" value={s?.total} loading={stats.initialLoading} />
          <StatCard label="Pending" value={s?.pending} accent loading={stats.initialLoading} />
          <StatCard label="Approved members" value={s?.approved} loading={stats.initialLoading} />
          <StatCard label="Rejected" value={s?.rejected} loading={stats.initialLoading} />
        </div>
        {s?.revoked > 0 && (
          <p className="mt-3 text-xs text-faint">
            {s.revoked} revoked {s.revoked === 1 ? 'member' : 'members'}
          </p>
        )}
      </section>

      <div className="mt-12 animate-fade-up [animation-delay:160ms]">
        <div role="tablist" aria-label="Admin sections" className="mb-8 flex gap-8 border-b border-line">
          {TABS.map((t) => (
            <button
              key={t.id}
              role="tab"
              id={`tab-${t.id}`}
              aria-selected={tab === t.id}
              aria-controls={`panel-${t.id}`}
              onClick={() => setTab(t.id)}
              className={`label-caps relative -mb-px border-b py-4 transition-colors duration-300 ${
                tab === t.id ? 'border-gold text-gold' : 'border-transparent text-muted hover:text-cream'
              }`}
            >
              {t.label}
              {t.id === 'requests' && s?.pending > 0 && (
                <span className="ml-2 inline-flex min-w-5 items-center justify-center rounded-full bg-gold/15 px-1.5 text-[0.625rem] tracking-normal text-gold">
                  {s.pending}
                </span>
              )}
            </button>
          ))}
        </div>

        <div aria-live="polite">{notice && <Alert tone="success" className="mb-6">{notice}</Alert>}</div>

        <div role="tabpanel" id={`panel-${tab}`} aria-labelledby={`tab-${tab}`}>
          {tab === 'requests' ? (
            <RequestsPanel refreshKey={refreshKey} onChanged={handleChanged} />
          ) : (
            <MembersPanel refreshKey={refreshKey} onChanged={handleChanged} />
          )}
        </div>
      </div>
    </AppShell>
  )
}
