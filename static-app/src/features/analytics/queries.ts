/** TanStack Query hooks for the dashboard, analytics and history endpoints. */
import { keepPreviousData, useQuery } from '@tanstack/react-query'
import { get } from '../../lib/api.ts'
import type { Dashboard, EfficiencyAnalytics, HistoryPage, OverallAnalytics, Skill, TypingAnalytics } from '../../lib/types.ts'

// Analytics change whenever an attempt is submitted elsewhere in the app, so cached data is shown at once
// and refreshed in the background on every visit (staleTime 0).
const fresh = { staleTime: 0 } as const

export const useDashboard = () =>
  useQuery({ queryKey: ['dashboard'], queryFn: ({ signal }) => get<Dashboard>('/dashboard', signal), ...fresh })

export const useOverallAnalytics = () =>
  useQuery({ queryKey: ['analytics', 'overall'], queryFn: ({ signal }) => get<OverallAnalytics>('/analytics/overall', signal), ...fresh })

export const useTypingAnalytics = (language: 'hi' | 'en') =>
  useQuery({
    queryKey: ['analytics', 'typing', language],
    queryFn: ({ signal }) => get<TypingAnalytics>(`/analytics/typing?language=${language}`, signal),
    ...fresh,
  })

export const useEfficiencyAnalytics = (application: 'word' | 'excel') =>
  useQuery({
    queryKey: ['analytics', 'efficiency', application],
    queryFn: ({ signal }) => get<EfficiencyAnalytics>(`/analytics/efficiency?application=${application}`, signal),
    ...fresh,
  })

export type HistoryFilter = 'all' | 'typing' | 'word' | 'excel' | 'exam'

export const useHistory = (type: HistoryFilter, page: number) =>
  useQuery({
    queryKey: ['history', type, page],
    queryFn: ({ signal }) => get<HistoryPage>(`/history?type=${type}&page=${page}`, signal),
    placeholderData: keepPreviousData,
    ...fresh,
  })

/** Skill catalogue (code → English/Hindi name); changes only with content updates. */
export const useSkills = () =>
  useQuery({ queryKey: ['skills'], queryFn: ({ signal }) => get<Skill[]>('/skills', signal), staleTime: Infinity })
