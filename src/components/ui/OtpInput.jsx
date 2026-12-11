import { forwardRef, useState } from 'react'
import { sanitizeOtp } from '../../lib/validation'

const COLS = {
  6: 'grid-cols-6',
  7: 'grid-cols-7',
  8: 'grid-cols-8',
  9: 'grid-cols-9',
  10: 'grid-cols-10',
}

/**
 * Segmented one-time-code input. A single real <input> sits over the boxes,
 * so paste, SMS/email autofill (autocomplete="one-time-code") and screen
 * readers all behave like a normal text field.
 */
const OtpInput = forwardRef(function OtpInput(
  { length = 6, value, onChange, onComplete, disabled, error, label = 'Verification code', id },
  ref,
) {
  const [focused, setFocused] = useState(false)
  const digits = value.split('')
  const activeIndex = Math.min(value.length, length - 1)

  function handleChange(e) {
    const next = sanitizeOtp(e.target.value, length)
    onChange(next)
    if (next.length === length && onComplete) onComplete(next)
  }

  return (
    <div className="relative">
      <input
        id={id}
        ref={ref}
        type="text"
        inputMode="numeric"
        autoComplete="one-time-code"
        pattern="[0-9]*"
        maxLength={length}
        value={value}
        onChange={handleChange}
        onFocus={() => setFocused(true)}
        onBlur={() => setFocused(false)}
        disabled={disabled}
        aria-label={label}
        aria-invalid={error ? true : undefined}
        spellCheck={false}
        className="absolute inset-0 z-10 h-full w-full cursor-text bg-transparent text-base text-transparent caret-transparent opacity-0 focus:outline-none disabled:cursor-not-allowed"
      />
      <div aria-hidden="true" className={`grid gap-2 sm:gap-3 ${COLS[length] || COLS[6]}`}>
        {Array.from({ length }, (_, i) => {
          const char = digits[i] ?? ''
          const isActive = focused && i === activeIndex && value.length < length
          const isFilled = Boolean(char)
          return (
            <div
              key={i}
              className={[
                'relative flex h-14 items-center justify-center border bg-field font-display text-3xl lining-nums text-cream transition-[border-color,background-color] duration-300 ease-luxe sm:h-16',
                error
                  ? 'border-danger/60'
                  : isActive
                    ? 'border-gold/80 bg-[#1c1814]'
                    : isFilled
                      ? 'border-line-strong'
                      : 'border-line',
                disabled ? 'opacity-60' : '',
              ].join(' ')}
            >
              {char}
              {isActive && <span className="absolute h-6 w-px animate-pulse bg-gold" />}
            </div>
          )
        })}
      </div>
    </div>
  )
})

export default OtpInput
