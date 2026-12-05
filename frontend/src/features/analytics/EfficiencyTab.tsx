import { Link } from 'react-router'
import { fmtDateTime, fmtMarks, fmtNumber, fmtPercent } from '../../lib/format.ts'
import type { EfficiencyAnalytics } from '../../lib/types.ts'
import { Card, Loading } from '../../ui/primitives.tsx'
import { DataTable, DotKey, Figure, MeterList, RankedBars, ThresholdKey, Tile, TrendChart } from './charts.tsx'
import { marksTicks, paperScale } from './data.ts'
import { modeLabel, problemLabel, problemLabels } from './labels.ts'
import { LoadError, QualifiedBadge, Section } from './parts.tsx'
import { useEfficiencyAnalytics, useOverallAnalytics } from './queries.ts'

export default function EfficiencyTab({ application }: { application: 'word' | 'excel' }) {
  const q = useEfficiencyAnalytics(application)
  const overall = useOverallAnalytics()
  const name = application === 'word' ? 'Word' : 'Excel'
  const paperNo = application === 'word' ? 3 : 4

  if (q.isPending) return <Loading label={`Loading ${name} analytics…`} />
  if (q.isError) return <LoadError error={q.error} onRetry={() => q.refetch()} what={`${name} analytics`} />
  const e = q.data

  if (e.attempts === 0)
    return (
      <Card>
        <h2 className="text-lg font-semibold text-ink">No {name} papers submitted yet</h2>
        <p className="mt-1 text-sm text-ink-2">Marks, per-operation results and the most common problems appear here after you submit a {name} paper (lessons are not counted).</p>
        <div className="mt-3 flex flex-wrap gap-2">
          <Link to={`/${application}`} className="inline-flex h-10 items-center rounded-lg bg-brand px-4 text-sm font-medium text-brand-ink hover:brightness-110">
            Open a {name} paper
          </Link>
          <Link to={`/learn/${application}`} className="inline-flex h-10 items-center rounded-lg border border-line-strong bg-surface px-4 text-sm font-medium text-ink hover:bg-surface-2">
            {name} lessons
          </Link>
        </div>
      </Card>
    )

  const paper = overall.data?.papers.find((p) => p.number === paperNo)
  const fullMax = paper?.maxMarks ?? null
  const qualifying = paper ? paperScale(paper, overall.data?.history).qualifying : null
  const series = e.series
  const latest = series.at(-1)!
  const qualifiedCount = series.filter((r) => r.qualified).length
  const plotted = series.map((r, i) => ({ r, n: i + 1 })).filter((x) => fullMax == null || x.r.max === fullMax)
  const otherScale = series.length - plotted.length

  return (
    <div className="space-y-10">
      <Section id={`ef-${application}-summary`} title={`${name}: summary`} description="Submitted papers in guided and exam modes. Marks are rubric marks per task, as in the exam.">
        <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
          <Tile label="Papers submitted" value={e.attempts} />
          <Tile label="Latest marks" value={`${fmtMarks(latest.marks)} / ${fmtMarks(latest.max)}`} sub={latest.qualified ? 'At or above the qualifying mark' : 'Below the qualifying mark'} />
          <Tile label="At or above qualifying" value={`${qualifiedCount} of ${series.length}`} sub="Submitted papers" />
          <Tile label="Average time per paper" value={e.averageMinutesPerPaper != null ? `${fmtNumber(e.averageMinutesPerPaper)} min` : '—'} sub="Active time, all submitted papers" />
        </div>
      </Section>

      <Section id={`ef-${application}-marks`} title="Marks per paper attempt">
        <Card>
          <Figure
            title={`${name} marks over your attempts`}
            description="Rings are guided practice; filled dots are exam-mode papers. Both count towards the paper status."
            legend={
              plotted.length >= 2 ? (
                <>
                  <DotKey>Exam mode</DotKey>
                  <DotKey hollow>Guided practice</DotKey>
                  {qualifying != null && <ThresholdKey>Qualifying mark ({fmtMarks(qualifying)})</ThresholdKey>}
                </>
              ) : undefined
            }
            table={
              <DataTable
                caption={`${name} papers submitted`}
                rows={series.map((r, i) => ({ r, n: i + 1 }))}
                rowKey={(x) => x.r.id}
                columns={[
                  { header: '#', cell: (x) => x.n, numeric: true },
                  { header: 'Date', cell: (x) => fmtDateTime(x.r.date) },
                  {
                    header: 'Paper',
                    cell: (x) => (
                      <Link to={`/efficiency/${x.r.id}/result`} className="text-brand hover:underline">
                        {x.r.paperTitle || 'Result'}
                      </Link>
                    ),
                  },
                  { header: 'Mode', cell: (x) => modeLabel(x.r.mode) },
                  { header: 'Marks', cell: (x) => `${fmtMarks(x.r.marks)} / ${fmtMarks(x.r.max)}`, numeric: true },
                  { header: 'Status', cell: (x) => <QualifiedBadge qualified={x.r.qualified} /> },
                  { header: 'Active min', cell: (x) => fmtNumber(x.r.minutes), numeric: true },
                ]}
              />
            }
          >
            {overall.isPending ? (
              <Loading label="Loading paper details…" />
            ) : plotted.length >= 2 ? (
              <TrendChart
                points={plotted.map(({ r, n }) => ({
                  n,
                  value: r.marks,
                  hollow: r.mode !== 'exam',
                  tip: {
                    title: `Attempt ${n} · ${fmtDateTime(r.date)}`,
                    value: `${fmtMarks(r.marks)} / ${fmtMarks(r.max)} marks`,
                    lines: [`${modeLabel(r.mode)} · ${fmtNumber(r.minutes)} active min`, r.paperTitle],
                  },
                }))}
                domain={fullMax != null ? [0, fullMax] : undefined}
                ticks={fullMax != null ? marksTicks(fullMax) : undefined}
                format={fmtMarks}
                reference={qualifying != null ? { value: qualifying } : undefined}
                ariaLabel={`${name} marks per attempt`}
                xMax={series.length}
              />
            ) : (
              <p className="rounded-lg bg-surface-2 px-4 py-5 text-sm text-ink-2">
                {plotted.length === 1 ? (
                  <>
                    One attempt on a {fmtMarks(fullMax)}-mark paper so far:{' '}
                    <span className="font-semibold text-ink">
                      {fmtMarks(plotted[0].r.marks)} / {fmtMarks(plotted[0].r.max)}
                    </span>
                    . A trend line needs at least two.
                  </>
                ) : (
                  <>No attempt on a full {fmtMarks(fullMax)}-mark paper yet, so there is nothing to plot on this scale.</>
                )}
              </p>
            )}
            {otherScale > 0 && (
              <p className="mt-2 text-xs text-ink-3">
                {otherScale} {otherScale === 1 ? 'attempt was' : 'attempts were'} on a shorter sample paper: listed in the table, not plotted on the {fmtMarks(fullMax)}-mark scale.
              </p>
            )}
          </Figure>
        </Card>
      </Section>

      <Section id={`ef-${application}-skills`} title="By operation" description="Every task of every submitted paper, grouped by the operation it tests.">
        <div className="grid gap-6 lg:grid-cols-2">
          <Card>
            <Figure title="Share of marks earned" description="Marks earned ÷ marks available, lowest first.">
              <SkillMeters rows={e.bySkill} />
            </Figure>
          </Card>
          <Card>
            <Figure title="Marks lost" description="Marks available minus marks earned, largest first (top 10).">
              {e.marksLost.filter((m) => m.lost > 0).length === 0 ? (
                <p className="text-sm text-ink-2">No marks lost so far.</p>
              ) : (
                <RankedBars
                  label="Marks lost by operation"
                  rows={e.marksLost
                    .filter((m) => m.lost > 0)
                    .map((m) => ({ key: m.skill, label: m.name, value: m.lost, display: fmtMarks(m.lost) }))}
                />
              )}
            </Figure>
          </Card>
        </div>
      </Section>

      <Section id={`ef-${application}-problems`} title="What went wrong" description="Checks that failed in tasks that did not earn full marks, by cause. A voided task counts once.">
        <Card>
          {e.problems.length === 0 ? (
            <p className="text-sm text-ink-2">No problems recorded: every task earned full marks.</p>
          ) : (
            <RankedBars
              label="Problems by category"
              rows={e.problems.map((p) => ({ key: p.problem, label: problemLabel(p.problem), note: problemLabels[p.problem]?.hint, value: p.count, display: String(p.count) }))}
            />
          )}
        </Card>
      </Section>
    </div>
  )
}

