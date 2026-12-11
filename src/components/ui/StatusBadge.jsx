const STYLES = {
  pending: 'border-gold/40 text-gold',
  approved: 'border-success/40 text-success',
  active: 'border-success/40 text-success',
  rejected: 'border-danger/40 text-danger',
  revoked: 'border-danger/40 text-danger',
}

export default function StatusBadge({ status }) {
  return (
    <span
      className={`inline-flex items-center gap-1.5 border px-2.5 py-1 text-[0.625rem] font-medium uppercase tracking-[0.18em] ${
        STYLES[status] ?? 'border-line text-muted'
      }`}
    >
      <span aria-hidden="true" className="size-1 rounded-full bg-current" />
      {status}
    </span>
  )
}
