/** Shared pieces of the dashboard, analytics and history pages. */
import type { ReactNode } from 'react'
import { Link } from 'react-router'
import { devlysToUnicode } from '../../engines/devlys/index.ts'
import { ApiError } from '../../lib/api.ts'
import { fmtMarks, fmtNumber, fmtPercent } from '../../lib/format.ts'
import type { PaperState, Recommendation } from '../../lib/types.ts'
import { Alert, Badge, Button, cx } from '../../ui/primitives.tsx'
import { MarksMeter } from './charts.tsx'
import type { PaperScale } from './data.ts'
import { paperBasisShort, paperHubLink } from './labels.ts'

export function QualifiedBadge({ qualified, na, naLabel = 'Not applicable' }: { qualified: boolean | null | undefined; na?: boolean; naLabel?: string }) {
  if (na) return <Badge>{naLabel}</Badge>
  if (qualified == null) return <Badge>Not yet</Badge>
  return qualified ? (
    <Badge tone="good">
      <span aria-hidden="true">✓</span> Qualified
    </Badge>
  ) : (
    <Badge tone="bad">
      <span aria-hidden="true">✕</span> Below qualifying
    </Badge>
  )
}

export function LoadError({ error, onRetry, what }: { error: unknown; onRetry: () => void; what: string }) {
  const msg = error instanceof ApiError ? error.message : 'Unexpected error.'
  return (
    <Alert tone="bad" title={`Could not load ${what}`}>
      <p>{msg}</p>
      <Button variant="secondary" size="sm" className="mt-2" onClick={onRetry}>
        Try again
      </Button>
    </Alert>
  )
}

/** Signed change with an arrow, so direction is not carried by colour alone. Up is good. */
export function Delta({ value, unit, digits = 2 }: { value: number; unit: string; digits?: number }) {
  const up = value > 0
  const flat = value === 0
  return (
    <span className={cx('font-medium tabular-nums', flat ? 'text-ink-2' : up ? 'text-good' : 'text-bad')}>
      <span aria-hidden="true">{flat ? '→' : up ? '▲' : '▼'} </span>
      {up ? '+' : value < 0 ? '−' : ''}
      {fmtNumber(Math.abs(value), digits)} {unit}
    </span>
  )
}

/** One paper's standing: latest marks against its maximum and qualifying mark. Each paper is judged on its own. */
export function PaperCard({ paper, scale, headingLevel = 3 }: { paper: PaperState; scale: PaperScale | null; headingLevel?: 2 | 3 }) {
  const H = headingLevel === 2 ? 'h2' : 'h3'
  const max = scale?.latestMax ?? paper.maxMarks
  const qualifying = paper.qualifyingMarks
  const attempted = paper.attempts > 0 && paper.latestMarks != null
  const sampleScale = max !== paper.maxMarks
  return (
    <article className="flex flex-col rounded-xl border border-line bg-surface p-4 shadow-sm">
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0">
          <p className="text-xs font-medium text-ink-3">Paper {paper.number}</p>
          <H className="text-sm leading-snug font-semibold text-ink">{paper.title}</H>
          {paper.titleHi && (
            <p lang="hi" className="font-hindi text-xs text-ink-3">
              {paper.titleHi}
            </p>
          )}
        </div>
        {attempted ? <QualifiedBadge qualified={paper.latestQualified} /> : <Badge>Not attempted</Badge>}
      </div>

      <p className="mt-3 text-sm text-ink-2">Latest marks</p>
      <p className="text-2xl font-semibold text-ink">
        {attempted ? fmtMarks(paper.latestMarks) : '—'}
        <span className="text-base font-normal text-ink-3"> / {fmtMarks(max)}</span>
      </p>
      <div className="mt-2">
        <MarksMeter marks={attempted ? paper.latestMarks : null} max={max} qualifying={qualifying} />
      </div>
      <p className="mt-1.5 text-xs text-ink-2">
        Qualifying mark {fmtMarks(qualifying)} of {fmtMarks(max)}
        {sampleScale && ' (latest attempt was on a ' + fmtMarks(max) + '-mark sample paper)'}
      </p>

      <dl className="mt-3 grid grid-cols-[auto_1fr] gap-x-3 gap-y-1 border-t border-line pt-3 text-xs">
        <dt className="text-ink-3">Attempts</dt>
        <dd className="text-right text-ink tabular-nums">
          {paper.attempts} <span className="text-ink-3">· {paperBasisShort[paper.number]}</span>
        </dd>
        <dt className="text-ink-3">Average, last 5</dt>
        <dd className="text-right text-ink tabular-nums">{paper.averagePercent != null ? `${fmtPercent(paper.averagePercent)} of max` : '—'}</dd>
        <dt className="text-ink-3">Change</dt>
        <dd className="text-right">
          {paper.improvement != null ? <Delta value={paper.improvement} unit="marks" /> : <span className="text-ink-3">needs 3+ attempts</span>}
        </dd>
      </dl>
      {scale && scale.otherScale.length > 0 && scale.fullScale.length > 0 && paper.improvement != null && (
        <p className="mt-1 text-xs text-ink-3">Change mixes shorter sample papers with full papers.</p>
      )}
      <Link to={paperHubLink[paper.number] ?? '/'} className="mt-auto inline-flex pt-3 text-sm font-medium text-brand hover:underline">
        Practise paper {paper.number} <span aria-hidden="true">&nbsp;→</span>
      </Link>
    </article>
  )
}

