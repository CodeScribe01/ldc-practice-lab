import { useMutation, useQuery } from '@tanstack/react-query'
import { useEffect, useState } from 'react'
import { Link, Navigate, useNavigate, useParams } from 'react-router'
import { get, post } from '../../lib/api.ts'
import { fmtDateTime, fmtMarks } from '../../lib/format.ts'
import { usePaperSpec } from '../../lib/queries.ts'
import type { PaperListItem, PaperSpec } from '../../lib/types.ts'
import { Icon } from '../../ui/icons.tsx'
import { Alert, Badge, Button, Card, cx, Loading, Select } from '../../ui/primitives.tsx'
import { AuthenticityBadge, paperTypeLabel } from '../library/AuthenticityBadge.tsx'
import { FontSetup } from '../typing/FontSetup.tsx'
import { useStartEfficiency, useStartTyping } from '../../lib/startAttempt.ts'
import {
  groupPapers,
  isPaperKey,
  LAST_PAPER_KEY,
  MODE_KEY,
  LEVEL_TARGET,
  levelBg,
  levelText,
  levelLabel,
  nextSet,
  PAPER_KEYS,
  PAPERS,
  recommendedLevel,
  setLabel,
  targetFor,
  type LevelGroup,
  type PaperInfo,
  type PaperKey,
  type PracticeSet,
} from './levels.ts'
import { LevelMeter } from './LevelMeter.tsx'


type Mode = 'practice' | 'exam'

export default function PracticePage() {
  const { paper } = useParams()
  if (!isPaperKey(paper)) return <Navigate to="/practice" replace />
  return <Practice key={paper} info={PAPERS[paper]} />
}

interface Resumable {
  id: string
  mode: string
  lastSavedAt: string
  deadlineAt: string | null
  language?: 'hi' | 'en'
  application?: 'word' | 'excel'
  passageTitle?: string
  paperTitle?: string
}

/** Starts a paper in the chosen mode: typing "practice"/"exam", Word and Excel "guided"/"exam". */
function useStart(info: PaperInfo) {
  const typing = useStartTyping()
  const efficiency = useStartEfficiency()
  const start = (slug: string, mode: Mode) =>
    info.kind === 'typing' ? typing.mutate({ paperSlug: slug, mode }) : efficiency.mutate({ paperSlug: slug, mode: mode === 'practice' ? 'guided' : 'exam' })
  return { start, busy: typing.isPending || efficiency.isPending, error: (typing.error ?? efficiency.error) as Error | null }
}

