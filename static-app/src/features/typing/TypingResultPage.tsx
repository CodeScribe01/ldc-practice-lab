import { useQuery } from '@tanstack/react-query'
import { useMemo, useState } from 'react'
import { Link, useParams } from 'react-router'
import { devlysToUnicode } from '../../engines/devlys/index.ts'
import { get } from '../../lib/api.ts'
import { fmtDateTime, fmtMarks, fmtMinutes, fmtNumber } from '../../lib/format.ts'
import type { PassageWithStats, TypingOp, TypingResult } from '../../lib/types.ts'
import { Alert, Badge, Button, Card, cx, Loading, PageHeader, Stat, Tabs } from '../../ui/primitives.tsx'
import { useStartTyping } from '../../lib/startAttempt.ts'
import { mistakeKinds, mistakeSheet, mistakeWeight, type MistakeSheet } from './mistakes.ts'
import { layoutLabel, NO_DEVLYS } from './layouts.ts'
import { backspaceLabel, durationLabel, numberTests, startOptions, useTestSettings } from './testSettings.ts'

export const errorTypeLabel: Record<string, string> = {
  spelling: 'Spelling',
  case: 'Capital/small letter',
  punctuation: 'Punctuation',
  matra: 'Matra (vowel sign)',
  repeatedKeystroke: 'Repeated key',
  spacing: 'Spacing (words joined or split)',
  omission: 'Missed word',
  extraWord: 'Extra word',
  repeatedWord: 'Repeated word',
  integrityInsufficientKeystrokes: 'Text without matching keystrokes',
}

const modeLabel: Record<string, string> = { learning: 'Learning', practice: 'Practice', timed: 'Timed test', exam: 'Exam conditions' }

export default function TypingResultPage() {
  const { id = '' } = useParams()
  const q = useQuery({ queryKey: ['typing-result', id], queryFn: ({ signal }) => get<TypingResult>(`/typing-attempts/${id}/result`, signal) })
  if (q.isLoading) return <Loading label="Loading result…" />
  if (q.error || !q.data) return <Alert tone="bad">{(q.error as Error)?.message ?? 'Result not found.'}</Alert>
  return <ResultView r={q.data} />
}

