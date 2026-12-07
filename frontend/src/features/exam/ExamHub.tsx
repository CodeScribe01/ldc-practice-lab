import { useMutation, useQuery } from '@tanstack/react-query'
import { useState } from 'react'
import { Link, useNavigate } from 'react-router'
import { get, newKey, post } from '../../lib/api.ts'
import { fmtDateTime, fmtMarks } from '../../lib/format.ts'
import { useExamCycle } from '../../lib/queries.ts'
import type { ExamAttempt, ExamListItem, PaperListItem, PaperSpec } from '../../lib/types.ts'
import { Icon } from '../../ui/icons.tsx'
import { Alert, Badge, Button, Card, cx, EmptyState, Loading, Select } from '../../ui/primitives.tsx'
import { LevelMeter } from '../practice/LevelMeter.tsx'
import { asSet, LEVELS, levelLabel, PAPER_KEYS, PAPERS, type Level, type PracticeSet } from '../practice/levels.ts'
import { useDevlysFont } from '../typing/devlysFont.ts'
import { FontSetup } from '../typing/FontSetup.tsx'

const slotKeys = { 1: 'hindiTypingPaper', 2: 'englishTypingPaper', 3: 'wordPaper', 4: 'excelPaper' } as const
const keyByNumber = Object.fromEntries(PAPER_KEYS.map((k) => [PAPERS[k].number, k])) as Record<number, (typeof PAPER_KEYS)[number]>

type LevelChoice = 'any' | Level

/** For a level: the set of that level attempted least (ties: the lowest set number). */
function pickSet(papers: PaperListItem[], level: Level): PaperListItem | null {
  const sets = papers.map(asSet).filter((s): s is PracticeSet => s?.level === level)
  if (sets.length === 0) return null
  return sets.reduce((a, b) => (b.paper.attempts < a.paper.attempts || (b.paper.attempts === a.paper.attempts && b.number < a.number) ? b : a)).paper
}

