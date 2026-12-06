/**
 * The candidate. This edition has no accounts: one browser profile is one candidate, and the name and preferences are
 * kept in localStorage (src/local/profile.ts). The hooks keep the shapes of the full application so pages are shared.
 */
import { useQuery } from '@tanstack/react-query'
import { useEffect } from 'react'
import { loadProfile, toMe } from '../local/profile.ts'
import { applyTheme, storedTheme } from './theme.ts'
import type { Me } from './types.ts'

export const meKey = ['me'] as const

export function useMe() {
  return useQuery({
    queryKey: meKey,
    queryFn: () => toMe(loadProfile()),
    initialData: () => toMe(loadProfile()),
    staleTime: Infinity,
  })
}

/** The candidate's name and preferences (always available: they are read synchronously from this browser). */
export function useUser(): Me {
  return useMe().data
}

/** Applies the profile's theme (the profile wins over this browser's last toggle). */
export function useProfileTheme() {
  const theme = useMe().data.profile.theme
  useEffect(() => {
    if (theme && theme !== storedTheme()) applyTheme(theme)
  }, [theme])
}
