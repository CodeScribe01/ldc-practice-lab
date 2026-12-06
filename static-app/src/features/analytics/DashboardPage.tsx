import { useState } from 'react'
import { Link, useSearchParams } from 'react-router'
import { fmtDateTime, fmtMarks, fmtNumber, fmtPercent, fmtRelative, paperName } from '../../lib/format.ts'
import type { Dashboard, HistoryItem, ResumeItem, TypingSummary } from '../../lib/types.ts'
import { Badge, Button, Card, cx, Loading, PageHeader } from '../../ui/primitives.tsx'
import { ColumnChart, DataTable, Figure, type ColumnDatum } from './charts.tsx'
import { paperScale } from './data.ts'
import { historyTypeLabel, modeLabel, PAPER_STATUS_NOTE, resultLink, resumeLink, shortDay } from './labels.ts'
import { LoadError, MeasureToggle, PaperCard, QualifiedBadge, RecommendationList, Section } from './parts.tsx'
import { useDashboard, useOverallAnalytics } from './queries.ts'

const quickActions: Array<{ to: string; label: string; sub: string }> = [
  { to: '/typing/hi', label: 'Hindi typing', sub: 'Paper 1 · DevLys 010' },
  { to: '/typing/en', label: 'English typing', sub: 'Paper 2' },
  { to: '/word', label: 'Word', sub: 'Paper 3 · Hindi efficiency' },
  { to: '/excel', label: 'Excel', sub: 'Paper 4 · English efficiency' },
  { to: '/exam', label: 'Full exam', sub: 'All four papers in order' },
  { to: '/papers', label: 'Papers library', sub: 'Previous, sample and model papers' },
]

