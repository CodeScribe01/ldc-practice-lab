import type { EfficiencyCheck, TaskDto, TaskEvaluation } from '../../lib/types.ts'
import { fmtMarks } from '../../lib/format.ts'
import { Badge, cx } from '../../ui/primitives.tsx'

export const outcomeTone = { correct: 'good', partial: 'warn', incorrect: 'bad', voided: 'bad' } as const
export const outcomeLabel = { correct: 'Correct', partial: 'Partly correct', incorrect: 'Not done / incorrect', voided: 'Cancelled (0 marks)' } as const

/** The question list, with guided-mode feedback when a check has been run. */
export function TaskPanel({ tasks, check, language, className }: { tasks: TaskDto[]; check: EfficiencyCheck | null; language: 'hi' | 'en'; className?: string }) {
  const byOrder = new Map<number, TaskEvaluation>((check?.tasks ?? []).map((t) => [t.order, t]))
  const total = tasks.reduce((s, t) => s + t.marks, 0)
  return (
    <div className={cx('flex flex-col overflow-hidden rounded-xl border border-line bg-surface', className)}>
      <div className="flex items-center justify-between border-b border-line px-4 py-2.5">
        <h2 className="font-semibold text-ink">Questions</h2>
        <span className="text-xs text-ink-3">
          {tasks.length} tasks · {fmtMarks(total)} marks
        </span>
      </div>
      {check && (
        <div className="border-b border-line bg-surface-2 px-4 py-2 text-sm">
          Check: <strong className="tabular-nums">{fmtMarks(check.marks)}</strong> / {fmtMarks(check.maxMarks)} marks so far
        </div>
      )}
      <ol className="flex-1 space-y-1 overflow-y-auto p-2">
        {tasks.map((t) => {
          const ev = byOrder.get(t.order)
          return (
            <li key={t.order} className={cx('rounded-lg px-3 py-2', ev && ev.outcome !== 'correct' ? 'bg-bad-soft/40' : '')}>
              <div className="flex items-start gap-2">
                <span className="mt-0.5 w-6 shrink-0 text-right text-sm font-semibold text-ink-3 tabular-nums">{t.order}.</span>
                <div className="min-w-0 flex-1">
                  <p className={cx('text-sm text-ink', language === 'hi' && 'font-hindi text-base')} lang={language}>
                    {t.instruction}
                  </p>
                  {language === 'hi' && t.instructionEn && <p className="mt-0.5 text-xs text-ink-3">{t.instructionEn}</p>}
                  <div className="mt-1 flex flex-wrap items-center gap-2">
                    <span className="text-xs text-ink-3">
                      {fmtMarks(t.marks)} mark{t.marks === 1 ? '' : 's'}
                    </span>
                    {ev && (
                      <Badge tone={outcomeTone[ev.outcome]}>
                        {outcomeLabel[ev.outcome]} · {fmtMarks(ev.marksAwarded)}
                      </Badge>
                    )}
                  </div>
                  {ev && ev.outcome !== 'correct' && (
                    <ul className="mt-1 space-y-0.5 text-xs text-ink-2">
                      {ev.voidReason && <li className="text-bad">{ev.voidReason}</li>}
                      {ev.checks
                        .filter((c) => !c.passed)
                        .slice(0, 4)
                        .map((c, i) => (
                          <li key={i}>• {c.problem ?? `${c.label}: expected ${c.expected}, found ${c.actual}`}</li>
                        ))}
                    </ul>
                  )}
                </div>
              </div>
            </li>
          )
        })}
      </ol>
    </div>
  )
}
