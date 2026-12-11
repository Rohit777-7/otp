import { useState } from 'react'
import { friendlyDbError } from '../../lib/errors'
import { formatDateTime } from '../../lib/format'
import { approveRequest, rejectRequest } from '../../services/admin'
import Alert from '../ui/Alert'
import Button from '../ui/Button'
import Dialog from '../ui/Dialog'
import StatusBadge from '../ui/StatusBadge'
import TextField from '../ui/TextField'

/** Full request details with approve / reject actions. */
export default function RequestDetailDialog({ request, onClose, onDone }) {
  const [note, setNote] = useState('')
  const [busy, setBusy] = useState(null) // 'approve' | 'reject'
  const [error, setError] = useState(null)

  async function act(kind) {
    if (busy) return
    setBusy(kind)
    setError(null)
    try {
      if (kind === 'approve') await approveRequest(request.id, note.trim())
      else await rejectRequest(request.id, note.trim())
      onDone(kind === 'approve' ? `Approved ${request.email}.` : `Rejected the request from ${request.email}.`)
    } catch (err) {
      setError(friendlyDbError(err))
      setBusy(null)
    }
  }

  const canApprove = request && request.status !== 'approved'
  const canReject = request && request.status === 'pending'

  return (
    <Dialog
      open={Boolean(request)}
      onClose={() => !busy && onClose()}
      eyebrow="Access request"
      title={request?.full_name}
      footer={
        request && (canApprove || canReject) ? (
          <div className="flex flex-col-reverse gap-3 sm:flex-row sm:justify-end">
            {canReject && (
              <Button variant="danger" size="sm" loading={busy === 'reject'} disabled={Boolean(busy)} onClick={() => act('reject')}>
                Reject
              </Button>
            )}
            {canApprove && (
              <Button variant="primary" size="sm" loading={busy === 'approve'} disabled={Boolean(busy)} onClick={() => act('approve')}>
                {request.status === 'rejected' ? 'Reconsider & approve' : 'Approve'}
              </Button>
            )}
          </div>
        ) : null
      }
    >
      {request && (
        <div className="space-y-6">
          <dl className="grid grid-cols-1 gap-x-6 gap-y-4 text-sm sm:grid-cols-[8rem_1fr]">
            <dt className="label-caps pt-0.5 text-[0.625rem] text-faint">Email</dt>
            <dd className="break-all text-cream">{request.email}</dd>
            <dt className="label-caps pt-0.5 text-[0.625rem] text-faint">Status</dt>
            <dd>
              <StatusBadge status={request.status} />
            </dd>
            <dt className="label-caps pt-0.5 text-[0.625rem] text-faint">Received</dt>
            <dd className="text-muted">{formatDateTime(request.created_at)}</dd>
            {request.reviewed_at && (
              <>
                <dt className="label-caps pt-0.5 text-[0.625rem] text-faint">Reviewed</dt>
                <dd className="text-muted">{formatDateTime(request.reviewed_at)}</dd>
              </>
            )}
            {request.admin_note && (
              <>
                <dt className="label-caps pt-0.5 text-[0.625rem] text-faint">Note</dt>
                <dd className="text-muted">{request.admin_note}</dd>
              </>
            )}
          </dl>

          <div>
            <p className="label-caps mb-3 text-[0.625rem] text-faint">Reason</p>
            <p className="whitespace-pre-line border-l border-gold/40 pl-4 text-[0.9375rem] leading-relaxed text-cream/90">
              {request.reason}
            </p>
          </div>

          {(canApprove || canReject) && (
            <TextField
              label="Internal note (optional)"
              multiline
              rows={2}
              maxLength={1000}
              value={note}
              onChange={(e) => setNote(e.target.value)}
              disabled={Boolean(busy)}
              inputClassName="min-h-20"
            />
          )}

          {request.status === 'approved' && (
            <Alert tone="info">This request is approved. Manage the member&rsquo;s access from the Members tab.</Alert>
          )}
          {error && <Alert tone="error">{error}</Alert>}
        </div>
      )}
    </Dialog>
  )
}
