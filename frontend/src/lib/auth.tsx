import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useEffect, type ReactNode } from 'react'
import { Navigate, useLocation } from 'react-router'
import { get, post, refreshCsrf } from './api.ts'
import { applyTheme, storedTheme } from './theme.ts'
import type { Me, MeResponse } from './types.ts'
import { Loading } from '../ui/primitives.tsx'

export const meKey = ['me'] as const

export function useMe() {
  return useQuery({
    queryKey: meKey,
    queryFn: ({ signal }) => get<MeResponse>('/auth/me', signal),
    staleTime: 5 * 60_000,
    retry: (count, err) => count < 2 && (err as { offline?: boolean }).offline !== true,
  })
}

/** The signed-in user, or null. Only use below <RequireAuth>, where it is guaranteed to be loaded. */
export function useUser(): Me {
  const { data } = useMe()
  if (!data || !data.authenticated) throw new Error('useUser() used outside an authenticated route.')
  return data
}

export const isAdmin = (me: MeResponse | undefined) => !!me && me.authenticated && me.roles.includes('Administrator')

export function useLogin() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (v: { email: string; password: string; rememberMe: boolean }) => post<Me>('/auth/login', v),
    onSuccess: async (me) => {
      await refreshCsrf() // the anti-forgery token is bound to the signed-in user
      qc.clear()
      qc.setQueryData(meKey, me)
    },
  })
}

export function useRegister() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (v: { email: string; password: string; displayName: string }) => post<Me>('/auth/register', v),
    onSuccess: async (me) => {
      await refreshCsrf()
      qc.clear()
      qc.setQueryData(meKey, me)
    },
  })
}

export function useLogout() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: () => post('/auth/logout'),
    onSettled: async () => {
      qc.clear()
      qc.setQueryData(meKey, { authenticated: false })
      await refreshCsrf().catch(() => undefined)
    },
  })
}

/** Applies the profile's theme when the user signs in (the server copy wins over this browser's copy). */
export function useProfileTheme() {
  const { data } = useMe()
  const theme = data?.authenticated ? data.profile.theme : null
  useEffect(() => {
    if (theme && theme !== storedTheme()) applyTheme(theme)
  }, [theme])
}

export function RequireAuth({ children }: { children: ReactNode }) {
  const { data, isLoading, error } = useMe()
  const location = useLocation()
  if (isLoading) return <Loading label="Checking your session…" />
  if (error && !data) {
    return (
      <div className="mx-auto max-w-lg p-8 text-center text-ink-2">
        <p className="font-medium text-ink">The server cannot be reached.</p>
        <p className="mt-2 text-sm">{(error as Error).message}</p>
      </div>
    )
  }
  if (!data?.authenticated) return <Navigate to={`/login?next=${encodeURIComponent(location.pathname + location.search)}`} replace />
  return <>{children}</>
}

export function RequireAdmin({ children }: { children: ReactNode }) {
  const { data } = useMe()
  if (!isAdmin(data)) {
    return (
      <div className="mx-auto max-w-lg p-8 text-center">
        <p className="text-lg font-semibold text-ink">Administrators only</p>
        <p className="mt-2 text-sm text-ink-2">Your account does not have the Administrator role.</p>
      </div>
    )
  }
  return <>{children}</>
}
