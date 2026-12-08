import { useQuery } from '@tanstack/react-query'
import { useState } from 'react'
import { Link, useSearchParams } from 'react-router'
import { get } from '../../lib/api.ts'
import { countdownText, parseExamWindow, windowLabel, windowStatus } from '../../lib/examWindow.ts'
import { fmtDateTime, fmtMarks, fmtRelative, paperName } from '../../lib/format.ts'
import { useExamCycle } from '../../lib/queries.ts'
import type { Dashboard, PaperListItem, PaperState, ResumeItem } from '../../lib/types.ts'
import { Icon } from '../../ui/icons.tsx'
import { Alert, Badge, Button, Card, cx, Loading } from '../../ui/primitives.tsx'
import { LevelMeter } from '../practice/LevelMeter.tsx'
import { bestOf, groupPapers, levelLabel, MODE_KEY, nextSet, PAPER_KEYS, PAPERS, recommendedLevel, setLabel, type PaperInfo } from '../practice/levels.ts'
import { useStartEfficiency, useStartTyping } from '../../lib/startAttempt.ts'
import { MarksMeter } from './charts.tsx'
import { paperScale } from './data.ts'
import { modeLabel, resumeLink } from './labels.ts'
import { LoadError, QualifiedBadge, RecommendationList } from './parts.tsx'
import { useDashboard, useOverallAnalytics } from './queries.ts'

const infoByNumber = Object.fromEntries(PAPER_KEYS.map((k) => [PAPERS[k].number, PAPERS[k]])) as Record<number, PaperInfo>

/** Home: how close the user is to qualifying in each paper, and the one thing to do next. */
export default function DashboardPage() {
  const dash = useDashboard()
  const overall = useOverallAnalytics()
  const papers = useQuery({ queryKey: ['papers', 'all'], queryFn: ({ signal }) => get<PaperListItem[]>('/papers', signal) })
  const [params, setParams] = useSearchParams()
  const welcome = params.get('welcome') === '1'

  if (dash.isPending) return <Loading label="Loading your home page…" />
  if (dash.isError) return <LoadError error={dash.error} onRetry={() => dash.refetch()} what="your home page" />
  const d = dash.data
  const byNumber = (n: number) => (papers.data ?? []).filter((p) => p.paperNumber === n && !p.slug.startsWith('lesson-'))

  return (
    <div className="space-y-8">
      <Hero d={d} welcome={welcome} />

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

      <section aria-labelledby="home-papers">
        <div className="mb-3 flex flex-wrap items-baseline justify-between gap-2">
          <h2 id="home-papers" className="text-lg font-semibold text-ink">
            Your four papers
          </h2>
          <p className="text-sm text-ink-3">Latest marks against the qualifying mark. One paper's marks never make up for another's.</p>
        </div>
        <div className="grid gap-4 sm:grid-cols-2 2xl:grid-cols-4">
          {d.papers.map((p) => (
            <PaperTile
              key={p.number}
              paper={p}
              list={byNumber(p.number)}
              latestMax={overall.data ? paperScale(p, overall.data.history).latestMax : p.maxMarks}
            />
          ))}
        </div>
      </section>

      <div className="grid items-start gap-6 xl:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]">
        <NextStep d={d} papers={papers.data} />
        <LatestMock d={d} />
      </div>
    </div>
  )
}

