/** Practice activity, typing summaries and recent attempts (shown on the Progress page). */
import { useState } from 'react'
import { Link } from 'react-router'
import { fmtMarks, fmtNumber, fmtPercent, fmtRelative } from '../../lib/format.ts'
import type { Dashboard, HistoryItem, TypingSummary } from '../../lib/types.ts'
import { Badge, Card, Loading } from '../../ui/primitives.tsx'
import { ColumnChart, DataTable, Figure, type ColumnDatum } from './charts.tsx'
import { historyTypeLabel, modeLabel, resultLink, shortDay } from './labels.ts'
import { LoadError, MeasureToggle, QualifiedBadge, Section } from './parts.tsx'
import { useDashboard } from './queries.ts'

export function PracticeActivity() {
  const dash = useDashboard()
  if (dash.isPending) return <Loading label="Loading activity…" />
  if (dash.isError) return <LoadError error={dash.error} onRetry={() => dash.refetch()} what="your activity" />
  const d = dash.data
  return (
    <div className="space-y-8">
      <Section id="progress-typing" title="Typing practice" description="Speed and accuracy are practice measures over all typing modes. Marks are official-style and count correct words only.">
        <div className="grid gap-4 md:grid-cols-2">
          <TypingSummaryCard title="Hindi typing" paper={1} lang="hi" s={d.typing.hindi} max={d.papers.find((p) => p.number === 1)?.maxMarks ?? 25} />
          <TypingSummaryCard title="English typing" paper={2} lang="en" s={d.typing.english} max={d.papers.find((p) => p.number === 2)?.maxMarks ?? 25} />
        </div>
      </Section>
      <div className="grid items-start gap-6 xl:grid-cols-2">
        <Card>
          <ActivityChart activity={d.activity} />
        </Card>
        <Card>
          <h2 className="text-lg font-semibold text-ink">Recent activity</h2>
          <RecentList items={d.recent} />
        </Card>
      </div>
    </div>
  )
}

function TypingSummaryCard({ title, paper, lang, s, max }: { title: string; paper: number; lang: 'hi' | 'en'; s: TypingSummary; max: number }) {
  return (
    <Card as="article">
      <div className="flex items-baseline justify-between gap-2">
        <h3 className="font-semibold text-ink">
          {title} <span className="text-sm font-normal text-ink-3">· Paper {paper}</span>
        </h3>
        <span className="text-xs text-ink-3">
          {s.attempts} {s.attempts === 1 ? 'attempt' : 'attempts'}
        </span>
      </div>
      {s.attempts === 0 ? (
        <div className="mt-2 text-sm text-ink-2">
          <p>No {title} attempts yet.</p>
          <Link to={`/practice/${lang}`} className="mt-2 inline-flex font-medium text-brand hover:underline">
            Type a passage <span aria-hidden="true">&nbsp;→</span>
          </Link>
        </div>
      ) : (
        <>
          <dl className="mt-3 grid grid-cols-3 gap-3">
            <div>
              <dt className="text-xs text-ink-3">Latest correct-word speed</dt>
              <dd className="text-lg font-semibold whitespace-nowrap text-ink sm:text-xl">
                {fmtNumber(s.latestNetWpm)} <span className="text-sm font-normal text-ink-3">WPM</span>
              </dd>
            </div>
            <div>
              <dt className="text-xs text-ink-3">Latest accuracy</dt>
              <dd className="text-lg font-semibold whitespace-nowrap text-ink sm:text-xl">{fmtPercent(s.latestAccuracy)}</dd>
            </div>
            <div>
              <dt className="text-xs text-ink-3">Latest marks</dt>
              <dd className="text-lg font-semibold whitespace-nowrap text-ink sm:text-xl">
                {s.latestMarks != null ? (
                  <>
                    {fmtMarks(s.latestMarks)} <span className="text-sm font-normal text-ink-3">/ {fmtMarks(max)}</span>
                  </>
                ) : (
                  <span className="text-sm font-normal text-ink-2" title="The latest attempt was a short passage; its marks are not comparable with the full paper.">
                    Short passage
                  </span>
                )}
              </dd>
            </div>
          </dl>
          <dl className="mt-3 grid grid-cols-[1fr_auto] gap-x-3 gap-y-1 border-t border-line pt-3 text-sm">
            <dt className="text-ink-2">Average correct-word speed, last 5 attempts</dt>
            <dd className="text-right text-ink tabular-nums">{fmtNumber(s.averageNetWpm)} WPM</dd>
            <dt className="text-ink-2">Average accuracy, last 5 attempts</dt>
            <dd className="text-right text-ink tabular-nums">{fmtPercent(s.averageAccuracy)}</dd>
            <dt className="text-ink-2">Best correct-word speed</dt>
            <dd className="text-right text-ink tabular-nums">{fmtNumber(s.bestNetWpm)} WPM</dd>
          </dl>
          <Link to={`/analytics?tab=${lang}`} className="mt-3 inline-flex text-sm font-medium text-brand hover:underline">
            Mistakes and trends <span aria-hidden="true">&nbsp;→</span>
          </Link>
        </>
      )}
    </Card>
  )
}

type Measure = 'minutes' | 'sessions'

