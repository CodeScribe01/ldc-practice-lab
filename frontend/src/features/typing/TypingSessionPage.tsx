import { useQueryClient } from '@tanstack/react-query'
import { useCallback } from 'react'
import { Link, useNavigate, useParams } from 'react-router'
import type { TypingResult } from '../../lib/types.ts'
import { TypingSession } from './TypingSession.tsx'

export default function TypingSessionPage() {
  const { id = '' } = useParams()
  const navigate = useNavigate()
  const qc = useQueryClient()
  const done = useCallback(
    (r: TypingResult) => {
      qc.setQueryData(['typing-result', r.attemptId], r)
      void qc.invalidateQueries({ queryKey: ['dashboard'] })
      navigate(r.examAttemptId ? `/exam/${r.examAttemptId}` : `/typing/result/${r.attemptId}`, { replace: true })
    },
    [navigate, qc],
  )
  return (
    <div className="mx-auto flex min-h-full max-w-6xl flex-col gap-2 p-3 sm:p-4">
      <div className="flex items-center justify-between text-sm">
        <Link
          to="/"
          className="text-ink-2 hover:text-ink"
          onClick={(e) => {
            if (!confirm('Leave this test? Your typing is saved and you can resume it, but the clock of a timed test keeps running.')) e.preventDefault()
          }}
        >
          ← LDC Practice Lab
        </Link>
      </div>
      <TypingSession key={id} attemptId={id} onFinished={done} />
    </div>
  )
}
