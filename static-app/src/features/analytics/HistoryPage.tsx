import { Link, useSearchParams } from 'react-router'
import { fmtDateTime, fmtMarks, fmtNumber, fmtPercent } from '../../lib/format.ts'
import type { HistoryItem } from '../../lib/types.ts'
import { Badge, Button, cx, EmptyState, Loading, PageHeader } from '../../ui/primitives.tsx'
import { historyTypeLabel, modeLabel, resultLink } from './labels.ts'
import { LoadError, QualifiedBadge } from './parts.tsx'
import { useHistory, type HistoryFilter } from './queries.ts'

const filters: Array<{ value: HistoryFilter; label: string; noun: string }> = [
  { value: 'all', label: 'All', noun: 'attempts' },
  { value: 'typing', label: 'Typing', noun: 'typing attempts' },
  { value: 'word', label: 'Word', noun: 'Word papers' },
  { value: 'excel', label: 'Excel', noun: 'Excel papers' },
  { value: 'exam', label: 'Full exam', noun: 'full exams' },
]

const isFilter = (v: string | null): v is HistoryFilter => filters.some((f) => f.value === v)

export default function HistoryPage() {
  const [params, setParams] = useSearchParams()
  const rawType = params.get('type')
  const type: HistoryFilter = isFilter(rawType) ? rawType : 'all'
  const page = Math.max(1, Number.parseInt(params.get('page') ?? '1', 10) || 1)
  const q = useHistory(type, page)

  const go = (nextType: HistoryFilter, nextPage: number) => {
    const next = new URLSearchParams()
    if (nextType !== 'all') next.set('type', nextType)
    if (nextPage > 1) next.set('page', String(nextPage))
    setParams(next)
  }

  const data = q.data
  const pages = data ? Math.max(1, Math.ceil(data.total / data.pageSize)) : 1
  const noun = filters.find((f) => f.value === type)?.noun ?? 'attempts'

  return (
    <div>
      <PageHeader title="History" subtitle="Every submitted attempt, newest first. Open a row to see its full result." />

      <div role="group" aria-label="Show attempts of type" className="mb-4 flex flex-wrap gap-2">
        {filters.map((f) => (
          <button
            key={f.value}
            type="button"
            aria-pressed={type === f.value}
            onClick={() => go(f.value, 1)}
            className={cx(
              'rounded-full border px-3 py-1.5 text-sm font-medium',
              type === f.value ? 'border-brand bg-brand-soft text-brand' : 'border-line-strong bg-surface text-ink-2 hover:bg-surface-2 hover:text-ink',
            )}
          >
            {f.label}
          </button>
        ))}
      </div>

      {q.isPending ? (
        <Loading label="Loading history…" />
      ) : q.isError ? (
        <LoadError error={q.error} onRetry={() => q.refetch()} what="your history" />
      ) : data!.total === 0 ? (
        <EmptyState
          title={`No ${noun} yet`}
          action={
            <Link to={type === 'word' ? '/practice/word' : type === 'excel' ? '/practice/excel' : type === 'exam' ? '/exam' : '/practice'} className="inline-flex h-10 items-center rounded-lg bg-brand px-4 text-sm font-medium text-brand-ink hover:brightness-110">
              Start practising
            </Link>
          }
        >
          Submitted attempts are listed here with their marks.
        </EmptyState>
      ) : data!.items.length === 0 ? (
        <EmptyState title={`Page ${page} is empty`} action={<Button onClick={() => go(type, 1)}>Go to the first page</Button>}>
          There are {data!.total} attempts in {pages} {pages === 1 ? 'page' : 'pages'}.
        </EmptyState>
      ) : (
        <div className={cx('transition-opacity', q.isPlaceholderData && 'opacity-60')} aria-busy={q.isFetching}>
          <p className="mb-2 text-sm text-ink-2" aria-live="polite">
            {(data!.page - 1) * data!.pageSize + 1}–{(data!.page - 1) * data!.pageSize + data!.items.length} of {data!.total} {noun}
          </p>

          {/* Table from md up; stacked cards on phones. */}
          <div className="hidden overflow-x-auto rounded-xl border border-line bg-surface md:block">
            <table className="w-full text-sm">
              <caption className="sr-only">Attempt history, page {data!.page} of {pages}</caption>
              <thead>
                <tr className="border-b border-line text-left text-xs text-ink-3">
                  <th scope="col" className="px-4 py-2 font-medium">
                    Date
                  </th>
                  <th scope="col" className="px-3 py-2 font-medium">
                    Type
                  </th>
                  <th scope="col" className="px-3 py-2 font-medium">
                    Title
                  </th>
                  <th scope="col" className="px-3 py-2 font-medium">
                    Mode
                  </th>
                  <th scope="col" className="px-3 py-2 text-right font-medium">
                    Marks
                  </th>
                  <th scope="col" className="px-3 py-2 font-medium">
                    Qualified
                  </th>
                  <th scope="col" className="px-4 py-2 text-right font-medium">
                    Speed · accuracy
                  </th>
                </tr>
              </thead>
              <tbody>
                {data!.items.map((it) => (
                  <tr key={`${it.type}-${it.id}`} className="border-b border-line last:border-0 hover:bg-surface-2">
                    <td className="px-4 py-2.5 whitespace-nowrap text-ink-2">{it.at ? fmtDateTime(it.at) : 'Not completed'}</td>
                    <td className="px-3 py-2.5 whitespace-nowrap text-ink">{historyTypeLabel(it)}</td>
                    <td className="max-w-80 px-3 py-2.5">
                      <Link to={resultLink(it)} className="font-medium text-ink hover:text-brand hover:underline">
                        {it.title}
                      </Link>
                      {isShort(it) && (
                        <div className="mt-0.5">
                          <Badge title="Shorter than the 400/500-word paper: marks are not comparable with the exam paper.">Short passage</Badge>
                        </div>
                      )}
                    </td>
                    <td className="px-3 py-2.5 whitespace-nowrap text-ink-2">{modeLabel(it.mode)}</td>
                    <td className="px-3 py-2.5 text-right whitespace-nowrap tabular-nums">
                      <Marks it={it} />
                    </td>
                    <td className="px-3 py-2.5">
                      <Outcome it={it} />
                    </td>
                    <td className="px-4 py-2.5 text-right whitespace-nowrap text-ink-2 tabular-nums">
                      <Speed it={it} />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <ul className="space-y-2 md:hidden">
            {data!.items.map((it) => (
              <li key={`${it.type}-${it.id}`} className="rounded-xl border border-line bg-surface px-4 py-3">
                <p className="flex flex-wrap items-center gap-x-1.5 text-xs text-ink-3">
                  <span className="font-medium text-ink-2">{historyTypeLabel(it)}</span>
                  <span>· {modeLabel(it.mode)}</span>
                  <span>· {it.at ? fmtDateTime(it.at) : 'not completed'}</span>
                </p>
                <Link to={resultLink(it)} className="mt-0.5 block font-medium text-ink hover:text-brand hover:underline">
                  {it.title}
                </Link>
                <div className="mt-2 flex flex-wrap items-center justify-between gap-2">
                  <div className="flex flex-wrap items-center gap-2 text-sm tabular-nums">
                    <Marks it={it} />
                    {isShort(it) && <Badge>Short passage</Badge>}
                  </div>
                  <Outcome it={it} />
                </div>
                {it.type === 'typing' && (
                  <p className="mt-1 text-xs text-ink-2 tabular-nums">
                    <Speed it={it} />
                  </p>
                )}
              </li>
            ))}
          </ul>

          {pages > 1 && (
            <nav aria-label="Pagination" className="mt-4 flex items-center justify-between gap-3">
              <Button variant="secondary" size="sm" disabled={page <= 1} onClick={() => go(type, page - 1)}>
                <span aria-hidden="true">←</span> Newer
              </Button>
              <span className="text-sm text-ink-2">
                Page {data!.page} of {pages}
              </span>
              <Button variant="secondary" size="sm" disabled={page >= pages} onClick={() => go(type, page + 1)}>
                Older <span aria-hidden="true">→</span>
              </Button>
            </nav>
          )}
          <p className="mt-4 text-xs text-ink-3">
            Typing marks count correct words only; speed and accuracy are practice measures. A full exam is passed only when each of the four papers reaches its own qualifying mark, so no total is shown here.
          </p>
        </div>
      )}
    </div>
  )
}

const isShort = (it: HistoryItem) => it.type === 'typing' && it.fullLength === false

function Marks({ it }: { it: HistoryItem }) {
  if (it.type === 'exam')
    return (
      <Link to={resultLink(it)} className="text-ink-2 hover:text-brand hover:underline">
        Per paper
      </Link>
    )
  return (
    <span className="text-ink">
      <span className="font-semibold">{fmtMarks(it.marks)}</span>
      <span className="text-ink-3"> / {fmtMarks(it.max)}</span>
    </span>
  )
}

function Outcome({ it }: { it: HistoryItem }) {
  if (it.type === 'exam') {
    if (it.qualified == null) return <Badge>Not completed</Badge>
    return it.qualified ? (
      <Badge tone="good">
        <span aria-hidden="true">✓</span> All four qualified
      </Badge>
    ) : (
      <Badge tone="bad">
        <span aria-hidden="true">✕</span> Not all qualified
      </Badge>
    )
  }
  return <QualifiedBadge qualified={it.qualified} na={isShort(it)} naLabel="Not comparable" />
}

function Speed({ it }: { it: HistoryItem }) {
  if (it.type !== 'typing' || it.netWpm == null) return <span className="text-ink-3">—</span>
  return (
    <>
      {fmtNumber(it.netWpm)} correct WPM · {fmtPercent(it.accuracy)}
    </>
  )
}
