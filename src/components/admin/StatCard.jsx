export default function StatCard({ label, value, accent = false, loading = false }) {
  return (
    <div className="bg-ink px-6 py-6 sm:px-7 sm:py-7">
      <p className="label-caps text-[0.625rem] text-muted">{label}</p>
      <p
        className={`mt-4 font-display text-5xl font-light lining-nums tabular-nums leading-none ${accent ? 'text-gold' : 'text-cream'} ${
          loading ? 'animate-pulse opacity-40' : ''
        }`}
      >
        {value ?? '·'}
      </p>
    </div>
  )
}
