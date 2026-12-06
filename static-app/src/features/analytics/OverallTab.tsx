import { useState } from 'react'
import { Link } from 'react-router'
import { fmtDate, fmtDateTime, fmtMarks, fmtNumber, fmtPercent, paperName } from '../../lib/format.ts'
import type { OverallAnalytics, PaperState } from '../../lib/types.ts'
import { Badge, Card, cx, Loading } from '../../ui/primitives.tsx'
import { ColumnChart, DataTable, Figure, MeterList, ThresholdKey, Tile, TrendChart, type ColumnDatum, type TrendPoint } from './charts.tsx'
import { fillWeeks, marksTicks, paperScale, type MarksRow } from './data.ts'
import { humanize, PAPER_STATUS_NOTE, paperBasis, paperHubLink, shortDay } from './labels.ts'
import { LoadError, MeasureToggle, PaperCard, QualifiedBadge, RecommendationList, Section } from './parts.tsx'
import { useOverallAnalytics, useSkills } from './queries.ts'

export default function OverallTab() {
  const q = useOverallAnalytics()
  if (q.isPending) return <Loading label="Loading overall analytics…" />
  if (q.isError) return <LoadError error={q.error} onRetry={() => q.refetch()} what="overall analytics" />
  const o = q.data
  const empty = o.history.length === 0 && o.mocks.length === 0 && o.weekly.length === 0

  return (
    <div className="space-y-10">
      {empty && (
        <Card className="border-brand/40">
          <h2 className="text-lg font-semibold text-ink">Nothing to analyse yet</h2>
          <p className="mt-1 text-sm text-ink-2">Charts appear after you submit attempts. Every figure on this page is calculated from your own submitted work; nothing is estimated.</p>
          <Link to="/typing/hi" className="mt-3 inline-flex h-10 items-center rounded-lg bg-brand px-4 text-sm font-medium text-brand-ink hover:brightness-110">
            Start practising
          </Link>
        </Card>
      )}

      <Section id="ov-status" title="Paper status" description={`Each paper must be qualified separately: marks in one paper do not compensate for another. ${PAPER_STATUS_NOTE}`}>
        <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
          {o.papers.map((p) => (
            <PaperCard key={p.number} paper={p} scale={paperScale(p, o.history)} />
          ))}
        </div>
      </Section>

      {!empty && (
        <>
          <Section id="ov-history" title="Marks per attempt, by paper" description="One chart per paper, each on its own marks scale with that paper's qualifying mark.">
            <div className="grid gap-6 md:grid-cols-2">
              {o.papers.map((p) => (
                <Card key={p.number}>
                  <PaperHistory paper={p} history={o.history} />
                </Card>
              ))}
            </div>
          </Section>

          <Section id="ov-mocks" title="Full mock tests" description="Completed mocks, newest first. A mock is passed only when all four papers reach their qualifying marks.">
            <Mocks o={o} />
          </Section>

          <Section id="ov-weekly" title="Weekly practice">
            <Card>
              <Weekly weekly={o.weekly} />
            </Card>
          </Section>
        </>
      )}

      <div className={cx('grid gap-6', !empty && 'lg:grid-cols-2')}>
        {!empty && (
          <Section id="ov-skills" title="Weakest Word and Excel operations" description="Share of available marks earned per operation, over your last 10 submitted Word and Excel papers.">
            <Card>
              <WeakSkills rows={o.weakestSkills} />
            </Card>
          </Section>
        )}
        <Section id="ov-recs" title="Recommendations">
          <Card>
            <RecommendationList items={o.recommendations} />
          </Card>
        </Section>
      </div>
    </div>
  )
}