function Hero({ d, welcome }: { d: Dashboard; welcome: boolean }) {
  const cycle = useExamCycle()
  const [now] = useState(() => new Date())
  const text = cycle.data?.config.examDates ?? null
  const w = parseExamWindow(text)
  const status = w ? windowStatus(w, now) : null
  const qualifying = d.papers.filter((p) => p.latestQualified === true).length
  const spec = cycle.data?.config.papers[0]

  return (
    <section aria-labelledby="home-title" className="grid gap-6 rounded-2xl border border-line bg-surface p-6 sm:p-8 lg:grid-cols-[minmax(0,1fr)_auto] lg:items-center">
      <div className="min-w-0">
        <p className="text-sm font-medium text-ink-3">
          {welcome ? 'Welcome' : 'Welcome back'}, {d.displayName}
        </p>
        <h1 id="home-title" className="mt-1 text-3xl font-semibold tracking-tight text-ink sm:text-4xl">
          {status?.state === 'before' ? (
            <>
              <span className="text-brand tabular-nums">{status.days}</span> {status.days === 1 ? 'day' : 'days'} to the exam
            </>
          ) : status ? (
            countdownText(status)
          ) : (
            'Phase-II skill test practice'
          )}
        </h1>
        <p className="mt-2 max-w-2xl text-ink-2">
          {w ? `Exam window ${windowLabel(w)}. ` : text ? `Exam dates: ${text}. ` : ''}
          {spec
            ? `Every paper is qualified on its own: ${fmtMarks(spec.qualifyingMarks)} of ${fmtMarks(spec.maxMarks)} marks in each.`
            : 'Every paper is qualified on its own.'}
        </p>
      </div>
      <div className="rounded-xl bg-surface-2 px-5 py-4">
        <p className="text-xs font-semibold tracking-wider text-ink-3 uppercase">Qualifying now</p>
        <p className="mt-1 text-3xl font-semibold text-ink tabular-nums">
          {qualifying} <span className="text-lg font-normal text-ink-3">of {d.papers.length} papers</span>
        </p>
        <ul className="mt-3 flex gap-2" aria-label="Latest result in each paper">
          {d.papers.map((p) => {
            const state = p.latestQualified == null ? 'none' : p.latestQualified ? 'yes' : 'no'
            return (
              <li
                key={p.number}
                title={`Paper ${p.number}: ${state === 'none' ? 'not attempted' : state === 'yes' ? 'qualifying' : 'below the qualifying mark'}`}
                className={cx(
                  'inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-xs font-semibold',
                  state === 'yes' ? 'bg-good-soft text-good' : state === 'no' ? 'bg-bad-soft text-bad' : 'bg-surface text-ink-3',
                )}
              >
                P{p.number}
                <span aria-hidden="true">{state === 'yes' ? '✓' : state === 'no' ? '✕' : '–'}</span>
                <span className="sr-only">{state === 'none' ? 'not attempted' : state === 'yes' ? 'qualifying' : 'below the qualifying mark'}</span>
              </li>
            )
          })}
        </ul>
      </div>
    </section>
  )
}

/** One paper: latest marks with the qualifying tick, best marks, and sets cleared per level. */
function PaperTile({ paper, list, latestMax }: { paper: PaperState; list: PaperListItem[]; latestMax: number }) {
  const info = infoByNumber[paper.number]
  const attempted = paper.attempts > 0 && paper.latestMarks != null
  const best = bestOf(list, paper.maxMarks)
  const { levels } = groupPapers(list)
  const sampleScale = attempted && latestMax !== paper.maxMarks
  const gap = attempted && paper.latestMarks != null ? Math.max(0, paper.qualifyingMarks * (latestMax / paper.maxMarks) - paper.latestMarks) : null

  return (
    <article aria-labelledby={`tile-${paper.number}`} className="flex flex-col rounded-xl border border-line bg-surface p-5">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="text-xs font-medium text-ink-3">Paper {paper.number}</p>
          <h3 id={`tile-${paper.number}`} className="font-semibold text-ink">
            {info?.name ?? paper.title}
          </h3>
        </div>
        {!attempted ? (
          <Badge>Not tried</Badge>
        ) : paper.latestQualified ? (
          <Badge tone="good">
            <Icon name="check" className="h-3 w-3" /> Qualifying
          </Badge>
        ) : (
          <Badge tone="warn">{gap != null && gap > 0 ? `${fmtMarks(gap)} to go` : 'Below qualifying'}</Badge>
        )}
      </div>

      <div className="mt-4 flex items-baseline gap-1.5">
        <span className="text-3xl font-semibold text-ink tabular-nums">{attempted ? fmtMarks(paper.latestMarks) : '—'}</span>
        <span className="text-sm text-ink-3">/ {fmtMarks(latestMax)} latest</span>
        <span className="ml-auto text-sm text-ink-2">
          Best <span className="font-semibold text-ink tabular-nums">{best != null ? fmtMarks(best) : '—'}</span>
        </span>
      </div>
      <div className="mt-2.5">
        <MarksMeter marks={attempted ? paper.latestMarks : null} max={latestMax} qualifying={paper.qualifyingMarks * (latestMax / paper.maxMarks)} />
      </div>
      <p className="mt-1.5 text-xs text-ink-3">
        Tick = qualifying mark{sampleScale ? ` (latest was a ${fmtMarks(latestMax)}-mark sample)` : ` ${fmtMarks(paper.qualifyingMarks)}`}. Best counts full papers only.
      </p>

      <dl className="mt-4 grid grid-cols-3 gap-2 border-t border-line pt-3">
        {levels.map((g) => (
          <div key={g.level} className="min-w-0">
            <dt className="flex items-center gap-1.5 text-xs text-ink-3">
              <LevelMeter level={g.level} />
              {levelLabel[g.level]}
            </dt>
            <dd className="mt-0.5 text-sm font-medium text-ink tabular-nums">{g.sets.length ? `${g.cleared}/${g.sets.length}` : '—'}</dd>
          </div>
        ))}
      </dl>

      <Link to={`/practice/${info?.key ?? ''}`} className="mt-4 inline-flex items-center gap-1 text-sm font-medium text-brand hover:underline">
        Practise {info?.short ?? `paper ${paper.number}`} <Icon name="arrow" className="h-4 w-4" />
      </Link>
    </article>
  )
}

