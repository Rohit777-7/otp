import Spinner from './Spinner'

const VARIANTS = {
  primary:
    'border border-gold bg-gold text-ink hover:bg-[#e6c78a] hover:border-[#e6c78a] hover:shadow-[0_8px_30px_-12px_rgb(216_180_111/0.55)]',
  outline:
    'border border-line-strong text-cream hover:border-gold/80 hover:text-gold bg-transparent',
  gold:
    'border border-gold/70 text-gold hover:bg-gold hover:text-ink bg-transparent',
  ghost: 'border border-transparent text-muted hover:text-cream bg-transparent',
  danger:
    'border border-danger/40 text-danger hover:border-danger hover:bg-danger/10 bg-transparent',
}

const SIZES = {
  md: 'h-12 px-7 text-[0.6875rem]',
  sm: 'h-9 px-4 text-[0.625rem]',
  lg: 'h-14 px-9 text-[0.6875rem]',
}

/**
 * Uppercase, widely-tracked button. Pass `as={Link}` (plus `to`) to render a
 * router link with the same styling.
 */
export default function Button({
  as: Component = 'button',
  variant = 'outline',
  size = 'md',
  loading = false,
  disabled = false,
  fullWidth = false,
  className = '',
  children,
  type,
  ...props
}) {
  const isButton = Component === 'button'
  const isDisabled = disabled || loading

  return (
    <Component
      type={isButton ? type || 'button' : undefined}
      disabled={isButton ? isDisabled : undefined}
      aria-disabled={!isButton && isDisabled ? true : undefined}
      aria-busy={loading || undefined}
      className={[
        'relative inline-flex select-none items-center justify-center gap-3 font-sans font-medium uppercase tracking-button whitespace-nowrap',
        'transition-[background-color,border-color,color,box-shadow,transform] duration-500 ease-luxe',
        'active:translate-y-px disabled:pointer-events-none disabled:opacity-45',
        VARIANTS[variant],
        SIZES[size],
        fullWidth ? 'w-full' : '',
        className,
      ].join(' ')}
      {...props}
    >
      {loading && <Spinner className="size-3.5" />}
      <span className={loading ? 'opacity-80' : ''}>{children}</span>
    </Component>
  )
}
