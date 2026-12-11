import BrandMark from '../ui/BrandMark'

export default function FullScreenLoader({ label = 'Verifying access' }) {
  return (
    <div className="bg-atmosphere flex min-h-svh flex-col items-center justify-center gap-6" role="status" aria-live="polite">
      <BrandMark size="lg" className="animate-pulse" />
      <p className="label-caps text-[0.625rem] text-muted">{label}</p>
    </div>
  )
}