function Practice({ info }: { info: PaperInfo }) {
  const spec = usePaperSpec(info.number)
  const navigate = useNavigate()
  const [mode, setModeState] = useState<Mode>(() => (localStorage.getItem(MODE_KEY) === 'exam' ? 'exam' : 'practice'))
  const setMode = (m: Mode) => {
    localStorage.setItem(MODE_KEY, m)
    setModeState(m)
  }
  useEffect(() => localStorage.setItem(LAST_PAPER_KEY, info.key), [info.key])

  const papers = useQuery({ queryKey: ['papers', 'practice', info.key], queryFn: ({ signal }) => get<PaperListItem[]>(`/papers?${info.query}`, signal) })
  const resumable = useQuery({
    queryKey: [info.kind === 'typing' ? 'typing-resumable' : 'efficiency-resumable'],
    queryFn: ({ signal }) => get<Resumable[]>(info.kind === 'typing' ? '/typing-attempts/resumable' : '/efficiency-attempts/resumable', signal),
  })
  const { start, busy, error } = useStart(info)

  const fullLength = (p: PaperListItem) =>
    info.kind === 'typing' ? (p.wordCount ?? 0) >= (spec?.passageWords ?? 0) * 0.9 : !p.slug.startsWith('lesson-')
  const list = (papers.data ?? []).filter(fullLength)
  const grouped = groupPapers(list)
  const recommended = recommendedLevel(grouped.levels)
  const mine = (resumable.data ?? []).filter((r) => (info.kind === 'typing' ? r.language === info.key : r.application === info.key))
  const totalSets = grouped.levels.reduce((a, g) => a + g.sets.length, 0)

  return (
    <div className="space-y-8">
      <header className="flex flex-wrap items-end justify-between gap-x-8 gap-y-4">
        <div className="min-w-0">
          <p className="text-sm font-medium text-ink-3">Practice · Paper {info.number}</p>
          <h1 className="mt-0.5 text-3xl font-semibold tracking-tight text-ink">{info.name}</h1>
          {spec && <PaperFacts spec={spec} />}
        </div>
        <PaperSwitch current={info.key} />
      </header>

      <div className="flex flex-wrap items-center gap-x-5 gap-y-3 rounded-xl border border-line bg-surface px-4 py-3">
        <div role="radiogroup" aria-label="How to take the sets" className="inline-flex rounded-lg bg-surface-2 p-1">
          {(['practice', 'exam'] as const).map((m) => (
            <button
              key={m}
              type="button"
              role="radio"
              aria-checked={mode === m}
              onClick={() => setMode(m)}
              className={cx('rounded-md px-3.5 py-1.5 text-sm font-medium', mode === m ? 'bg-surface text-ink shadow-sm' : 'text-ink-2 hover:text-ink')}
            >
              {m === 'exam' ? 'Exam conditions' : info.kind === 'typing' ? 'Practice' : 'Guided practice'}
            </button>
          ))}
        </div>
        <p className="min-w-0 flex-1 basis-64 text-sm text-ink-2">
          {mode === 'exam'
            ? `Server clock, no feedback while you work, no early submission${info.kind === 'efficiency' ? ', automatic submission when time is over' : ''}.`
            : info.kind === 'typing'
              ? 'Words turn green or red as you type and there is no time pressure. Marks are worked out the official way.'
              : 'No time limit. "Check my work" shows which tasks are right and why the others are not.'}
        </p>
      </div>

      {info.key === 'hi' && <FontSetup compact />}
      {error && <Alert tone="bad">{error.message}</Alert>}

      {mine.length > 0 && (
        <section aria-labelledby="unfinished" className="rounded-xl border border-warn/40 bg-warn-soft/50 px-4 py-3">
          <h2 id="unfinished" className="text-sm font-semibold text-ink">
            Unfinished
          </h2>
          <ul className="mt-2 divide-y divide-line">
            {mine.map((r) => (
              <li key={r.id} className="flex flex-wrap items-center justify-between gap-3 py-2">
                <div className="min-w-0">
                  <p className="truncate text-sm font-medium text-ink">{r.passageTitle ?? r.paperTitle}</p>
                  <p className="text-xs text-ink-3">
                    {r.mode} · saved {fmtDateTime(r.lastSavedAt)}
                    {r.deadlineAt ? ` · time ends ${fmtDateTime(r.deadlineAt)}` : ''}
                  </p>
                </div>
                <Button size="sm" onClick={() => navigate(info.kind === 'typing' ? `/typing/session/${r.id}` : `/efficiency/${r.id}`)}>
                  Continue
                </Button>
              </li>
            ))}
          </ul>
        </section>
      )}

      {papers.isPending ? (
        <Loading label="Loading sets…" />
      ) : papers.isError ? (
        <Alert tone="bad" title="Could not load the sets">
          {(papers.error as Error).message}
        </Alert>
      ) : (
        <>
          <section aria-labelledby="levels">
            <div className="mb-3 flex flex-wrap items-baseline justify-between gap-2">
              <h2 id="levels" className="text-lg font-semibold text-ink">
                Levels
              </h2>
              <p className="text-sm text-ink-3">
                A set is cleared at {spec ? `${fmtMarks(spec.qualifyingMarks)}+ marks` : 'the qualifying mark'}. Clear {Math.round(LEVEL_TARGET * 100)}% of a level's sets to move up.
              </p>
            </div>
            <div className="grid gap-4 lg:grid-cols-3">
              {grouped.levels.map((g) => (
                <LevelCard key={g.level} g={g} info={info} recommended={g.level === recommended} busy={busy} onStart={(s) => start(s.paper.slug, mode)} />
              ))}
            </div>
          </section>

          {totalSets > 0 && (
            <section aria-labelledby="all-sets">
              <h2 id="all-sets" className="mb-3 text-lg font-semibold text-ink">
                All {totalSets} sets
              </h2>
              <div className="grid gap-4 lg:grid-cols-3">
                {grouped.levels.map((g) => (
                  <SetList key={g.level} g={g} info={info} busy={busy} onStart={(s) => start(s.paper.slug, mode)} />
                ))}
              </div>
            </section>
          )}

          <MorePapers info={info} papers={grouped.others} mode={mode} busy={busy} onStart={start} />
        </>
      )}

      <p className="text-xs text-ink-3">
        Level sets are MODEL PAPERS written for this app in the pattern of the official paper. They are not previous-year RSSB papers, and their levels are this app's own
        ranking.
      </p>
    </div>
  )
}

function PaperFacts({ spec }: { spec: PaperSpec }) {
  const facts = [
    `${spec.durationSeconds / 60} minutes`,
    `${fmtMarks(spec.maxMarks)} marks`,
    `${fmtMarks(spec.qualifyingMarks)} to qualify`,
    spec.passageWords ? `${spec.passageWords}-word passage` : null,
    spec.questions ? `${spec.questions} tasks` : null,
    spec.font ? `${spec.font} font` : null,
  ].filter(Boolean)
  return <p className="mt-1.5 text-sm text-ink-2">{facts.join(' · ')}</p>
}

