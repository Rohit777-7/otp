/** Thin gold rule with a small diamond: a quiet section divider. */
export default function Ornament({ className = '' }) {
  return (
    <div aria-hidden="true" className={`flex items-center justify-center gap-3 ${className}`}>
      <span className="h-px w-12 bg-linear-to-r from-transparent to-gold/50" />
      <span className="size-1.5 rotate-45 border border-gold/70" />
      <span className="h-px w-12 bg-linear-to-l from-transparent to-gold/50" />
    </div>
  )
}