export function ResultView({ r, compact }: { r: TypingResult; compact?: boolean }) {
  const start = useStartTyping()
  const hi = r.language === 'hi'
  const o = r.official
  const m = r.metrics
  const relaxed = o.qualifyingMarks !== o.officialQualifyingMarks
  const integrity = (r.errorCounts.integrityInsufficientKeystrokes ?? 0) > 0
  const fullLength = m.passageWords >= (hi ? 360 : 450)
  const sheet = useMemo(() => mistakeSheet(r.operations, m), [r.operations, m])
  const settings = useTestSettings()
  // The next test of the series (passage tests only), started with the current settings.
  const series = useQuery({
    queryKey: ['passages', r.language],
    queryFn: ({ signal }) => get<PassageWithStats[]>(`/passages?language=${r.language}`, signal),
    enabled: !compact && !r.paperSlug && !r.examAttemptId,
  })
  const tests = useMemo(() => numberTests(series.data ?? []), [series.data])
  const index = tests.findIndex((t) => t.slug === r.passage.slug)
  const next = index >= 0 ? (tests[index + 1] ?? null) : null
  const keyboard = hi && r.layout && r.layout !== 'devlys' ? ` · ${layoutLabel(r.layout)} keyboard` : ''
  const conditions =
    (r.mode === 'exam' ? 'RSSB exam conditions' : r.mode === 'learning' ? 'Learning mode' : `${durationLabel(r.durationSeconds)} · ${backspaceLabel(r.backspace ?? 'word')}`) +
    keyboard

  return (
    <div className="space-y-6">
      {!compact && (
        <PageHeader
          title={`${hi ? 'Hindi' : 'English'} typing result`}
          subtitle={
            <>
              {index >= 0 && `Test ${tests[index].number} · `}
              <span lang={r.language}>{r.passage.title}</span> · {modeLabel[r.mode] ?? r.mode} ({conditions}) · {fmtDateTime(r.submittedAt)}
              {r.status === 'auto-submitted' && ' · submitted automatically when the time was over'}
            </>
          }
          actions={
            <>
              {r.examAttemptId && (
                <Link to={`/exam/${r.examAttemptId}/result`}>
                  <Button variant="secondary">Exam result sheet</Button>
                </Link>
              )}
              <Button
                variant="secondary"
                busy={start.isPending}
                onClick={() =>
                  start.mutate(
                    r.paperSlug
                      ? { paperSlug: r.paperSlug, mode: r.mode }
                      : { passageSlug: r.passage.slug, mode: r.mode, durationSeconds: r.durationSeconds ?? undefined, backspace: r.backspace, layout: r.layout ?? undefined },
                  )
                }
              >
                Retake this test
              </Button>
              {next ? (
                <Button busy={start.isPending} onClick={() => start.mutate({ passageSlug: next.slug, ...startOptions(settings) })}>
                  Next: test {next.number}
                </Button>
              ) : (
                <Link to={r.paperSlug ? `/practice/${r.language}` : `/typing/${r.language}`}>
                  <Button>More {hi ? 'Hindi' : 'English'} typing</Button>
                </Link>
              )}
            </>
          }
        />
      )}

      {integrity && (
        <Alert tone="bad" title="Marks set to 0">
          Much of the text appeared without the keystrokes needed to type it (for example by pasting or autofill). In timed and exam modes such text earns no marks.
        </Alert>
      )}

      <section aria-labelledby="official" className="grid gap-4 lg:grid-cols-[1.2fr_2fr]">
        <Card className={cx('border-2', o.qualified ? 'border-good/40' : 'border-bad/40')}>
          <h2 id="official" className="text-sm font-medium tracking-wide text-ink-3 uppercase">
            Marks (official method)
          </h2>
          <p className="mt-2 text-4xl font-semibold text-ink tabular-nums">
            {fmtMarks(o.marks)} <span className="text-xl text-ink-3">/ {fmtMarks(o.maxMarks)}</span>
          </p>
          <div className="mt-2 flex flex-wrap items-center gap-2">
            <Badge tone={o.qualified ? 'good' : 'bad'}>{o.qualified ? 'Qualified' : 'Not qualified'}</Badge>
            <span className="text-sm text-ink-2">
              needs {fmtMarks(o.qualifyingMarks)}
              {relaxed && ` (with your relaxation setting; general: ${fmtMarks(o.officialQualifyingMarks)})`}
            </span>
          </div>
          <p className="mt-3 text-sm text-ink-2">
            {o.correctWords} correct words × {o.marksPerWord} = {fmtMarks(o.correctWords * (o.marksPerWord ?? 0))}
            {o.correctWords * (o.marksPerWord ?? 0) > o.maxMarks ? ` (capped at ${fmtMarks(o.maxMarks)})` : ''}.
          </p>
          {!fullLength && (
            <p className="mt-2 text-xs text-warn">This passage is shorter than the examination passage, so these marks are not comparable with the 25-mark paper.</p>
          )}
        </Card>
        <PracticeSheet sheet={sheet} seconds={m.elapsedSeconds} />
      </section>

      <Card>
        <h2 className="mb-3 font-semibold text-ink">Word counts</h2>
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-4 xl:grid-cols-8">
          <Stat label="Correct" value={m.correctWords} tone="good" />
          <Stat label="Incorrect" value={m.incorrectWords} tone={m.incorrectWords ? 'bad' : undefined} />
          <Stat label="Missed" value={m.missedWords} tone={m.missedWords ? 'bad' : undefined} />
          <Stat label="Extra" value={m.extraWords} tone={m.extraWords ? 'warn' : undefined} />
          <Stat label="Typed words" value={m.typedWords} sub={`of ${m.passageWords} in the passage`} />
          <Stat label="Not reached" value={m.notAttemptedWords} sub="words after where you stopped" />
          <Stat label="Keystrokes" value={r.keystrokeCount} sub={`${r.backspaceCount} backspaces`} />
          <Stat label="Correct words / min" value={fmtNumber(m.netWpm)} sub={`word accuracy ${fmtNumber(m.accuracyPercent)}%`} />
        </div>
      </Card>

      <Comparison r={r} />

      <details className="rounded-xl border border-line bg-surface p-4 text-sm text-ink-2">
        <summary className="cursor-pointer font-medium text-ink">How these numbers are calculated</summary>
        <ul className="mt-2 list-disc space-y-1 pl-5">
          {Object.entries(r.definitions).map(([k, v]) => (
            <li key={k}>{v}</li>
          ))}
          <li>
            Typing-test sheet (practice measure): full mistakes = {mistakeKinds.filter((k) => k.weight === 'full').map((k) => k.label.toLowerCase()).join(', ')}; half
            mistakes = {mistakeKinds.filter((k) => k.weight === 'half').map((k) => k.label.toLowerCase()).join(', ')}. Mistakes = full + half ÷ 2. Error % = mistakes ÷ passage
            words up to where you stopped × 100. Net speed = (typed words − mistakes) ÷ minutes. This is how many typing tests count mistakes; RSSB marks only
            correct words.
          </li>
          <li>
            Words are compared exactly as typed{hi ? ' — for Hindi, the DevLys 010 keystrokes are compared, as in the RSSB test (e.g. केवल = dsoy)' : ''}. Evaluator {r.engineVersion}.
          </li>
        </ul>
      </details>
    </div>
  )
}

