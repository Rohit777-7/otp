import { useState } from 'react'
import { friendlyDbError } from '../../lib/errors'
import { cleanText, LIMITS, normalizeEmail, validateEmailField } from '../../lib/validation'
import { grantAccess } from '../../services/admin'
import Alert from '../ui/Alert'
import Button from '../ui/Button'
import Dialog from '../ui/Dialog'
import TextField from '../ui/TextField'

/** Invite someone directly, without a request. */
export default function GrantAccessDialog({ open, onClose, onDone }) {
  const [email, setEmail] = useState('')
  const [name, setName] = useState('')
  const [fieldError, setFieldError] = useState(null)
  const [error, setError] = useState(null)
  const [busy, setBusy] = useState(false)

  async function handleSubmit(e) {
    e.preventDefault()
    if (busy) return
    const err = validateEmailField(email)
    setFieldError(err)
    if (err) return
    setBusy(true)
    setError(null)
    try {
      const normalized = normalizeEmail(email)
      await grantAccess(normalized, cleanText(name))
      onDone(`Granted access to ${normalized}.`)
    } catch (e2) {
      setError(friendlyDbError(e2))
      setBusy(false)
    }
  }

  return (
    <Dialog open={open} onClose={() => !busy && onClose()} eyebrow="Members" title="Grant access">
      <form onSubmit={handleSubmit} noValidate className="space-y-2">
        <p className="mb-6 text-sm leading-relaxed text-muted">
          The person can sign in with a one-time code as soon as you save. This also restores a revoked member.
        </p>
        <TextField
          label="Email address"
          type="email"
          autoComplete="off"
          value={email}
          maxLength={LIMITS.emailMax}
          onChange={(e) => {
            setEmail(e.target.value)
            setFieldError(null)
          }}
          error={fieldError}
          disabled={busy}
          autoFocus
        />
        <TextField
          label="Full name (optional)"
          autoComplete="off"
          value={name}
          maxLength={LIMITS.nameMax}
          onChange={(e) => setName(e.target.value)}
          disabled={busy}
        />
        {error && <Alert tone="error">{error}</Alert>}
        <div className="flex justify-end gap-3 pt-4">
          <Button variant="ghost" size="sm" onClick={onClose} disabled={busy}>
            Cancel
          </Button>
          <Button type="submit" variant="primary" size="sm" loading={busy}>
            Grant access
          </Button>
        </div>
      </form>
    </Dialog>
  )
}
