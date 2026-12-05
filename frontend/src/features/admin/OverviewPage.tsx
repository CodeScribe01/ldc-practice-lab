import { useQuery } from '@tanstack/react-query'
import { Link } from 'react-router'
import { get } from '../../lib/api.ts'
import { fmtNumber } from '../../lib/format.ts'
import { Card, Loading, PageHeader, Stat } from '../../ui/primitives.tsx'
import { AUTHENTICITY, authenticityInfo, qk } from './adminLib.ts'
import type { AdminStats } from './adminTypes.ts'
import { AuthenticityBadge, ErrorAlert } from './components.tsx'

export function OverviewPage() {
  const stats = useQuery({ queryKey: qk.stats, queryFn: ({ signal }) => get<AdminStats>('/admin/stats', signal) })
  const s = stats.data

  return (
    <div className="space-y-6">
      <PageHeader title="Administration" subtitle="Content, authenticity labels, exam-cycle rules and user accounts of LDC Practice Lab." />
      {stats.isPending && <Loading />}
      <ErrorAlert error={stats.error} title="Statistics could not be loaded" />
      {s && (
        <>
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
            <Stat label="Users" value={fmtNumber(s.users, 0)} />
            <Stat label="Papers" value={fmtNumber(s.papers, 0)} sub="Library papers (not generated)" />
            <Stat label="Generated papers" value={fmtNumber(s.generatedPapers, 0)} sub="Per-user model papers" />
            <Stat label="Passages" value={fmtNumber(s.passages, 0)} />
            <Stat label="Lessons" value={fmtNumber(s.lessons, 0)} />
            <Stat label="Typing attempts" value={fmtNumber(s.typingAttempts, 0)} />
            <Stat label="Efficiency attempts" value={fmtNumber(s.efficiencyAttempts, 0)} />
            <Stat label="Full-exam attempts" value={fmtNumber(s.examAttempts, 0)} />
          </div>
          <Card>
            <h2 className="text-base font-semibold text-ink">Library papers by authenticity</h2>
            {s.byAuthenticity.length === 0 ? (
              <p className="mt-2 text-sm text-ink-2">No papers yet.</p>
            ) : (
              <ul className="mt-3 divide-y divide-line">
                {[...s.byAuthenticity]
                  .sort((a, b) => AUTHENTICITY.findIndex((x) => x.value === a.authenticity) - AUTHENTICITY.findIndex((x) => x.value === b.authenticity))
                  .map((row) => (
                    <li key={row.authenticity} className="flex items-center justify-between gap-3 py-2 text-sm">
                      <span className="flex flex-wrap items-center gap-2">
                        <AuthenticityBadge value={row.authenticity} />
                        <span className="text-ink-2">{authenticityInfo(row.authenticity).label}</span>
                      </span>
                      <span className="font-semibold text-ink tabular-nums">{row.count}</span>
                    </li>
                  ))}
              </ul>
            )}
          </Card>
        </>
      )}
      <Card>
        <h2 className="text-base font-semibold text-ink">Authenticity rules</h2>
        <ul className="mt-2 list-disc space-y-1 pl-5 text-sm text-ink-2">
          {AUTHENTICITY.map((a) => (
            <li key={a.value}>
              <span className="font-medium text-ink">{a.short}</span> — {a.label.split(' — ')[1] ?? 'content written or arranged for practice.'}
            </li>
          ))}
          <li>A transcription is never an official board-issued document, even when checked line by line. Only a file issued by the board is an official original.</li>
          <li>Generated or newly written papers are model papers or practice — never previous-year papers.</li>
          <li>Official originals and verified transcriptions must cite a source; keep the original PDF under <Link className="text-brand underline" to="/admin/pdf">PDF extraction</Link> as evidence.</li>
        </ul>
      </Card>
    </div>
  )
}
