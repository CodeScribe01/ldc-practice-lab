import { useQuery } from '@tanstack/react-query'
import { useMemo, useState } from 'react'
import { Link, useParams } from 'react-router'
import { devlysToUnicode } from '../../engines/devlys/index.ts'
import { get } from '../../lib/api.ts'
import { fmtDateTime, fmtMarks, fmtMinutes, fmtNumber } from '../../lib/format.ts'
import type { TypingOp, TypingResult } from '../../lib/types.ts'
import { Alert, Badge, Button, Card, cx, Loading, PageHeader, Stat, Tabs } from '../../ui/primitives.tsx'
import { useStartTyping } from './TypingHub.tsx'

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
  const errors = Object.entries(r.errorCounts).filter(([k, v]) => v > 0 && k !== 'integrityInsufficientKeystrokes')
  const fullLength = m.passageWords >= (hi ? 360 : 450)

  return (
    <div className="space-y-6">
      {!compact && (
        <PageHeader
          title={`${hi ? 'Hindi' : 'English'} typing result`}
          subtitle={
            <>
              <span lang={r.language}>{r.passage.title}</span> · {modeLabel[r.mode] ?? r.mode} · {fmtDateTime(r.submittedAt)}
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
                onClick={() => start.mutate(r.paperSlug ? { paperSlug: r.paperSlug, mode: r.mode === 'exam' ? 'exam' : r.mode } : { passageSlug: r.passage.slug, mode: r.mode === 'exam' ? 'timed' : r.mode })}
              >
                Try this passage again
              </Button>
              <Link to={`/typing/${r.language}`}>
                <Button>More {hi ? 'Hindi' : 'English'} typing</Button>
              </Link>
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
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
          <Stat label="Net speed" value={`${fmtNumber(m.netWpm)} wpm`} sub="correct words per minute (practice metric)" />
          <Stat label="Gross speed" value={`${fmtNumber(m.grossWpm)} wpm`} sub="typed words per minute" />
          <Stat label="Accuracy" value={`${fmtNumber(m.accuracyPercent)}%`} sub="over the part you reached" />
          <Stat label="Time" value={fmtMinutes(m.elapsedSeconds)} />
          <Stat label="Correct" value={m.correctWords} tone="good" />
          <Stat label="Incorrect" value={m.incorrectWords} tone={m.incorrectWords ? 'bad' : undefined} />
          <Stat label="Missed" value={m.missedWords} tone={m.missedWords ? 'bad' : undefined} />
          <Stat label="Extra" value={m.extraWords} tone={m.extraWords ? 'warn' : undefined} />
          <Stat label="Typed words" value={m.typedWords} sub={`of ${m.passageWords} in the passage`} />
          <Stat label="Not reached" value={m.notAttemptedWords} sub="words after where you stopped" />
          <Stat label="Keystrokes" value={r.keystrokeCount} sub={`${r.backspaceCount} backspaces`} />
          <Stat label="Spacing errors" value={m.spacingErrors} sub={m.extraSpaces ? `${m.extraSpaces} extra spaces` : undefined} />
        </div>
      </section>

      {errors.length > 0 && (
        <Card>
          <h2 className="mb-3 font-semibold text-ink">Error types</h2>
          <ul className="flex flex-wrap gap-2">
            {errors
              .sort((a, b) => b[1] - a[1])
              .map(([k, v]) => (
                <li key={k} className="rounded-lg border border-line bg-surface-2 px-3 py-1.5 text-sm">
                  <span className="text-ink-2">{errorTypeLabel[k] ?? k}</span> <span className="font-semibold text-ink tabular-nums">{v}</span>
                </li>
              ))}
          </ul>
        </Card>
      )}

      <Comparison r={r} />

      <details className="rounded-xl border border-line bg-surface p-4 text-sm text-ink-2">
        <summary className="cursor-pointer font-medium text-ink">How these numbers are calculated</summary>
        <ul className="mt-2 list-disc space-y-1 pl-5">
          {Object.entries(r.definitions).map(([k, v]) => (
            <li key={k}>{v}</li>
          ))}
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
  const show = (w: string) => (hi ? devlysToUnicode(w) : w)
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
      {hi && <p className="mb-3 text-xs text-ink-3">Hindi words are shown in Unicode; the DevLys keys you typed are shown in grey.</p>}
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
                  <th className="py-2 font-medium">Type</th>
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
                    <td className="py-1.5 text-ink-2">{opLabel(o)}</td>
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
        <span className="rounded bg-warn-soft px-0.5 text-warn" title="Extra word">
          +{show(o.t)}
        </span>
      )
    default:
      return (
        <span title={`${opLabel(o)}: expected "${show(o.x)}"`}>
          <span className="text-ink-3 line-through">{show(o.x)}</span> <span className="rounded bg-bad-soft px-0.5 text-bad">{show(o.t)}</span>
        </span>
      )
  }
}
