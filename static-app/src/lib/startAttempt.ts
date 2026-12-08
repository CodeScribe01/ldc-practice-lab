/** Starting an attempt on a paper or passage, then opening its focused screen. */
import { useMutation } from '@tanstack/react-query'
import { useNavigate } from 'react-router'
import { newKey, post } from './api.ts'
import type { EfficiencyAttempt, EfficiencyMode, TypingAttempt, TypingMode } from './types.ts'

export function useStartTyping() {
  const navigate = useNavigate()
  return useMutation({
    mutationFn: (v: { passageSlug?: string; paperSlug?: string; mode: TypingMode; durationSeconds?: number; backspace?: 'word' | 'free' | 'off'; layout?: string }) =>
      post<TypingAttempt>('/typing-attempts', { clientKey: newKey(), ...v }),
    onSuccess: (a) => navigate(`/typing/session/${a.id}`),
  })
}

export function useStartEfficiency() {
  const navigate = useNavigate()
  return useMutation({
    mutationFn: (v: { paperSlug: string; mode: EfficiencyMode }) => post<EfficiencyAttempt>('/efficiency-attempts', { clientKey: newKey(), ...v }),
    onSuccess: (a) => navigate(`/efficiency/${a.id}`),
  })
}
