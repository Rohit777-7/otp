import { Search } from 'lucide-react'

/** Status filter chips + search box shared by both admin panels. */
export default function Toolbar({ filters, filter, onFilter, search, onSearch, searchLabel, children }) {
  return (
    <div className="flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
      <div role="group" aria-label="Filter by status" className="flex flex-wrap gap-2">
        {filters.map((f) => (
          <button
            key={f.value}
            type="button"
            aria-pressed={filter === f.value}
            onClick={() => onFilter(f.value)}
            className={`h-9 border px-4 text-[0.625rem] font-medium uppercase tracking-[0.18em] transition-colors duration-300 ${
              filter === f.value
                ? 'border-gold/70 bg-gold/10 text-gold'
                : 'border-line text-muted hover:border-line-strong hover:text-cream'
            }`}
          >
            {f.label}
          </button>
        ))}
      </div>
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
        <label className="relative block sm:w-72">
          <span className="sr-only">{searchLabel}</span>
          <Search aria-hidden="true" strokeWidth={1.5} className="pointer-events-none absolute left-3.5 top-1/2 size-4 -translate-y-1/2 text-faint" />
          <input
            type="search"
            value={search}
            onChange={(e) => onSearch(e.target.value)}
            placeholder="Search name or email"
            maxLength={100}
            className="h-10 w-full border border-line bg-field pl-10 pr-3 text-sm text-cream placeholder:text-faint transition-colors duration-300 hover:border-line-strong focus:border-gold/60 focus:outline-none focus-visible:outline-none"
          />
        </label>
        {children}
      </div>
    </div>
  )
}
