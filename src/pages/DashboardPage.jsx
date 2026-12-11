import { ArrowUpRight, BookOpen } from 'lucide-react'
import { useState } from 'react'
import AppShell from '../components/layout/AppShell'
import PageHeading from '../components/layout/PageHeading'
import Alert from '../components/ui/Alert'
import Button from '../components/ui/Button'
import Dialog from '../components/ui/Dialog'
import { useAsyncData } from '../hooks/useAsyncData'
import { useAuth } from '../hooks/useAuth'
import { useDocumentTitle } from '../hooks/useDocumentTitle'
import { friendlyDbError } from '../lib/errors'
import { fetchMyProfile, fetchPrivateContent } from '../services/content'

function firstName(profile, email) {
  const name = profile?.full_name?.trim()
  if (name) return name.split(/\s+/)[0]
  return email ? email.split('@')[0] : 'member'
}

export default function DashboardPage() {
  useDocumentTitle("Members' room")
  const { user, email } = useAuth()
  const content = useAsyncData(fetchPrivateContent, 'content')
  const profile = useAsyncData(() => fetchMyProfile(user.id), user.id)
  const [open, setOpen] = useState(null)

  const items = content.data ?? []

  return (
    <AppShell>
      <div className="animate-fade-up">
        <PageHeading eyebrow="Members' room" title={`Welcome, ${firstName(profile.data, email)}`}>
          <p>Everything here is shared privately with invited members. Please keep it between us.</p>
        </PageHeading>
      </div>

      <section aria-labelledby="content-heading" className="mt-14 sm:mt-16">
        <div className="mb-6 flex items-end justify-between border-b border-line pb-4">
          <h2 id="content-heading" className="label-caps text-muted">
            In the house
          </h2>
          {!content.initialLoading && !content.error && (
            <span className="text-xs tabular-nums text-faint">{items.length} {items.length === 1 ? 'entry' : 'entries'}</span>
          )}
        </div>

        {content.error && (
          <div className="space-y-4">
            <Alert tone="error">{friendlyDbError(content.error)}</Alert>
            <Button size="sm" onClick={content.reload}>
              Try again
            </Button>
          </div>
        )}

        {content.initialLoading && (
          <ul className="grid gap-px bg-line sm:grid-cols-2 lg:grid-cols-3" aria-busy="true" aria-label="Loading">
            {Array.from({ length: 3 }, (_, i) => (
              <li key={i} className="h-56 animate-pulse bg-ink-raised" />
            ))}
          </ul>
        )}

        {!content.initialLoading && !content.error && items.length === 0 && (
          <div className="border border-line px-6 py-16 text-center">
            <BookOpen aria-hidden="true" strokeWidth={1} className="mx-auto mb-4 size-7 text-gold/60" />
            <p className="font-display text-2xl text-cream">Nothing here yet</p>
            <p className="mt-2 text-sm text-muted">New material will appear here as soon as it is ready.</p>
          </div>
        )}

        {items.length > 0 && (
          <ul className="grid gap-px border border-line bg-line sm:grid-cols-2 lg:grid-cols-3">
            {items.map((item, i) => (
              <li key={item.id} className="animate-fade-up bg-ink" style={{ animationDelay: `${i * 70}ms` }}>
                <button
                  type="button"
                  onClick={() => setOpen(item)}
                  className="group flex h-full min-h-56 w-full flex-col p-7 text-left transition-colors duration-500 ease-luxe hover:bg-ink-raised focus-visible:bg-ink-raised"
                >
                  <span className="flex items-center justify-between">
                    <span className="label-caps text-[0.625rem] text-gold">{item.category}</span>
                    {!item.published && <span className="label-caps text-[0.5625rem] text-faint">Draft</span>}
                  </span>
                  <span className="mt-6 font-display text-[1.75rem] font-light leading-tight text-cream">{item.title}</span>
                  {item.summary && <span className="mt-3 text-sm leading-relaxed text-muted">{item.summary}</span>}
                  <span className="mt-auto inline-flex items-center gap-2 pt-6 text-[0.625rem] font-medium uppercase tracking-[0.2em] text-faint transition-colors duration-300 group-hover:text-gold">
                    Read
                    <ArrowUpRight
                      aria-hidden="true"
                      strokeWidth={1.5}
                      className="size-3.5 transition-transform duration-500 ease-luxe group-hover:-translate-y-0.5 group-hover:translate-x-0.5"
                    />
                  </span>
                </button>
              </li>
            ))}
          </ul>
        )}
      </section>

      <Dialog open={Boolean(open)} onClose={() => setOpen(null)} eyebrow={open?.category} title={open?.title} size="lg">
        {open && (
          <article className="space-y-5 text-[0.9375rem] leading-[1.85] text-cream/85">
            {open.summary && <p className="font-display text-xl italic leading-relaxed text-muted">{open.summary}</p>}
            {open.body.split(/\n{2,}/).map((para, i) => (
              <p key={i} className="whitespace-pre-line">
                {para}
              </p>
            ))}
          </article>
        )}
      </Dialog>
    </AppShell>
  )
}
