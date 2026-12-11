import { site } from '../../config/site'

function initials(name) {
  return name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((w) => w[0])
    .join('')
    .toUpperCase()
}

/** Monogram in a thin gold ring, derived from the configured brand name. */
export default function BrandMark({ size = 'md', withName = false, className = '' }) {
  const ring = size === 'lg' ? 'size-14 text-base' : size === 'sm' ? 'size-8 text-[0.5625rem]' : 'size-10 text-[0.6875rem]'
  return (
    <span className={`inline-flex items-center gap-3 ${className}`}>
      <span
        aria-hidden="true"
        className={`relative inline-flex items-center justify-center rounded-full border border-gold/50 font-sans font-medium tracking-[0.14em] text-gold ${ring}`}
      >
        <span className="absolute inset-[3px] rounded-full border border-gold/15" />
        {initials(site.name)}
      </span>
      {withName ? (
        <span className="font-display text-xl tracking-wide text-cream">{site.name}</span>
      ) : (
        <span className="sr-only">{site.name}</span>
      )}
    </span>
  )
}