function PaperSwitch({ current }: { current: PaperKey }) {
  return (
    <nav aria-label="Papers" className="inline-flex flex-wrap rounded-xl border border-line bg-surface p-1">
      {PAPER_KEYS.map((k) => (
        <Link
          key={k}
          to={`/practice/${k}`}
          aria-current={k === current ? 'page' : undefined}
          className={cx('rounded-lg px-3.5 py-2 text-sm font-medium', k === current ? 'bg-brand text-brand-ink' : 'text-ink-2 hover:bg-surface-2 hover:text-ink')}
        >
          <span className="tabular-nums opacity-70">P{PAPERS[k].number}</span> {PAPERS[k].short}
        </Link>
      ))}
    </nav>
  )
}

function LevelCard({ g, info, recommended, busy, onStart }: { g: LevelGroup; info: PaperInfo; recommended: boolean; busy: boolean; onStart: (s: PracticeSet) => void }) {
  const next = nextSet(g)
  const target = targetFor(g)
  return (
    <article
      aria-labelledby={`lv-${g.level}`}
      className={cx('flex flex-col rounded-xl border bg-surface p-5', recommended ? 'border-brand shadow-[0_0_0_1px_var(--c-brand)]' : 'border-line')}
    >
      <div className="flex items-center justify-between gap-2">
        <h3 id={`lv-${g.level}`} className={cx('flex items-center gap-2 text-lg font-semibold', levelText[g.level])}>
          <LevelMeter level={g.level} />
          {levelLabel[g.level]}
        </h3>
        {recommended && <Badge tone="brand">Recommended</Badge>}
      </div>
      <p className="mt-2 flex-1 text-sm text-ink-2">{info.levels[g.level]}</p>

      {g.sets.length === 0 ? (
        <p className="mt-4 rounded-lg bg-surface-2 px-3 py-2.5 text-sm text-ink-3">No {levelLabel[g.level]} sets are installed yet.</p>
      ) : (
        <>
          <div className="mt-4 flex gap-1" role="img" aria-label={`${g.cleared} of ${g.sets.length} sets cleared, ${g.tried - g.cleared} tried but not cleared`}>
            {g.sets.map((s) => (
              <span
                key={s.paper.slug}
                className={cx('h-2 flex-1 rounded-full', s.state === 'cleared' ? levelBg[g.level] : s.state === 'tried' ? 'bg-line-strong' : 'bg-surface-2 ring-1 ring-line ring-inset')}
              />
            ))}
          </div>
          <p className="mt-2 text-sm text-ink-2">
            <span className="font-semibold text-ink tabular-nums">{g.cleared}</span> of {g.sets.length} sets cleared
            {g.cleared < target && <span className="text-ink-3"> · {target - g.cleared} more to move up</span>}
          </p>
          {next && (
            <Button className="mt-4 w-full" variant={recommended ? 'primary' : 'secondary'} busy={busy} onClick={() => onStart(next.set)}>
              {next.reason === 'start' ? `Start ${setLabel(next.set.number).toLowerCase()}` : next.reason === 'retry' ? `Retry ${setLabel(next.set.number).toLowerCase()}` : `Redo your lowest · ${setLabel(next.set.number).toLowerCase()}`}
              <Icon name="arrow" className="h-4 w-4" />
            </Button>
          )}
        </>
      )}
    </article>
  )
}

function SetList({ g, info, busy, onStart }: { g: LevelGroup; info: PaperInfo; busy: boolean; onStart: (s: PracticeSet) => void }) {
  if (g.sets.length === 0) return <div className="hidden lg:block" />
  return (
    <div className="rounded-xl border border-line bg-surface">
      <h3 className={cx('flex items-center gap-2 border-b border-line px-4 py-2.5 text-sm font-semibold', levelText[g.level])}>
        <LevelMeter level={g.level} />
        {levelLabel[g.level]}
      </h3>
      <ul className="divide-y divide-line">
        {g.sets.map((s) => (
          <li key={s.paper.slug} className="flex items-center justify-between gap-3 px-4 py-2">
            <div className="min-w-0">
              <Link to={`/papers/${s.paper.slug}`} className="text-sm font-medium text-ink hover:underline" title={s.paper.title}>
                {setLabel(s.number)}
              </Link>
              <p className="text-xs text-ink-3">
                {s.paper.bestMarks != null ? (
                  <>
                    Best {fmtMarks(s.paper.bestMarks)} / {fmtMarks(s.paper.maxMarks)}
                    {s.state === 'cleared' && (
                      <span className="text-good">
                        {' '}
                        · <Icon name="check" className="inline h-3 w-3" /> cleared
                      </span>
                    )}
                  </>
                ) : s.paper.attempts > 0 ? (
                  `Tried ${s.paper.attempts}×`
                ) : (
                  'Not tried'
                )}
              </p>
            </div>
            <Button size="sm" variant="ghost" busy={busy} onClick={() => onStart(s)} aria-label={`Start ${levelLabel[g.level]} ${setLabel(s.number)} of ${info.name}`}>
              Start
            </Button>
          </li>
        ))}
      </ul>
    </div>
  )
}

