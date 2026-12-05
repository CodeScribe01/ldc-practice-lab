import { useQuery } from '@tanstack/react-query'
import { Link, useParams } from 'react-router'
import { get } from '../../lib/api.ts'
import { fmtDateTime, fmtMarks } from '../../lib/format.ts'
import type { ExamResult } from '../../lib/types.ts'
import { Alert, Badge, Button, Card, Loading, PageHeader } from '../../ui/primitives.tsx'

export default function ExamResultPage() {
  const { id = '' } = useParams()
  const q = useQuery({ queryKey: ['exam-result', id], queryFn: ({ signal }) => get<ExamResult>(`/exam-attempts/${id}/result`, signal) })
  if (q.isLoading) return <Loading label="Loading result sheet…" />
  if (q.error || !q.data) return <Alert tone="bad">{(q.error as Error)?.message ?? 'Result not found.'}</Alert>
  const r = q.data
  const detail = (row: ExamResult['rows'][number]) =>
    row.attemptId ? (row.kind === 'typing' ? `/typing/result/${row.attemptId}` : `/efficiency/${row.attemptId}/result`) : null

  return (
    <div className="space-y-6 print:space-y-3">
      <PageHeader
        title="Result sheet — practice simulation"
        subtitle={
          <>
            {r.cycle.name} · started {fmtDateTime(r.startedAt)}
            {r.completedAt ? ` · completed ${fmtDateTime(r.completedAt)}` : ''}
          </>
        }
        actions={
          <span className="flex gap-2 print:hidden">
            <Button variant="secondary" onClick={() => window.print()}>
              Print
            </Button>
            <Link to="/exam">
              <Button>New simulation</Button>
            </Link>
          </span>
        }
      />
      {r.status !== 'completed' && (
        <Alert tone="warn" title="This simulation is not finished">
          <Link to={`/exam/${r.id}`} className="underline">
            Continue it
          </Link>{' '}
          to complete the remaining papers.
        </Alert>
      )}

      <Card className="overflow-x-auto p-0">
        <table className="w-full text-left text-sm">
          <caption className="sr-only">Marks per paper</caption>
          <thead className="bg-surface-2 text-xs text-ink-3 uppercase">
            <tr>
              <th className="px-4 py-3 font-medium">Paper</th>
              <th className="px-4 py-3 font-medium">Subject</th>
              <th className="px-4 py-3 text-right font-medium">Marks obtained</th>
              <th className="px-4 py-3 text-right font-medium">Maximum</th>
              <th className="px-4 py-3 text-right font-medium">Qualifying</th>
              <th className="px-4 py-3 font-medium">Status</th>
              <th className="px-4 py-3 print:hidden" />
            </tr>
          </thead>
          <tbody className="divide-y divide-line">
            {r.rows.map((row) => {
              const link = detail(row)
              return (
                <tr key={row.paperNumber}>
                  <td className="px-4 py-3 font-medium text-ink">{row.paperNumber}</td>
                  <td className="px-4 py-3">
                    <span className="text-ink">{row.subject}</span>
                    {row.subjectHi && (
                      <span className="block font-hindi text-xs text-ink-3" lang="hi">
                        {row.subjectHi}
                      </span>
                    )}
                  </td>
                  <td className="px-4 py-3 text-right text-base font-semibold text-ink tabular-nums">{fmtMarks(row.marks)}</td>
                  <td className="px-4 py-3 text-right text-ink-2 tabular-nums">{fmtMarks(row.maxMarks)}</td>
                  <td className="px-4 py-3 text-right text-ink-2 tabular-nums">
                    {fmtMarks(row.qualifyingMarks)}
                    {row.qualifyingMarks !== row.officialQualifyingMarks && <span className="block text-xs text-ink-3">general {fmtMarks(row.officialQualifyingMarks)}</span>}
                  </td>
                  <td className="px-4 py-3">
                    {row.qualified === null ? <Badge>Not completed</Badge> : <Badge tone={row.qualified ? 'good' : 'bad'}>{row.qualified ? 'Qualified' : 'Not qualified'}</Badge>}
                  </td>
                  <td className="px-4 py-3 text-right print:hidden">
                    {link && (
                      <Link to={link} className="text-brand hover:underline">
                        Details
                      </Link>
                    )}
                  </td>
                </tr>
              )
            })}
          </tbody>
          <tfoot className="border-t-2 border-line-strong">
            <tr>
              <td className="px-4 py-3" />
              <td className="px-4 py-3 font-medium text-ink">Total (for information)</td>
              <td className="px-4 py-3 text-right text-base font-semibold text-ink tabular-nums">{fmtMarks(r.totalMarks)}</td>
              <td className="px-4 py-3 text-right text-ink-2 tabular-nums">{fmtMarks(r.maxTotal)}</td>
              <td colSpan={3} />
            </tr>
          </tfoot>
        </table>
      </Card>

      {r.status === 'completed' && (
        <Card className={r.qualifiedAll ? 'border-2 border-good/40' : 'border-2 border-bad/40'}>
          <p className="text-lg font-semibold text-ink">{r.qualifiedAll ? 'Qualified in all four papers' : 'Not qualified in every paper'}</p>
          <p className="mt-1 text-sm text-ink-2">{r.rule}</p>
          {r.relaxationApplied && (
            <p className="mt-1 text-sm text-ink-2">Qualifying marks shown with the relaxation you chose in your profile. The relaxation rule in this app is configurable and marked unverified.</p>
          )}
        </Card>
      )}
      <p className="text-xs text-ink-3">
        Practice result computed by LDC Practice Lab using the marking described in the RSSB directions
        {r.cycle.noticeUrl && (
          <>
            {' '}
            (
            <a href={r.cycle.noticeUrl} target="_blank" rel="noreferrer noopener" className="underline">
              official notice
            </a>
            )
          </>
        )}
        . It is not an RSSB result.
      </p>
    </div>
  )
}