/** Word-by-word comparison from the server's alignment. */
function Comparison({ r }: { r: TypingResult }) {
  const hi = r.language === 'hi'
  const [view, setView] = useState<'all' | 'errors'>('errors')
  // A word typed on the InScript keyboard with no DevLys form carries a marker (it is marked wrong); show its letters.
  const show = (w: string) => (hi ? devlysToUnicode(w.split(NO_DEVLYS).join('')) : w)
  const ops = r.operations
  const notAttempted = ops.filter((o) => o.k === 'notAttempted').reduce((n, o) => n + Math.max(1, o.rc), 0)
  const errorsOnly = useMemo(() => ops.filter((o) => o.k !== 'correct' && o.k !== 'notAttempted'), [ops])

  return (
    <Card>
      <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
        <h2 className="font-semibold text-ink">Word-by-word comparison</h2>
        <Tabs
          value={view}
          onChange={setView}
          items={[
            { value: 'errors', label: `Mistakes (${errorsOnly.length})` },
            { value: 'all', label: 'Whole passage' },
          ]}
        />
      </div>
      <p className="mb-3 flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-ink-3">
        <span>
          <span className="rounded bg-bad-soft px-1 text-bad">red</span> full mistake
        </span>
        <span>
          <span className="rounded bg-warn-soft px-1 text-warn">amber</span> half mistake
        </span>
        <span>
          <span className="text-ink-3 line-through">struck out</span> passage word you missed or mistyped
        </span>
        {hi && <span>Hindi words are shown in Unicode; the DevLys keys you typed are shown in grey.</span>}
      </p>
      {view === 'errors' ? (
        errorsOnly.length === 0 ? (
          <p className="text-sm text-good">No mistakes in the part you typed.</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="text-xs text-ink-3 uppercase">
                <tr>
                  <th className="py-2 pr-4 font-medium">Passage word</th>
                  <th className="py-2 pr-4 font-medium">You typed</th>
                  <th className="py-2 pr-4 font-medium">Type</th>
                  <th className="py-2 font-medium">Counts as</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-line">
                {errorsOnly.map((o, i) => (
                  <tr key={i}>
                    <td className="py-1.5 pr-4">
                      <Word text={o.x} hi={hi} show={show} />
                    </td>
                    <td className="py-1.5 pr-4 text-bad">
                      <Word text={o.t} hi={hi} show={show} />
                    </td>
                    <td className="py-1.5 pr-4 text-ink-2">{opLabel(o)}</td>
                    <td className="py-1.5">
                      <WeightTag op={o} />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )
      ) : (
        <p className={cx('leading-loose', hi ? 'font-hindi text-lg' : 'text-base')}>
          {ops
            .filter((o) => o.k !== 'notAttempted')
            .map((o, i) => (
              <span key={i}>
                <OpView o={o} show={show} />{' '}
              </span>
            ))}
          {notAttempted > 0 && <span className="text-ink-3">… {notAttempted} words not reached.</span>}
        </p>
      )}
    </Card>
  )
}

function Word({ text, hi, show }: { text: string; hi: boolean; show: (w: string) => string }) {
  if (!text) return <span className="text-ink-3">—</span>
  return (
    <span>
      <span className={hi ? 'font-hindi text-base' : ''}>{show(text)}</span>
      {hi && <span className="ml-2 font-mono text-xs text-ink-3">{text}</span>}
    </span>
  )
}

function opLabel(o: TypingOp) {
  if (o.k === 'missed') return 'Missed'
  if (o.k === 'extra') return o.e === 'repeatedWord' ? 'Repeated word' : 'Extra word'
  if (o.k === 'spacingMerged') return 'Words joined (missing space)'
  if (o.k === 'spacingSplit') return 'Word split (extra space)'
  return errorTypeLabel[o.e] ?? 'Incorrect'
}

function OpView({ o, show }: { o: TypingOp; show: (w: string) => string }) {
  switch (o.k) {
    case 'correct':
      return <span className="text-good">{show(o.x)}</span>
    case 'missed':
      return (
        <span className="text-ink-3 line-through" title="Missed">
          {show(o.x)}
        </span>
      )
    case 'extra':
      return (
        <span className={cx('rounded px-0.5', weightClass(o))} title={`${opLabel(o)} (${mistakeWeight(o)} mistake)`}>
          +{show(o.t)}
        </span>
      )
    default:
      return (
        <span title={`${opLabel(o)} (${mistakeWeight(o)} mistake): expected "${show(o.x)}"`}>
          <span className="text-ink-3 line-through">{show(o.x)}</span> <span className={cx('rounded px-0.5', weightClass(o))}>{show(o.t)}</span>
        </span>
      )
  }
}

const weightClass = (o: TypingOp) => (mistakeWeight(o) === 'half' ? 'bg-warn-soft text-warn' : 'bg-bad-soft text-bad')

function WeightTag({ op }: { op: TypingOp }) {
  const w = mistakeWeight(op)
  if (!w) return null
  return <span className={cx('rounded px-1.5 py-0.5 text-xs font-medium', weightClass(op))}>{w === 'full' ? 'Full' : 'Half'}</span>
}

/** Speed and full/half mistakes, the way many typing tests report them. A practice measure, never the RSSB marks. */
function PracticeSheet({ sheet, seconds }: { sheet: MistakeSheet; seconds: number }) {
  const kinds = mistakeKinds.filter((k) => sheet.byKind[k.key] > 0)
  return (
    <Card>
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-sm font-medium tracking-wide text-ink-3 uppercase">Typing-test sheet</h2>
        <Badge title="Full/half-mistake counting used by many typing tests. RSSB marks only correct words (left).">Practice measure · not RSSB marking</Badge>
      </div>
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        <Stat label="Gross speed" value={`${fmtNumber(sheet.grossWpm)} wpm`} sub="typed words ÷ minutes" />
        <Stat label="Net speed" value={`${fmtNumber(sheet.netWpm)} wpm`} sub="(typed − mistakes) ÷ minutes" />
        <Stat label="Error" value={`${fmtNumber(sheet.errorPercent)}%`} sub={`over ${sheet.reachedWords} words reached`} tone={sheet.errorPercent > 5 ? 'bad' : undefined} />
        <Stat label="Time" value={fmtMinutes(seconds)} />
        <Stat label="Full mistakes" value={sheet.full} tone={sheet.full ? 'bad' : undefined} sub="count 1 each" />
        <Stat label="Half mistakes" value={sheet.half} tone={sheet.half ? 'warn' : undefined} sub="count ½ each" />
        <Stat label="Mistakes" value={fmtNumber(sheet.mistakes)} sub="full + half ÷ 2" />
        <Stat label="Accuracy" value={`${fmtNumber(sheet.accuracyPercent)}%`} sub="100 − error %" />
      </div>
      {kinds.length > 0 && (
        <ul className="mt-4 flex flex-wrap gap-2" aria-label="Mistakes by type">
          {kinds.map((k) => (
            <li key={k.key} title={k.text} className="flex items-center gap-2 rounded-lg border border-line bg-surface-2 px-3 py-1.5 text-sm">
              <span className="text-ink-2">{k.label}</span>
              <span className="font-semibold text-ink tabular-nums">{sheet.byKind[k.key]}</span>
              <span className={cx('rounded px-1 text-[11px] font-medium', k.weight === 'half' ? 'bg-warn-soft text-warn' : 'bg-bad-soft text-bad')}>{k.weight === 'half' ? '½' : '1'}</span>
            </li>
          ))}
        </ul>
      )}
    </Card>
  )
}
