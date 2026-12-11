import { CircleAlert, CircleCheck, Info } from 'lucide-react'

const TONES = {
  error: { icon: CircleAlert, cls: 'border-danger/35 text-danger', role: 'alert' },
  success: { icon: CircleCheck, cls: 'border-success/35 text-success', role: 'status' },
  info: { icon: Info, cls: 'border-gold/30 text-gold', role: 'status' },
}

export default function Alert({ tone = 'info', children, className = '' }) {
  const { icon: Icon, cls, role } = TONES[tone] ?? TONES.info
  return (
    <div
      role={role}
      className={`flex items-start gap-3 border bg-ink-raised/70 px-4 py-3 text-left text-sm leading-relaxed animate-fade-in ${cls} ${className}`}
    >
      <Icon aria-hidden="true" strokeWidth={1.5} className="mt-0.5 size-4 shrink-0" />
      <div className="text-cream/90">{children}</div>
    </div>
  )
}