/** Official samples, practice passages, older model sets and generated papers, plus a fresh generated paper. */
function MorePapers({ info, papers, mode, busy, onStart }: { info: PaperInfo; papers: PaperListItem[]; mode: Mode; busy: boolean; onStart: (slug: string, mode: Mode) => void }) {
  const [difficulty, setDifficulty] = useState<string>('medium')
  const generate = useMutation({
    mutationFn: () =>
      post<{ slug: string }>('/model-papers', info.kind === 'typing' ? { kind: info.key === 'hi' ? 'typing-hi' : 'typing-en' } : { kind: info.key, difficulty }),
  })
  const order = (p: PaperListItem) => ({ OfficialSample: 0, PreviousYear: 1, Model: 2, Practice: 3 })[p.paperType] ?? 4
  const sorted = [...papers].sort((a, b) => order(a) - order(b))
  const practiceLabel = info.kind === 'typing' ? 'Practice' : 'Guided'

  return (
    <section aria-labelledby="more-papers">
      <div className="mb-3 flex flex-wrap items-end justify-between gap-3">
        <div>
          <h2 id="more-papers" className="text-lg font-semibold text-ink">
            More papers
          </h2>
          <p className="text-sm text-ink-2">Official samples, practice passages and other model papers for this paper.</p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {info.kind === 'efficiency' && (
            <div className="w-36">
              <Select aria-label="Difficulty of a new model paper" value={difficulty} onChange={(e) => setDifficulty(e.target.value)}>
                <option value="medium">Medium</option>
                <option value="hard">Hard</option>
                <option value="extreme">Extreme</option>
              </Select>
            </div>
          )}
          <Button
            variant="secondary"
            busy={generate.isPending}
            onClick={() => generate.mutate(undefined, { onSuccess: (p) => onStart(p.slug, mode) })}
            title="Builds a new paper from this app's own content, just for you. Labelled MODEL PAPER."
          >
            New random model paper
          </Button>
          <Link
            to={info.kind === 'typing' ? `/typing/${info.key}` : `/learn/${info.key}`}
            className="inline-flex h-10 items-center rounded-lg px-3 text-sm font-medium text-brand hover:bg-brand-soft"
          >
            {info.kind === 'typing' ? 'Typing tests' : 'Lessons'} <Icon name="arrow" className="ml-1 h-4 w-4" />
          </Link>
        </div>
      </div>
      {generate.error && <Alert tone="bad">{(generate.error as Error).message}</Alert>}
      {sorted.length === 0 ? (
        <p className="rounded-xl border border-dashed border-line-strong px-4 py-6 text-center text-sm text-ink-2">No other papers yet.</p>
      ) : (
        <Card className="p-0">
          <ul className="divide-y divide-line">
            {sorted.map((p) => (
              <li key={p.slug} className="flex flex-wrap items-center justify-between gap-3 px-4 py-2.5">
                <div className="min-w-0">
                  <Link to={`/papers/${p.slug}`} className="text-sm font-medium text-ink hover:underline">
                    {p.title}
                  </Link>
                  <div className="mt-1 flex flex-wrap items-center gap-2 text-xs text-ink-3">
                    <AuthenticityBadge authenticity={p.authenticity} />
                    <span>{paperTypeLabel[p.paperType] ?? p.paperType}</span>
                    <span>
                      {fmtMarks(p.maxMarks)} marks · {p.durationSeconds / 60} min
                    </span>
                    {p.bestMarks != null && <span>best {fmtMarks(p.bestMarks)}</span>}
                    {p.attempts > 0 && <span>attempted {p.attempts}×</span>}
                  </div>
                </div>
                <div className="flex gap-2">
                  <Button size="sm" variant="secondary" busy={busy} onClick={() => onStart(p.slug, 'practice')}>
                    {practiceLabel}
                  </Button>
                  <Button size="sm" busy={busy} onClick={() => onStart(p.slug, 'exam')}>
                    Exam mode
                  </Button>
                </div>
              </li>
            ))}
          </ul>
        </Card>
      )}
    </section>
  )
}
