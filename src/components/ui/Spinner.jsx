export default function Spinner({ className = 'size-4', label }) {
  return (
    <span role={label ? 'status' : undefined} className="inline-flex items-center">
      <span
        aria-hidden="true"
        className={`inline-block animate-spin rounded-full border border-current border-r-transparent ${className}`}
      />
      {label && <span className="sr-only">{label}</span>}
    </span>
  )
}