export default function ExamHub() {
  const navigate = useNavigate()
  const cycle = useExamCycle()
  const font = useDevlysFont()
  const exams = useQuery({ queryKey: ['exams'], queryFn: ({ signal }) => get<ExamListItem[]>('/exam-attempts', signal) })
  const papers = useQuery({ queryKey: ['papers', 'all'], queryFn: ({ signal }) => get<PaperListItem[]>('/papers', signal) })
  const [choice, setChoice] = useState<Record<number, string>>({})
  const [level, setLevel] = useState<LevelChoice>('any')
  const specs = cycle.data?.config.papers.slice().sort((a, b) => a.number - b.number) ?? []

  const eligible = (n: number) => {
    const spec = specs.find((s) => s.number === n)
    return (papers.data ?? []).filter(
      // Full-length papers only (the API applies the same rule), so the four papers always add up to the official total.
      (p) =>
        p.paperNumber === n &&
        !!spec &&
        p.kind === spec.kind &&
        Math.abs(p.maxMarks - spec.maxMarks) < 0.001 &&
        (p.kind !== 'typing' || (p.wordCount ?? 0) >= (spec.passageWords ?? 0) * 0.9),
    )
  }
  /** What "Automatic" means for a paper: a set of the chosen level, or the server's choice (null). */
  const automatic = (n: number) => (level === 'any' ? null : pickSet(eligible(n), level))

  const start = useMutation({
    mutationFn: () => {
      const body: Record<string, string> = { clientKey: newKey() }
      for (const s of specs) {
        const slug = choice[s.number] || automatic(s.number)?.slug
        if (slug) body[slotKeys[s.number as 1 | 2 | 3 | 4]] = slug
      }
      return post<ExamAttempt>('/exam-attempts', body)
    },
    onSuccess: (e) => navigate(`/exam/${e.id}`),
  })
  const open = (exams.data ?? []).find((e) => e.status === 'in-progress')
  const last = (exams.data ?? []).find((e) => e.status === 'completed')
  const minutes = specs.reduce((a, s) => a + s.durationSeconds / 60, 0)

  return (
    <div className="space-y-8">
      <header>
        <p className="text-sm font-medium text-ink-3">Mock exam</p>
        <h1 className="mt-0.5 text-3xl font-semibold tracking-tight text-ink">All four papers, in order</h1>
        {cycle.data && (
          <p className="mt-1.5 max-w-3xl text-sm text-ink-2">
            As described in the RSSB directions ({cycle.data.noticeReference}): each paper with its own {specs[0]?.durationSeconds ? specs[0].durationSeconds / 60 : 10}-minute server
            clock, no pause, automatic submission, a preview and password confirmation after each paper, then the result sheet.
          </p>
        )}
      </header>

      {start.error && <Alert tone="bad">{(start.error as Error).message}</Alert>}
      {font.status === 'missing' && <FontSetup compact />}
      {open && (
        <Alert tone="warn" title="You have a mock exam in progress">
          Started {fmtDateTime(open.startedAt)}. The clock of a started paper keeps running.{' '}
          <Link to={`/exam/${open.id}`} className="font-medium underline">
            Continue it
          </Link>
        </Alert>
      )}

      <div className="grid items-start gap-6 xl:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]">
        <Card className="p-6">
          <h2 className="text-xl font-semibold text-ink">Start a mock exam</h2>

          <fieldset className="mt-4">
            <legend className="text-sm font-medium text-ink">Level of the papers</legend>
            <div role="radiogroup" aria-label="Level of the papers" className="mt-2 inline-flex flex-wrap rounded-lg bg-surface-2 p-1">
              {(['any', ...LEVELS] as LevelChoice[]).map((l) => (
                <button
                  key={l}
                  type="button"
                  role="radio"
                  aria-checked={level === l}
                  onClick={() => setLevel(l)}
                  className={cx('inline-flex items-center gap-2 rounded-md px-3.5 py-1.5 text-sm font-medium', level === l ? 'bg-surface text-ink shadow-sm' : 'text-ink-2 hover:text-ink')}
                >
                  {l !== 'any' && <LevelMeter level={l} />}
                  {l === 'any' ? 'Any level' : levelLabel[l]}
                </button>
              ))}
            </div>
            <p className="mt-1.5 text-xs text-ink-3">
              {level === 'any'
                ? 'For each paper the app picks a full-length paper you have attempted least.'
                : `For each paper the app picks the ${levelLabel[level]} set you have attempted least. You can still choose a specific paper below.`}
            </p>
          </fieldset>

          {papers.isLoading || cycle.isLoading ? (
            <Loading />
          ) : (
            <ol className="mt-5 space-y-3">
              {specs.map((s) => (
                <PaperStep key={s.number} spec={s} eligible={eligible(s.number)} value={choice[s.number] ?? ''} auto={automatic(s.number)} level={level} onChange={(v) => setChoice((c) => ({ ...c, [s.number]: v }))} />
              ))}
            </ol>
          )}

          <div className="mt-6 flex flex-wrap items-center gap-4">
            <Button size="lg" busy={start.isPending} onClick={() => start.mutate()} disabled={!!open}>
              Start the examination
            </Button>
            <span className="text-sm text-ink-3">
              About {Math.ceil((minutes + 10) / 5) * 5} minutes in all. The first clock starts when you begin Paper 1, after the instructions.
            </span>
          </div>
        </Card>

        <LastResult last={last} specs={specs} loading={exams.isLoading} />
      </div>

      <section aria-labelledby="mock-history">
        <h2 id="mock-history" className="mb-3 text-lg font-semibold text-ink">
          Your mock exams
        </h2>
        {exams.isLoading ? (
          <Loading />
        ) : (exams.data ?? []).length === 0 ? (
          <EmptyState title="No mock exams yet">Your result sheets will appear here.</EmptyState>
        ) : (
          <Card className="overflow-x-auto p-0">
            <table className="w-full text-left text-sm">
              <thead className="border-b border-line text-xs text-ink-3 uppercase">
                <tr>
                  <th className="px-4 py-2.5 font-medium">Started</th>
                  {[1, 2, 3, 4].map((n) => (
                    <th key={n} className="px-3 py-2.5 font-medium">
                      Paper {n}
                    </th>
                  ))}
                  <th className="px-3 py-2.5 font-medium">Result</th>
                  <th className="px-4 py-2.5" />
                </tr>
              </thead>
              <tbody className="divide-y divide-line">
                {(exams.data ?? []).map((e) => (
                  <tr key={e.id}>
                    <td className="px-4 py-2.5 whitespace-nowrap text-ink-2">{fmtDateTime(e.startedAt)}</td>
                    {[1, 2, 3, 4].map((n) => {
                      const s = e.steps.find((x) => x.paperNumber === n)
                      return (
                        <td key={n} className={cx('px-3 py-2.5 tabular-nums', s?.qualified === true ? 'text-good' : s?.qualified === false ? 'text-bad' : 'text-ink-3')}>
                          {s?.marks != null ? fmtMarks(s.marks) : '—'}
                          {s?.qualified != null && <span className="sr-only">{s.qualified ? ' (qualified)' : ' (below qualifying)'}</span>}
                        </td>
                      )
                    })}
                    <td className="px-3 py-2.5">
                      {e.status === 'completed' ? <Badge tone={e.qualifiedAll ? 'good' : 'bad'}>{e.qualifiedAll ? 'Qualified in all' : 'Not qualified'}</Badge> : <Badge tone="warn">In progress</Badge>}
                    </td>
                    <td className="px-4 py-2.5 text-right">
                      <Link to={e.status === 'completed' ? `/exam/${e.id}/result` : `/exam/${e.id}`} className="font-medium text-brand hover:underline">
                        {e.status === 'completed' ? 'Result sheet' : 'Continue'}
                      </Link>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </Card>
        )}
      </section>
    </div>
  )
}

function PaperStep({
  spec,
  eligible,
  value,
  auto,
  level,
  onChange,
}: {
  spec: PaperSpec
  eligible: PaperListItem[]
  value: string
  auto: PaperListItem | null
  level: LevelChoice
  onChange: (v: string) => void
}) {
  const key = keyByNumber[spec.number]
  return (
    <li className="grid gap-3 rounded-xl border border-line bg-surface-2/60 p-4 md:grid-cols-[auto_minmax(0,1fr)_minmax(0,1.3fr)] md:items-center">
      <span aria-hidden="true" className="grid h-9 w-9 place-items-center rounded-full bg-surface text-sm font-semibold text-ink ring-1 ring-line">
        {spec.number}
      </span>
      <div className="min-w-0">
        <p className="font-medium text-ink">{key ? PAPERS[key].name : spec.title}</p>
        <p className="text-xs text-ink-3">
          {spec.durationSeconds / 60} min · {fmtMarks(spec.maxMarks)} marks · qualify {fmtMarks(spec.qualifyingMarks)}
        </p>
      </div>
      <label className="block text-sm">
        <span className="sr-only">Paper {spec.number}</span>
        <Select value={value} onChange={(e) => onChange(e.target.value)}>
          <option value="">{auto ? `Automatic · ${auto.title}` : 'Automatic'}</option>
          {eligible.map((p) => (
            <option key={p.slug} value={p.slug}>
              {p.title}
              {p.authenticity === 'ModelPaper' ? ' (model paper)' : p.authenticity === 'VerifiedTranscription' ? ' (verified transcription)' : ''}
              {p.attempts ? ` · attempted ${p.attempts}×` : ''}
            </option>
          ))}
        </Select>
        {eligible.length === 0 ? (
          <span className="mt-1 block text-xs text-warn">No full-length paper available yet.</span>
        ) : (
          level !== 'any' &&
          !auto &&
          !value && <span className="mt-1 block text-xs text-ink-3">No {levelLabel[level]} sets for this paper yet; the app picks one automatically.</span>
        )}
      </label>
    </li>
  )
}

function LastResult({ last, specs, loading }: { last: ExamListItem | undefined; specs: PaperSpec[]; loading: boolean }) {
  if (loading)
    return (
      <Card className="p-6">
        <Loading />
      </Card>
    )
  if (!last)
    return (
      <Card className="p-6">
        <p className="text-xs font-semibold tracking-wider text-ink-3 uppercase">Last result</p>
        <p className="mt-2 text-sm text-ink-2">No mock exam completed yet. A mock is the closest check of exam readiness: the four papers back to back, each on its own clock.</p>
      </Card>
    )
  const failed = last.steps.filter((s) => s.qualified === false).sort((a, b) => (a.marks ?? 0) - (b.marks ?? 0))
  return (
    <Card className="p-6">
      <div className="flex items-start justify-between gap-3">
        <div>
          <p className="text-xs font-semibold tracking-wider text-ink-3 uppercase">Last result</p>
          <p className="mt-1 text-sm text-ink-2">{fmtDateTime(last.completedAt ?? last.startedAt)}</p>
        </div>
        <Badge tone={last.qualifiedAll ? 'good' : 'bad'}>{last.qualifiedAll ? 'Qualified in all four' : 'Not qualified in every paper'}</Badge>
      </div>
      <ul className="mt-4 divide-y divide-line">
        {[1, 2, 3, 4].map((n) => {
          const s = last.steps.find((x) => x.paperNumber === n)
          const spec = specs.find((x) => x.number === n)
          const key = keyByNumber[n]
          return (
            <li key={n} className="flex items-center justify-between gap-3 py-2">
              <span className="text-sm text-ink">
                <span className="text-ink-3">P{n}</span> {key ? PAPERS[key].name : `Paper ${n}`}
              </span>
              <span className="flex items-center gap-2">
                <span className="text-sm font-semibold text-ink tabular-nums">
                  {s?.marks != null ? fmtMarks(s.marks) : '—'}
                  {spec && <span className="font-normal text-ink-3"> / {fmtMarks(spec.maxMarks)}</span>}
                </span>
                {s?.qualified === true ? (
                  <Badge tone="good">
                    <Icon name="check" className="h-3 w-3" /> Pass
                  </Badge>
                ) : s?.qualified === false ? (
                  <Badge tone="bad">Below {spec ? fmtMarks(spec.qualifyingMarks) : 'qualifying'}</Badge>
                ) : (
                  <Badge>—</Badge>
                )}
              </span>
            </li>
          )
        })}
      </ul>
      {failed.length > 0 && (
        <div className="mt-4 rounded-lg bg-surface-2 p-3">
          <p className="text-sm font-semibold text-ink">Fix these first</p>
          <ul className="mt-1.5 space-y-1">
            {failed.map((s) => {
              const key = keyByNumber[s.paperNumber]
              const spec = specs.find((x) => x.number === s.paperNumber)
              const short = spec && s.marks != null ? spec.qualifyingMarks - s.marks : null
              return (
                <li key={s.paperNumber}>
                  <Link to={key ? `/practice/${key}` : '/practice'} className="inline-flex items-center gap-1 text-sm font-medium text-brand hover:underline">
                    {key ? PAPERS[key].name : `Paper ${s.paperNumber}`}
                    {short != null && short > 0 && <span className="font-normal text-ink-2"> — {fmtMarks(short)} marks short</span>}
                    <Icon name="arrow" className="h-3.5 w-3.5" />
                  </Link>
                </li>
              )
            })}
          </ul>
        </div>
      )}
      <Link to={`/exam/${last.id}/result`} className="mt-4 inline-flex text-sm font-medium text-brand hover:underline">
        Full result sheet
      </Link>
    </Card>
  )
}
