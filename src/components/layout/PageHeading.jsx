import Ornament from '../ui/Ornament'

/** Eyebrow label + display title + optional lead paragraph, centered. */
export default function PageHeading({ eyebrow, title, children, as: Heading = 'h1', size = 'md' }) {
  const titleSize =
    size === 'xl'
      ? 'text-[3.25rem] leading-[0.95] sm:text-7xl md:text-[5.5rem]'
      : 'text-4xl leading-tight sm:text-5xl'
  return (
    <div className="text-center">
      {eyebrow && <p className="label-caps mb-6 text-gold sm:mb-7">{eyebrow}</p>}
      <Heading className={`font-display font-light tracking-[-0.01em] text-cream ${titleSize}`}>{title}</Heading>
      <Ornament className="my-7 sm:my-8" />
      {children && <div className="mx-auto max-w-md text-[0.9375rem] leading-[1.75] text-muted">{children}</div>}
    </div>
  )
}