export function RecommendationList({ items }: { items: Recommendation[] }) {
  const sorted = [...items].sort((a, b) => a.priority - b.priority)
  if (sorted.length === 0) return <p className="text-sm text-ink-2">No recommendations right now.</p>
  return (
    <ol className="space-y-2">
      {sorted.map((r, i) => (
        <li key={`${r.link}-${i}`}>
          <Link to={r.link} className="group block rounded-lg border border-line px-3 py-2.5 hover:border-brand hover:bg-surface-2">
            <span className="flex items-start gap-2">
              {r.priority === 0 && (
                <Badge tone="bad" className="mt-0.5">
                  Needs attention
                </Badge>
              )}
              <span className="min-w-0 text-sm font-medium text-ink group-hover:text-brand">{r.title}</span>
            </span>
            <span className="mt-0.5 block text-xs text-ink-2">{r.detail}</span>
          </Link>
        </li>
      ))}
    </ol>
  )
}

/**
 * A Hindi word as stored by the typing engine (DevLys 010 keystrokes, ASCII): the Unicode reading first,
 * the raw keys as a small monospace hint (the DevLys font may not be installed).
 */
export function DevlysWord({ keys, empty = '(nothing)' }: { keys: string; empty?: string }) {
  if (!keys) return <span className="text-ink-3 italic">{empty}</span>
  return (
    <span className="inline-flex flex-col leading-tight">
      <span lang="hi" className="font-hindi text-base text-ink">
        {devlysToUnicode(keys)}
      </span>
      <code className="font-mono text-[11px] text-ink-3" title="DevLys 010 keys">
        {keys}
      </code>
    </span>
  )
}

export function EnglishWord({ text, empty = '(nothing)' }: { text: string; empty?: string }) {
  if (!text) return <span className="text-ink-3 italic">{empty}</span>
  return <code className="rounded bg-surface-2 px-1 font-mono text-sm text-ink">{text}</code>
}

export function Section({ title, description, children, actions, className, id }: { title: ReactNode; description?: ReactNode; children: ReactNode; actions?: ReactNode; className?: string; id?: string }) {
  return (
    <section className={cx('min-w-0', className)} aria-labelledby={id}>
      <div className="mb-3 flex flex-wrap items-end justify-between gap-2">
        <div className="min-w-0">
          <h2 id={id} className="text-lg font-semibold text-ink">
            {title}
          </h2>
          {description && <p className="mt-0.5 text-sm text-ink-2">{description}</p>}
        </div>
        {actions}
      </div>
      {children}
    </section>
  )
}

/** Two-state measure switch (e.g. minutes / sessions) as a toggle-button group. */
export function MeasureToggle<T extends string>({ value, onChange, options, label }: { value: T; onChange: (v: T) => void; options: Array<{ value: T; label: string }>; label: string }) {
  return (
    <div role="group" aria-label={label} className="inline-flex rounded-lg border border-line bg-surface-2 p-0.5">
      {options.map((o) => (
        <button
          key={o.value}
          type="button"
          aria-pressed={value === o.value}
          onClick={() => onChange(o.value)}
          className={cx('rounded-md px-2.5 py-1 text-xs font-medium', value === o.value ? 'bg-surface text-ink shadow-sm' : 'text-ink-2 hover:text-ink')}
        >
          {o.label}
        </button>
      ))}
    </div>
  )
}