function SkillMeters({ rows }: { rows: EfficiencyAnalytics['bySkill'] }) {
  if (rows.length === 0) return <p className="text-sm text-ink-2">No tasks yet.</p>
  return (
    <div className="max-h-[32rem] overflow-y-auto rounded pr-1" tabIndex={0} role="region" aria-label="Share of marks earned per operation, scrollable">
      <MeterList
        label="Share of marks earned per operation"
        rows={rows.map((s) => ({
          key: s.skill,
          label: (
            <>
              {s.name}
              {s.nameHi && (
                <span lang="hi" className="ml-1.5 text-xs text-ink-3">
                  {s.nameHi}
                </span>
              )}
            </>
          ),
          note: [
            `${fmtMarks(s.marksAwarded)} of ${fmtMarks(s.marksPossible)} marks`,
            `${s.correct}/${s.attempts} tasks fully correct`,
            s.voided > 0 ? `${s.voided} voided` : null,
            s.avgFirstActionSeconds != null ? `first action after ${fmtNumber(s.avgFirstActionSeconds, 0)} s on average` : null,
          ]
            .filter(Boolean)
            .join(' · '),
          ratio: s.accuracy / 100,
          display: fmtPercent(s.accuracy, 0),
        }))}
      />
    </div>
  )
}