export default function DashboardPage() {
  const dash = useDashboard()
  const overall = useOverallAnalytics()
  const [params, setParams] = useSearchParams()
  const welcome = params.get('welcome') === '1'

  if (dash.isPending) return <Loading label="Loading your dashboard…" />
  if (dash.isError) return <LoadError error={dash.error} onRetry={() => dash.refetch()} what="your dashboard" />
  const d = dash.data
  const nothingYet = d.totalPracticeSessions === 0 && d.completedMocks === 0

  return (
    <div className="space-y-8">
      <PageHeader
        title={`Welcome${welcome ? '' : ' back'}, ${d.displayName}`}
        subtitle="Practice for the four papers of the LDC / Junior Assistant Phase-II skill test. Each paper is qualified on its own: marks in one paper never make up for another."
        actions={
          <>
            <Link to="/analytics" className="inline-flex h-10 items-center rounded-lg border border-line-strong bg-surface px-4 text-sm font-medium text-ink hover:bg-surface-2">
              Analytics
            </Link>
            <Link to="/history" className="inline-flex h-10 items-center rounded-lg border border-line-strong bg-surface px-4 text-sm font-medium text-ink hover:bg-surface-2">
              History
            </Link>
          </>
        }
      />

      {welcome && (
        <WelcomeCard
          onDismiss={() => {
            const next = new URLSearchParams(params)
            next.delete('welcome')
            setParams(next, { replace: true })
          }}
        />
      )}

      {d.resume.length > 0 && <ResumeList items={d.resume} />}

      {nothingYet && !welcome && (
        <Card className="border-brand/40">
          <h2 className="text-lg font-semibold text-ink">No attempts yet</h2>
          <p className="mt-1 max-w-2xl text-sm text-ink-2">
            Your marks, speed and progress appear here once you submit a practice paper. Nothing is shown until then. A good first step is a timed typing passage or one Word or Excel paper.
          </p>
          <div className="mt-4 flex flex-wrap gap-2">
            <Link to="/typing/hi" className="inline-flex h-10 items-center rounded-lg bg-brand px-4 text-sm font-medium text-brand-ink hover:brightness-110">
              Start practising
            </Link>
            <Link to="/settings" className="inline-flex h-10 items-center rounded-lg border border-line-strong bg-surface px-4 text-sm font-medium text-ink hover:bg-surface-2">
              Restore a backup
            </Link>
          </div>
        </Card>
      )}

      <Section id="dash-papers" title="Your four papers" description={`Latest marks against each paper's own qualifying mark. ${PAPER_STATUS_NOTE}`}>
        {overall.isPending ? (
          <Loading label="Loading paper status…" />
        ) : (
          <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
            {d.papers.map((p) => (
              <PaperCard key={p.number} paper={p} scale={overall.data ? paperScale(p, overall.data.history) : null} />
            ))}
          </div>
        )}
      </Section>

      <Section id="dash-quick" title="Quick start">
        <nav aria-label="Quick start" className="grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-6">
          {quickActions.map((a) => (
            <Link key={a.to} to={a.to} className="rounded-lg border border-line bg-surface px-3 py-2.5 hover:border-brand hover:bg-surface-2">
              <span className="block text-sm font-medium text-ink">{a.label}</span>
              <span className="block text-xs text-ink-3">{a.sub}</span>
            </Link>
          ))}
        </nav>
      </Section>

      <div className="grid items-start gap-6 lg:grid-cols-2">
        <Card>
          <h2 className="text-lg font-semibold text-ink">Next steps</h2>
          {d.weakest && (
            <div className="mt-3 rounded-lg bg-surface-2 px-3 py-2.5">
              <p className="text-xs font-medium text-ink-3">Weakest paper</p>
              <p className="text-sm font-semibold text-ink">
                Paper {d.weakest.number} · {d.weakest.title}
              </p>
              <p className="text-xs text-ink-2">{d.weakest.reason}</p>
            </div>
          )}
          <div className="mt-3">
            <RecommendationList items={d.recommendations} />
          </div>
        </Card>
        <LatestMock d={d} />
      </div>

      <Section id="dash-typing" title="Typing practice" description="Speed and accuracy are practice measures over all typing modes. Marks are official-style and count correct words only.">
        <div className="grid gap-4 md:grid-cols-2">
          <TypingSummaryCard title="Hindi typing" paper={1} lang="hi" s={d.typing.hindi} max={d.papers.find((p) => p.number === 1)?.maxMarks ?? 25} />
          <TypingSummaryCard title="English typing" paper={2} lang="en" s={d.typing.english} max={d.papers.find((p) => p.number === 2)?.maxMarks ?? 25} />
        </div>
      </Section>

      <div className="grid items-start gap-6 lg:grid-cols-2">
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

function WelcomeCard({ onDismiss }: { onDismiss: () => void }) {
  const steps = [
    { to: '/typing/hi/drills', title: 'Set up Hindi typing', text: 'Paper 1 is typed in the DevLys 010 font. Check the font and the key layout with the drills first.' },
    { to: '/exam', title: 'Try a full exam', text: 'All four papers in the official order, each with its own 10-minute timer.' },
    { to: '/settings', title: 'Keep a backup', text: 'Your progress is saved in this browser. Download a backup file now and then from Settings.' },
  ]
  return (
    <Card className="border-brand/40 bg-brand-soft/40">
      <div className="flex items-start justify-between gap-3">
        <div>
          <h2 className="text-lg font-semibold text-ink">Getting started</h2>
          <p className="mt-1 text-sm text-ink-2">Three things worth doing first. This is an independent practice tool, not an official RSSB service.</p>
        </div>
        <Button variant="ghost" size="sm" onClick={onDismiss}>
          Dismiss
        </Button>
      </div>
      <ol className="mt-4 grid gap-3 md:grid-cols-3">
        {steps.map((s, i) => (
          <li key={s.to}>
            <Link to={s.to} className="block h-full rounded-lg border border-line bg-surface px-4 py-3 hover:border-brand">
              <span className="text-xs font-medium text-ink-3">Step {i + 1}</span>
              <span className="block font-medium text-ink">{s.title}</span>
              <span className="mt-1 block text-sm text-ink-2">{s.text}</span>
            </Link>
          </li>
        ))}
      </ol>
    </Card>
  )
}

const resumeKind: Record<ResumeItem['kind'], string> = { typing: 'Typing', word: 'Word', excel: 'Excel', exam: 'Full exam' }

function ResumeList({ items }: { items: ResumeItem[] }) {
  // Time the list was rendered first; enough to tell whether a time limit has already passed.
  const [openedAt] = useState(() => Date.now())
  return (
    <Section id="dash-resume" title="Continue where you left off">
      <ul className="grid gap-3 md:grid-cols-2">
        {items.map((r) => {
          const deadline = r.deadlineAt ? new Date(r.deadlineAt) : null
          const expired = deadline != null && deadline.getTime() < openedAt
          const kind = r.kind === 'typing' ? (r.language === 'hi' ? 'Hindi typing' : 'English typing') : resumeKind[r.kind]
          return (
            <li key={r.id} className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-line bg-surface px-4 py-3">
              <div className="min-w-0">
                <p className="flex flex-wrap items-center gap-2 text-xs text-ink-3">
                  <Badge tone="brand">{kind}</Badge>
                  <span>{modeLabel(r.mode)}</span>
                  <span>· {r.kind === 'exam' ? 'started' : 'saved'} {fmtRelative(r.lastSavedAt)}</span>
                </p>
                <p className="mt-1 truncate text-sm font-medium text-ink">{r.title}</p>
                {deadline && <p className={cx('text-xs', expired ? 'text-warn' : 'text-ink-2')}>{expired ? `Time ran out at ${fmtDateTime(r.deadlineAt)} — open it to see the result.` : `Time limit ends ${fmtDateTime(r.deadlineAt)}`}</p>}
              </div>
              <Link to={resumeLink(r)} className="inline-flex h-9 items-center rounded-lg bg-brand px-3 text-sm font-medium text-brand-ink hover:brightness-110">
                {expired ? 'Open' : 'Continue'}
                <span className="sr-only">: {r.title}</span>
              </Link>
            </li>
          )
        })}
      </ul>
    </Section>
  )
}

function LatestMock({ d }: { d: Dashboard }) {
  const m = d.latestMock
  return (
    <Card>
      <h2 className="text-lg font-semibold text-ink">Latest full mock</h2>
      {!m ? (
        <div className="mt-2 text-sm text-ink-2">
          <p>No full mock completed yet. A mock runs all four papers in the official order with separate timers, so it is the closest check of exam readiness.</p>
          <Link to="/exam" className="mt-3 inline-flex text-sm font-medium text-brand hover:underline">
            Start a full mock <span aria-hidden="true">&nbsp;→</span>
          </Link>
        </div>
      ) : (
        <>
          <p className="mt-1 flex flex-wrap items-center gap-2 text-sm text-ink-2">
            Completed {fmtDateTime(m.completedAt)}
            {m.qualifiedAll ? (
              <Badge tone="good">
                <span aria-hidden="true">✓</span> Qualified in all four
              </Badge>
            ) : (
              <Badge tone="bad">
                <span aria-hidden="true">✕</span> Not qualified in every paper
              </Badge>
            )}
          </p>
          <table className="mt-3 w-full text-sm">
            <caption className="sr-only">Marks in each paper of the latest mock</caption>
            <thead>
              <tr className="border-b border-line text-left text-xs text-ink-3">
                <th scope="col" className="py-1.5 font-medium">
                  Paper
                </th>
                <th scope="col" className="py-1.5 text-right font-medium">
                  Marks
                </th>
                <th scope="col" className="py-1.5 pl-3 text-right font-medium">
                  Status
                </th>
              </tr>
            </thead>
            <tbody>
              {m.papers.map((p) => (
                <tr key={p.paperNumber} className="border-b border-line last:border-0">
                  <th scope="row" className="py-1.5 text-left font-normal text-ink">
                    {paperName[p.paperNumber] ?? `Paper ${p.paperNumber}`}
                  </th>
                  <td className="py-1.5 text-right text-ink tabular-nums">
                    {fmtMarks(p.marks)}
                    {p.maxMarks != null && <span className="text-ink-3"> / {fmtMarks(p.maxMarks)}</span>}
                  </td>
                  <td className="py-1.5 pl-3 text-right">
                    <QualifiedBadge qualified={p.qualified} />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          <dl className="mt-3 flex flex-wrap gap-x-6 gap-y-1 text-sm">
            <div>
              <dt className="inline text-ink-3">Mocks completed: </dt>
              <dd className="inline font-medium text-ink">{d.completedMocks}</dd>
            </div>
            <div>
              <dt className="inline text-ink-3">Qualifying streak: </dt>
              <dd className="inline font-medium text-ink">
                {d.qualifyingStreak} {d.qualifyingStreak === 1 ? 'mock' : 'mocks'} in a row with all four papers qualified
              </dd>
            </div>
          </dl>
          <Link to={`/exam/${m.id}/result`} className="mt-3 inline-flex text-sm font-medium text-brand hover:underline">
            View mock result <span aria-hidden="true">&nbsp;→</span>
          </Link>
        </>
      )}
    </Card>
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
          <Link to={`/typing/${lang}`} className="mt-2 inline-flex font-medium text-brand hover:underline">
            Type a passage <span aria-hidden="true">&nbsp;→</span>
          </Link>
        </div>
      ) : (
        <>
          <dl className="mt-3 grid grid-cols-3 gap-3">
            <div>
              <dt className="text-xs text-ink-3">Latest net speed</dt>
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
            <dt className="text-ink-2">Average net speed, last 5 attempts</dt>
            <dd className="text-right text-ink tabular-nums">{fmtNumber(s.averageNetWpm)} WPM</dd>
            <dt className="text-ink-2">Average accuracy, last 5 attempts</dt>
            <dd className="text-right text-ink tabular-nums">{fmtPercent(s.averageAccuracy)}</dd>
            <dt className="text-ink-2">Best net speed</dt>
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
        <Link to="/typing/hi" className="font-medium text-brand hover:underline">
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
            {fmtNumber(it.netWpm)} net WPM · {fmtPercent(it.accuracy)} accuracy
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
