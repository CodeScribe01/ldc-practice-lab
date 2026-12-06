import { useQueryClient } from '@tanstack/react-query'
import { useCallback } from 'react'
import { Link, useNavigate, useParams } from 'react-router'
import type { EfficiencyResult } from '../../lib/types.ts'
import { EfficiencySession } from './EfficiencySession.tsx'

export default function EfficiencySessionPage() {
  const { id = '' } = useParams()
  const navigate = useNavigate()
  const qc = useQueryClient()
  const done = useCallback(
    (r: EfficiencyResult) => {
      qc.setQueryData(['efficiency-result', r.attemptId], r)
      void qc.invalidateQueries({ queryKey: ['dashboard'] })
      navigate(r.examAttemptId ? `/exam/${r.examAttemptId}` : `/efficiency/${r.attemptId}/result`, { replace: true })
    },
    [navigate, qc],
  )
  return (
    <div className="flex min-h-full flex-col gap-1 p-2">
      <Link
        to="/"
        className="text-xs text-ink-2 hover:text-ink"
        onClick={(e) => {
          if (!confirm('Leave this paper? Your work is saved and you can resume it, but the clock of an exam keeps running.')) e.preventDefault()
        }}
      >
        ← LDC Practice Lab
      </Link>
      <EfficiencySession key={id} attemptId={id} onFinished={done} />
    </div>
  )
}
