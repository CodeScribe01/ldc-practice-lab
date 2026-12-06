import { useQuery } from '@tanstack/react-query'
import { get } from './api.ts'
import type { ExamCycleResponse, PaperSpec } from './types.ts'

/** The active exam cycle (official rules: durations, marks, qualifying marks, workflow) from the server's configuration. */
export function useExamCycle() {
  return useQuery({
    queryKey: ['exam-cycle'],
    queryFn: ({ signal }) => get<ExamCycleResponse>('/exam-cycle', signal),
    staleTime: 10 * 60_000,
  })
}

export function usePaperSpec(number: number): PaperSpec | undefined {
  const { data } = useExamCycle()
  return data?.config.papers.find((p) => p.number === number)
}