function PaperHistory({ paper, history }: { paper: PaperState; history: MarksRow[] }) {
  const scale = paperScale(paper, history)
  const rows = history.filter((h) => h.paper === paper.number)
  const plotted = scale.fullScale
  const title = paperName[paper.number] ?? `Paper ${paper.number}`
  const points: TrendPoint[] = plotted.map((r, i) => ({
    n: i + 1,
    value: r.marks,
    tip: {
      title: `Attempt ${i + 1} · ${fmtDateTime(r.date)}`,
      value: `${fmtMarks(r.marks)} / ${fmtMarks(r.max)} marks`,
      lines: [r.qualified ? 'Qualified' : 'Below the qualifying mark'],
    },
  }))
  const table = (
    <DataTable
      caption={`${title}: marks per attempt`}
      rows={rows}
      rowKey={(r, i) => `${r.date}-${i}`}
      columns={[
        { header: 'Date', cell: (r) => fmtDateTime(r.date) },
        { header: 'Marks', cell: (r) => `${fmtMarks(r.marks)} / ${fmtMarks(r.max)}`, numeric: true },
        { header: 'Status', cell: (r) => <QualifiedBadge qualified={r.qualified} /> },
      ]}
    />
  )
  return (
    <Figure
      title={title}
      description={`${rows.length} ${rows.length === 1 ? 'attempt' : 'attempts'} · ${paperBasis[paper.number]}`}
      legend={plotted.length >= 2 ? <ThresholdKey>Qualifying mark ({fmtMarks(scale.qualifying)})</ThresholdKey> : undefined}
      table={rows.length > 0 ? table : undefined}
    >
      {rows.length === 0 ? (
        <p className="rounded-lg border border-dashed border-line-strong px-4 py-8 text-center text-sm text-ink-2">
          No attempts yet.{' '}
          <Link to={paperHubLink[paper.number] ?? '/'} className="font-medium text-brand hover:underline">
            Practise paper {paper.number}
          </Link>
        </p>
      ) : plotted.length < 2 ? (
        <div className="rounded-lg bg-surface-2 px-4 py-5 text-sm text-ink-2">
          {plotted.length === 1 ? (
            <p>
              One attempt on the {fmtMarks(paper.maxMarks)}-mark paper so far:{' '}
              <span className="font-semibold text-ink">
                {fmtMarks(plotted[0].marks)} / {fmtMarks(plotted[0].max)}
              </span>{' '}
              on {fmtDate(plotted[0].date)}. A trend line needs at least two.
            </p>
          ) : (
            <p>No attempt on the full {fmtMarks(paper.maxMarks)}-mark paper yet, so there is nothing to plot on this scale.</p>
          )}
        </div>
      ) : (
        <TrendChart
          points={points}
          domain={[0, paper.maxMarks]}
          ticks={marksTicks(paper.maxMarks)}
          format={fmtMarks}
          reference={{ value: scale.qualifying }}
          ariaLabel={`${title}: marks per attempt`}
          height={200}
        />
      )}
      {scale.otherScale.length > 0 && (
        <p className="mt-2 text-xs text-ink-3">
          {scale.otherScale.length} {scale.otherScale.length === 1 ? 'attempt was' : 'attempts were'} on a {[...new Set(scale.otherScale.map((r) => fmtMarks(r.max)))].join('/')}-mark sample paper:
          listed in the table, not plotted on the {fmtMarks(paper.maxMarks)}-mark scale.
        </p>
      )}
    </Figure>
  )
}

