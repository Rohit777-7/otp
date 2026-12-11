import { ShieldCheck, UserPlus, Users } from 'lucide-react'
import { useState } from 'react'
import { useAsyncData } from '../../hooks/useAsyncData'
import { useDebouncedValue } from '../../hooks/useDebouncedValue'
import { friendlyDbError } from '../../lib/errors'
import { formatDate } from '../../lib/format'
import { fetchAdminEmails, fetchApprovedUsers, grantAccess, revokeAccess } from '../../services/admin'
import Alert from '../ui/Alert'
import Button from '../ui/Button'
import Dialog from '../ui/Dialog'
import Spinner from '../ui/Spinner'
import StatusBadge from '../ui/StatusBadge'
import GrantAccessDialog from './GrantAccessDialog'
import Toolbar from './Toolbar'

const FILTERS = [
  { value: 'active', label: 'Active' },
  { value: 'revoked', label: 'Revoked' },
  { value: 'all', label: 'All' },
]

export default function MembersPanel({ refreshKey, onChanged }) {
  const [filter, setFilter] = useState('active')
  const [search, setSearch] = useState('')
  const term = useDebouncedValue(search, 300)
  const [granting, setGranting] = useState(false)
  const [confirm, setConfirm] = useState(null) // member row pending revoke
  const [busyEmail, setBusyEmail] = useState(null)
  const [error, setError] = useState(null)

  const list = useAsyncData(() => fetchApprovedUsers({ status: filter, search: term }), `${filter}|${term}|${refreshKey}`)
  const admins = useAsyncData(fetchAdminEmails, `admins|${refreshKey}`)
  const rows = list.data ?? []
  const adminSet = admins.data ?? new Set()

  async function revoke(member) {
    setBusyEmail(member.email)
    setError(null)
    try {
      await revokeAccess(member.email)
      setConfirm(null)
      onChanged(`Revoked access for ${member.email}.`)
    } catch (err) {
      setError(friendlyDbError(err))
    } finally {
      setBusyEmail(null)
    }
  }

  async function restore(member) {
    setBusyEmail(member.email)
    setError(null)
    try {
      await grantAccess(member.email)
      onChanged(`Restored access for ${member.email}.`)
    } catch (err) {
      setError(friendlyDbError(err))
    } finally {
      setBusyEmail(null)
    }
  }

  return (
    <section aria-label="Members" className="space-y-6">
      <Toolbar
        filters={FILTERS}
        filter={filter}
        onFilter={setFilter}
        search={search}
        onSearch={setSearch}
        searchLabel="Search members by name or email"
      >
        <Button variant="gold" size="sm" onClick={() => setGranting(true)} className="h-10">
          <UserPlus aria-hidden="true" strokeWidth={1.5} className="-ml-0.5 mr-2 inline size-3.5" />
          Grant access
        </Button>
      </Toolbar>

      {(error || list.error) && <Alert tone="error">{error || friendlyDbError(list.error)}</Alert>}

      <div className="border border-line">
        {list.initialLoading ? (
          <div className="flex justify-center py-16 text-gold">
            <Spinner className="size-5" label="Loading members" />
          </div>
        ) : rows.length === 0 ? (
          <div className="px-6 py-16 text-center">
            <Users aria-hidden="true" strokeWidth={1} className="mx-auto mb-4 size-7 text-gold/60" />
            <p className="font-display text-2xl text-cream">{term ? 'No matches' : 'No members here'}</p>
            <p className="mt-2 text-sm text-muted">
              {term ? 'Try a different name or email.' : 'Approved members will be listed here.'}
            </p>
          </div>
        ) : (
          <ul className="divide-y divide-line">
            {rows.map((m) => {
              const isAdminRow = adminSet.has(m.email)
              return (
                <li
                  key={m.email}
                  className="grid grid-cols-[1fr_auto] items-center gap-x-6 gap-y-2 px-5 py-4 sm:grid-cols-[minmax(0,1.2fr)_minmax(0,1.4fr)_7rem_6.5rem_8.5rem] sm:px-6"
                >
                  <span className="min-w-0">
                    <span className="flex items-center gap-2 truncate text-[0.9375rem] text-cream">
                      {m.full_name || <span className="text-faint">·</span>}
                      {isAdminRow && (
                        <span title="Administrator" className="inline-flex items-center gap-1 text-[0.5625rem] uppercase tracking-[0.18em] text-gold">
                          <ShieldCheck aria-hidden="true" strokeWidth={1.5} className="size-3.5" />
                          Admin
                        </span>
                      )}
                    </span>
                    <span className="block truncate text-xs text-faint sm:hidden">{m.email}</span>
                  </span>
                  <span className="hidden min-w-0 truncate text-sm text-muted sm:block">{m.email}</span>
                  <span className="hidden text-xs tabular-nums text-faint sm:block" title="Approved on">
                    {formatDate(m.status === 'revoked' ? m.revoked_at : m.approved_at)}
                  </span>
                  <span className="hidden sm:block">
                    <StatusBadge status={m.status} />
                  </span>
                  <span className="flex justify-end">
                    {m.status === 'active' ? (
                      !isAdminRow && (
                        <Button variant="danger" size="sm" onClick={() => setConfirm(m)} disabled={busyEmail === m.email}>
                          Revoke
                        </Button>
                      )
                    ) : (
                      <Button variant="outline" size="sm" loading={busyEmail === m.email} onClick={() => restore(m)}>
                        Restore
                      </Button>
                    )}
                  </span>
                </li>
              )
            })}
          </ul>
        )}
      </div>

      <Dialog
        open={Boolean(confirm)}
        onClose={() => !busyEmail && setConfirm(null)}
        eyebrow="Confirm"
        title="Revoke access?"
        footer={
          <div className="flex justify-end gap-3">
            <Button variant="ghost" size="sm" onClick={() => setConfirm(null)} disabled={Boolean(busyEmail)}>
              Cancel
            </Button>
            <Button variant="danger" size="sm" loading={Boolean(busyEmail)} onClick={() => revoke(confirm)}>
              Revoke access
            </Button>
          </div>
        }
      >
        <p className="text-sm leading-relaxed text-muted">
          <span className="break-all text-cream">{confirm?.email}</span> will immediately lose access to all private content and
          will be signed out of the members&rsquo; area on their next check. You can restore access later.
        </p>
      </Dialog>

      {granting && (
        <GrantAccessDialog
          open
          onClose={() => setGranting(false)}
          onDone={(message) => {
            setGranting(false)
            onChanged(message)
          }}
        />
      )}
    </section>
  )
}
