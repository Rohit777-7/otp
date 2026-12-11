import { X } from 'lucide-react'
import { useEffect, useId, useRef } from 'react'

/**
 * Accessible modal built on the native <dialog> element: focus trapping,
 * Escape-to-close and the inert background come from the browser.
 */
export default function Dialog({ open, onClose, title, eyebrow, children, footer, size = 'md' }) {
  const ref = useRef(null)
  const titleId = useId()

  useEffect(() => {
    const el = ref.current
    if (!el) return
    if (open && !el.open) el.showModal()
    if (!open && el.open) el.close()
  }, [open])

  const width = size === 'lg' ? 'max-w-2xl' : 'max-w-lg'

  return (
    <dialog
      ref={ref}
      aria-labelledby={titleId}
      onCancel={(e) => {
        e.preventDefault()
        onClose()
      }}
      onClick={(e) => {
        if (e.target === ref.current) onClose() // backdrop click
      }}
      className={`m-auto w-[calc(100%-2rem)] ${width} border border-line bg-ink-raised p-0 text-cream shadow-[0_40px_120px_-40px_rgb(0_0_0/0.9)] backdrop:bg-black/70 backdrop:backdrop-blur-sm open:animate-fade-up`}
    >
      {open && (
        <div className="flex max-h-[85svh] flex-col">
          <div className="flex items-start justify-between gap-6 border-b border-line px-6 py-5 sm:px-8">
            <div className="min-w-0">
              {eyebrow && <p className="label-caps mb-2 text-[0.625rem] text-gold">{eyebrow}</p>}
              <h2 id={titleId} className="font-display text-3xl font-light leading-tight">
                {title}
              </h2>
            </div>
            <button
              type="button"
              onClick={onClose}
              className="-mr-2 mt-1 inline-flex size-9 shrink-0 items-center justify-center text-muted transition-colors hover:text-cream"
              aria-label="Close"
            >
              <X aria-hidden="true" strokeWidth={1.5} className="size-5" />
            </button>
          </div>
          <div className="overflow-y-auto px-6 py-6 sm:px-8">{children}</div>
          {footer && <div className="border-t border-line px-6 py-4 sm:px-8">{footer}</div>}
        </div>
      )}
    </dialog>
  )
}
