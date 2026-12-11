import { forwardRef, useId } from 'react'

const FIELD =
  'peer block w-full bg-field border text-cream placeholder:text-faint text-base ' +
  'transition-[border-color,background-color] duration-300 ease-luxe ' +
  'focus:outline-none focus-visible:outline-none focus:bg-[#1c1814] ' +
  'disabled:opacity-60 disabled:cursor-not-allowed'

/** Label + input with an animated gold underline on focus. */
const TextField = forwardRef(function TextField(
  { label, hint, error, className = '', inputClassName = '', multiline = false, maxLength, value, ...props },
  ref,
) {
  const id = useId()
  const describedBy = [error ? `${id}-error` : null, hint ? `${id}-hint` : null].filter(Boolean).join(' ') || undefined
  const border = error ? 'border-danger/60 focus:border-danger' : 'border-line hover:border-line-strong focus:border-gold/60'
  const Tag = multiline ? 'textarea' : 'input'

  return (
    <div className={className}>
      {label && (
        <label htmlFor={id} className="label-caps mb-3 block text-muted">
          {label}
        </label>
      )}
      <div className="relative">
        <Tag
          id={id}
          ref={ref}
          value={value}
          maxLength={maxLength}
          aria-invalid={error ? true : undefined}
          aria-describedby={describedBy}
          className={`${FIELD} ${border} ${multiline ? 'min-h-36 resize-y px-4 py-3.5 leading-relaxed' : 'h-13 px-4'} ${inputClassName}`}
          {...props}
        />
        <span
          aria-hidden="true"
          className="pointer-events-none absolute bottom-0 left-0 h-px w-full origin-left scale-x-0 bg-gold transition-transform duration-500 ease-luxe peer-focus:scale-x-100"
        />
      </div>
      <div className="mt-2 flex min-h-5 items-start justify-between gap-4 text-xs">
        {error ? (
          <p id={`${id}-error`} className="text-danger animate-fade-in">
            {error}
          </p>
        ) : hint ? (
          <p id={`${id}-hint`} className="text-faint">
            {hint}
          </p>
        ) : (
          <span />
        )}
        {multiline && maxLength && (
          <span className="shrink-0 tabular-nums text-faint" aria-hidden="true">
            {String(value ?? '').length}/{maxLength}
          </span>
        )}
      </div>
    </div>
  )
})

export default TextField