function Mocks({ o }: { o: OverallAnalytics }) {
  if (o.mocks.length === 0)
    return (
      <Card>
        <p className="text-sm text-ink-2">
          No completed mock yet.{' '}
          <Link to="/exam" className="font-medium text-brand hover:underline">
            Take a full mock
          </Link>{' '}
          to see all four papers under exam conditions.
        </p>
      </Card>
    )
  const mocks = [...o.mocks].sort((a, b) => b.completedAt.localeCompare(a.completedAt))
  const passed = o.mocks.filter((m) => m.qualifiedAll).length
  return (
    <div className="space-y-4">
      <div className="grid gap-4 sm:grid-cols-3">
        <Tile label="Mocks completed" value={o.mocks.length} />
        <Tile label="Qualified in all four papers" value={`${passed} of ${o.mocks.length}`} />
        <Tile label="Current qualifying streak" value={o.qualifyingStreak} sub="Most recent mocks in a row with all four papers qualified" />
      </div>
      <Card className="p-0">
        <div className="overflow-x-auto">
          <table className="w-full min-w-max text-sm">
            <caption className="sr-only">Completed mock tests with marks per paper</caption>
            <thead>
              <tr className="border-b border-line text-left text-xs text-ink-3">
                <th scope="col" className="px-4 py-2 font-medium">
                  Completed
                </th>
                {[1, 2, 3, 4].map((n) => (
                  <th key={n} scope="col" className="px-3 py-2 text-right font-medium">
                    Paper {n} marks
                  </th>
                ))}
                <th scope="col" className="px-3 py-2 font-medium">
                  Outcome
                </th>
                <th scope="col" className="px-4 py-2">
                  <span className="sr-only">Result</span>
                </th>
              </tr>
            </thead>
            <tbody>
              {mocks.map((m) => (
                <tr key={m.id} className="border-b border-line last:border-0">
                  <th scope="row" className="px-4 py-2 text-left font-normal whitespace-nowrap text-ink">
                    {fmtDateTime(m.completedAt)}
                  </th>
                  {[1, 2, 3, 4].map((n) => {
                    const p = m.papers.find((x) => x.paperNumber === n)
                    return (
                      <td key={n} className="px-3 py-2 text-right whitespace-nowrap text-ink tabular-nums">
                        {fmtMarks(p?.marks)}{' '}
                        {p?.qualified == null ? null : p.qualified ? (
                          <span className="text-good" title="Qualified">
                            <span aria-hidden="true">✓</span>
                            <span className="sr-only">qualified</span>
                          </span>
                        ) : (
                          <span className="text-bad" title="Below the qualifying mark">
                            <span aria-hidden="true">✕</span>
                            <span className="sr-only">below the qualifying mark</span>
                          </span>
                        )}
                      </td>
                    )
                  })}
                  <td className="px-3 py-2">
                    {m.qualifiedAll ? (
                      <Badge tone="good">
                        <span aria-hidden="true">✓</span> All four qualified
                      </Badge>
                    ) : (
                      <Badge tone="bad">
                        <span aria-hidden="true">✕</span> Not all qualified
                      </Badge>
                    )}
                  </td>
                  <td className="px-4 py-2 text-right">
                    <Link to={`/exam/${m.id}/result`} className="font-medium text-brand hover:underline">
                      Result<span className="sr-only"> of the mock completed {fmtDateTime(m.completedAt)}</span>
                    </Link>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Card>
    </div>
  )
}

type Measure = 'sessions' | 'minutes'

function Weekly({ weekly }: { weekly: OverallAnalytics['weekly'] }) {
  const [measure, setMeasure] = useState<Measure>('sessions')
  const weeks = fillWeeks(weekly)
  const label = (w: (typeof weeks)[number]) => (w.monday ? `w/c ${shortDay(w.monday)}` : w.week)
  const table = (
    <DataTable
      caption="Sessions and active minutes per week"
      rows={weeks}
      rowKey={(w) => w.week}
      columns={[
        { header: 'Week (from Monday)', cell: (w) => `${w.week}${w.monday ? ` · ${shortDay(w.monday)}` : ''}` },
        { header: 'Sessions', cell: (w) => w.sessions, numeric: true },
        { header: 'Active minutes', cell: (w) => fmtNumber(w.minutes, 0), numeric: true },
      ]}
    />
  )
  const data: ColumnDatum[] = weeks.map((w) => ({
    key: w.week,
    label: label(w),
    value: measure === 'sessions' ? w.sessions : w.minutes,
    tip: {
      title: `Week ${w.week}${w.monday ? `, from ${shortDay(w.monday)}` : ''}`,
      value: measure === 'sessions' ? `${w.sessions} ${w.sessions === 1 ? 'session' : 'sessions'}` : `${fmtNumber(w.minutes, 0)} active min`,
      lines: [measure === 'sessions' ? `${fmtNumber(w.minutes, 0)} active min` : `${w.sessions} ${w.sessions === 1 ? 'session' : 'sessions'}`],
    },
  }))
  const description = 'Submitted typing, Word and Excel attempts per ISO week (UTC), up to the last 12 weeks with practice.'
  if (weeks.length === 0)
    return (
      <Figure title="Sessions per week" description={description}>
        <p className="rounded-lg border border-dashed border-line-strong px-4 py-8 text-center text-sm text-ink-2">No practice sessions yet.</p>
      </Figure>
    )
  if (weeks.length === 1)
    return (
      <Figure title="Sessions per week" description={description}>
        <p className="rounded-lg bg-surface-2 px-4 py-5 text-sm text-ink-2">
          Practice so far falls in one week ({label(weeks[0])}):{' '}
          <span className="font-semibold text-ink">
            {weeks[0].sessions} {weeks[0].sessions === 1 ? 'session' : 'sessions'}, {fmtNumber(weeks[0].minutes, 0)} active minutes
          </span>
          . Weekly bars appear once a second week has practice.
        </p>
      </Figure>
    )
  return (
    <Figure
      title={measure === 'sessions' ? 'Sessions per week' : 'Active minutes per week'}
      description={description}
      table={table}
      actions={
        <MeasureToggle
          label="Measure"
          value={measure}
          onChange={setMeasure}
          options={[
            { value: 'sessions', label: 'Sessions' },
            { value: 'minutes', label: 'Minutes' },
          ]}
        />
      }
    >
      <ColumnChart data={data} format={(v) => fmtNumber(v, 0)} ariaLabel={measure === 'sessions' ? 'Sessions per week' : 'Active minutes per week'} />
    </Figure>
  )
}

function WeakSkills({ rows }: { rows: OverallAnalytics['weakestSkills'] }) {
  const skills = useSkills()
  if (rows.length === 0) return <p className="text-sm text-ink-2">No Word or Excel papers submitted yet.</p>
  const byCode = new Map((skills.data ?? []).map((s) => [s.code, s]))
  return (
    <>
      <MeterList
        label="Share of marks earned per operation"
        rows={rows.map((r) => {
          const s = byCode.get(r.skill)
          return {
            key: r.skill,
            label: (
              <>
                {s?.name ?? humanize(r.skill.replace(/^(word|excel)\./, ''))}{' '}
                <span className="text-xs text-ink-3">· {r.skill.startsWith('excel') ? 'Excel' : 'Word'}</span>
              </>
            ),
            note: (
              <>
                {r.attempts} {r.attempts === 1 ? 'task' : 'tasks'}
                {s?.nameHi && (
                  <>
                    {' · '}
                    <span lang="hi">{s.nameHi}</span>
                  </>
                )}
              </>
            ),
            ratio: r.accuracy / 100,
            display: fmtPercent(r.accuracy, 0),
          }
        })}
      />
      <p className="mt-3 text-xs text-ink-3">Lowest first. See the Word and Excel tabs for every operation.</p>
    </>
  )
}