/** The single most useful next step: the weakest paper, at its recommended level, on its next set. */
function NextStep({ d, papers }: { d: Dashboard; papers: PaperListItem[] | undefined }) {
  const typing = useStartTyping()
  const efficiency = useStartEfficiency()
  const number = d.weakest?.number ?? d.papers.find((p) => p.attempts === 0)?.number ?? 1
  const info = infoByNumber[number] ?? PAPERS.hi
  const { levels } = groupPapers((papers ?? []).filter((p) => p.paperNumber === number))
  const level = recommendedLevel(levels)
  const group = levels.find((g) => g.level === level)
  const next = group ? nextSet(group) : null
  const mode = localStorage.getItem(MODE_KEY) === 'exam' ? 'exam' : 'practice'
  const start = () => {
    if (!next) return
    if (info.kind === 'typing') typing.mutate({ paperSlug: next.set.paper.slug, mode })
    else efficiency.mutate({ paperSlug: next.set.paper.slug, mode: mode === 'exam' ? 'exam' : 'guided' })
  }
  const error = (typing.error ?? efficiency.error) as Error | null
  const others = d.recommendations.filter((r) => !r.link.includes(info.key)).slice(0, 3)

  return (
    <Card className="p-6">
      <p className="text-xs font-semibold tracking-wider text-brand uppercase">Do this next</p>
      <h2 className="mt-1 text-xl font-semibold text-ink">
        {info.name}
        {next && level && (
          <span className="text-ink-2">
            {' '}
            · {levelLabel[level]} {setLabel(next.set.number).toLowerCase()}
          </span>
        )}
      </h2>
      <p className="mt-1.5 text-sm text-ink-2">
        {d.weakest?.number === number ? d.weakest.reason : `You have not tried Paper ${number} yet.`}
        {next && level && group && ` ${group.cleared} of ${group.sets.length} ${levelLabel[level]} sets cleared so far.`}
      </p>
      {error && (
        <Alert tone="bad" className="mt-3">
          {error.message}
        </Alert>
      )}
      <div className="mt-4 flex flex-wrap gap-2">
        {next ? (
          <Button size="lg" busy={typing.isPending || efficiency.isPending} onClick={start}>
            {next.reason === 'start' ? 'Start' : 'Retry'} {setLabel(next.set.number).toLowerCase()}
            <Icon name="arrow" className="h-4 w-4" />
          </Button>
        ) : null}
        <Link
          to={`/practice/${info.key}`}
          className={cx(
            'inline-flex items-center rounded-lg px-5 text-sm font-medium',
            next ? 'h-12 border border-line-strong bg-surface text-ink hover:bg-surface-2' : 'h-12 bg-brand text-brand-ink hover:brightness-110',
          )}
        >
          {next ? 'See all levels' : `Practise ${info.short}`}
        </Link>
      </div>
      {next && <p className="mt-2 text-xs text-ink-3">Starts in {mode === 'exam' ? 'exam conditions' : info.kind === 'typing' ? 'practice mode' : 'guided practice'} — change this on the Practice page.</p>}

      {others.length > 0 && (
        <div className="mt-6 border-t border-line pt-4">
          <h3 className="mb-2 text-sm font-semibold text-ink">Also worth doing</h3>
          <RecommendationList items={others} />
        </div>
      )}
    </Card>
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
    <section aria-labelledby="dash-resume">
      <h2 id="dash-resume" className="mb-3 text-lg font-semibold text-ink">
        Continue where you left off
      </h2>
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
    </section>
  )
}

function LatestMock({ d }: { d: Dashboard }) {
  const m = d.latestMock
  return (
    <Card className="p-6">
      <p className="text-xs font-semibold tracking-wider text-ink-3 uppercase">Last mock exam</p>
      {!m ? (
        <div className="mt-2 text-sm text-ink-2">
          <p>No full mock completed yet. A mock runs all four papers in the official order with separate timers, so it is the closest check of exam readiness.</p>
          <Link to="/exam" className="mt-4 inline-flex h-10 items-center rounded-lg bg-brand px-4 text-sm font-medium text-brand-ink hover:brightness-110">
            Start a mock exam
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
          <div className="mt-4 flex flex-wrap gap-2">
            <Link to={`/exam/${m.id}/result`} className="inline-flex h-10 items-center rounded-lg border border-line-strong bg-surface px-4 text-sm font-medium text-ink hover:bg-surface-2">
              Result sheet
            </Link>
            <Link to="/exam" className="inline-flex h-10 items-center rounded-lg px-3 text-sm font-medium text-brand hover:bg-brand-soft">
              New mock exam
            </Link>
          </div>
        </>
      )}
    </Card>
  )
}