function ActivityChart({ activity }: { activity: Dashboard['activity'] }) {
  const [measure, setMeasure] = useState<Measure>('minutes')
  const sessions = activity.reduce((a, d) => a + d.sessions, 0)
  const minutes = activity.reduce((a, d) => a + d.minutes, 0)
  const days = activity.filter((d) => d.sessions > 0).length
  const fmtMin = (v: number) => fmtNumber(v, 1)
  const data: ColumnDatum[] = activity.map((d) => ({
    key: d.date,
    label: shortDay(d.date),
    value: measure === 'minutes' ? d.minutes : d.sessions,
    tip: {
      title: new Date(d.date + 'T00:00:00Z').toLocaleDateString('en-IN', { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'UTC' }),
      value: measure === 'minutes' ? `${fmtMin(d.minutes)} active min` : `${d.sessions} ${d.sessions === 1 ? 'session' : 'sessions'}`,
      lines: [measure === 'minutes' ? `${d.sessions} ${d.sessions === 1 ? 'session' : 'sessions'}` : `${fmtMin(d.minutes)} active min`],
    },
  }))
  const first = activity[0]?.date
  const last = activity.at(-1)?.date
  return (
    <Figure
      level={2}
      title={`Practice activity, last ${activity.length} days`}
      description={
        sessions > 0
          ? `${sessions} ${sessions === 1 ? 'session' : 'sessions'} · ${fmtMin(minutes)} active minutes · practised on ${days} of ${activity.length} days`
          : undefined
      }
      actions={
        sessions > 0 ? (
          <MeasureToggle
            label="Measure"
            value={measure}
            onChange={setMeasure}
            options={[
              { value: 'minutes', label: 'Minutes' },
              { value: 'sessions', label: 'Sessions' },
            ]}
          />
        ) : undefined
      }
      table={
        sessions > 0 ? (
          <DataTable
            caption="Practice activity per day"
            rows={activity.filter((a) => a.sessions > 0)}
            rowKey={(r) => r.date}
            columns={[
              { header: 'Day (UTC)', cell: (r) => shortDay(r.date) },
              { header: 'Sessions', cell: (r) => r.sessions, numeric: true },
              { header: 'Active minutes', cell: (r) => fmtMin(r.minutes), numeric: true },
            ]}
          />
        ) : undefined
      }
    >
      {sessions === 0 ? (
        <p className="rounded-lg border border-dashed border-line-strong px-4 py-8 text-center text-sm text-ink-2">
          No submitted attempts between {first ? shortDay(first) : '—'} and {last ? shortDay(last) : '—'}.
        </p>
      ) : (
        <>
          <ColumnChart data={data} format={(v) => (measure === 'minutes' ? fmtNumber(v, 0) : String(v))} ariaLabel={`${measure === 'minutes' ? 'Active minutes' : 'Sessions'} per day`} tickEvery={7} />
          <p className="mt-1 text-xs text-ink-3">Submitted typing, Word and Excel attempts (including papers inside full mocks), by day of submission in UTC. Table lists days with practice only.</p>
        </>
      )}
    </Figure>
  )
}

function RecentList({ items }: { items: HistoryItem[] }) {
  if (items.length === 0)
    return (
      <p className="mt-2 text-sm text-ink-2">
        Nothing submitted yet.{' '}
        <Link to="/practice" className="font-medium text-brand hover:underline">
          Start practising
        </Link>
      </p>
    )
  return (
    <>
      <ul className="mt-2 divide-y divide-line">
        {items.map((it) => (
          <li key={`${it.type}-${it.id}`} className="py-2.5">
            <RecentRow it={it} />
          </li>
        ))}
      </ul>
      <Link to="/history" className="mt-2 inline-flex text-sm font-medium text-brand hover:underline">
        Full history <span aria-hidden="true">&nbsp;→</span>
      </Link>
    </>
  )
}

function RecentRow({ it }: { it: HistoryItem }) {
  const short = it.type === 'typing' && it.fullLength === false
  return (
    <div className="flex flex-wrap items-start justify-between gap-x-3 gap-y-1">
      <div className="min-w-0 flex-1">
        <p className="flex flex-wrap items-center gap-1.5 text-xs text-ink-3">
          <span className="font-medium text-ink-2">{historyTypeLabel(it)}</span>
          <span>· {modeLabel(it.mode)}</span>
          <span>· {it.at ? fmtRelative(it.at) : 'not completed'}</span>
          {short && <Badge>Short passage</Badge>}
        </p>
        <Link to={resultLink(it)} className="line-clamp-2 block text-sm font-medium text-ink hover:text-brand hover:underline">
          {it.title}
        </Link>
        {it.type === 'typing' && it.netWpm != null && (
          <p className="text-xs text-ink-2">
            {fmtNumber(it.netWpm)} correct WPM · {fmtPercent(it.accuracy)} accuracy
          </p>
        )}
      </div>
      <div className="flex shrink-0 flex-col items-end gap-1">
        {it.type !== 'exam' && (
          <span className="text-sm font-semibold text-ink tabular-nums">
            {fmtMarks(it.marks)}
            <span className="font-normal text-ink-3"> / {fmtMarks(it.max)}</span>
          </span>
        )}
        {it.type === 'exam' ? (
          it.qualified == null ? (
            <Badge>Not completed</Badge>
          ) : it.qualified ? (
            <Badge tone="good">
              <span aria-hidden="true">✓</span> All four qualified
            </Badge>
          ) : (
            <Badge tone="bad">
              <span aria-hidden="true">✕</span> Not all qualified
            </Badge>
          )
        ) : (
          <QualifiedBadge qualified={it.qualified} na={short} naLabel="Not comparable" />
        )}
      </div>
    </div>
  )
}
