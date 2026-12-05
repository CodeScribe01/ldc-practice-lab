import { useState, type FormEvent, type ReactNode } from 'react'
import { Link, Navigate, useNavigate, useSearchParams } from 'react-router'
import { ApiError, post } from '../lib/api.ts'
import { useLogin, useMe, useRegister } from '../lib/auth.tsx'
import { Alert, Button, Field, Input } from '../ui/primitives.tsx'

function AuthShell({ title, subtitle, children, footer }: { title: string; subtitle?: ReactNode; children: ReactNode; footer?: ReactNode }) {
  return (
    <div className="flex min-h-full items-center justify-center bg-canvas px-4 py-10">
      <div className="w-full max-w-md">
        <div className="mb-6 flex items-center justify-center gap-2">
          <img src={`${import.meta.env.BASE_URL}favicon.svg`} alt="" className="h-9 w-9" />
          <span className="text-xl font-semibold text-ink">LDC Practice Lab</span>
        </div>
        <div className="rounded-2xl border border-line bg-surface p-6 shadow-sm sm:p-8">
          <h1 className="text-xl font-semibold text-ink">{title}</h1>
          {subtitle && <p className="mt-1 text-sm text-ink-2">{subtitle}</p>}
          <div className="mt-6">{children}</div>
        </div>
        {footer && <div className="mt-4 text-center text-sm text-ink-2">{footer}</div>}
        <p className="mt-6 text-center text-xs text-ink-3">
          Practice for the RSSB LDC / Junior Assistant Phase-II typing and efficiency tests. Independent tool, not affiliated with RSSB.
        </p>
      </div>
    </div>
  )
}

const safeNext = (next: string | null) => (next && next.startsWith('/') && !next.startsWith('//') ? next : '/')

export function LoginPage() {
  const [params] = useSearchParams()
  const navigate = useNavigate()
  const { data: me } = useMe()
  const login = useLogin()
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [rememberMe, setRememberMe] = useState(true)
  const next = safeNext(params.get('next'))

  if (me?.authenticated) return <Navigate to={next} replace />

  const submit = (e: FormEvent) => {
    e.preventDefault()
    login.mutate({ email: email.trim(), password, rememberMe }, { onSuccess: () => navigate(next, { replace: true }) })
  }
  const err = login.error as ApiError | null

  return (
    <AuthShell
      title="Sign in"
      subtitle="Your attempts, results and progress are saved to your account."
      footer={
        <>
          New here?{' '}
          <Link to={`/register${params.get('next') ? `?next=${encodeURIComponent(next)}` : ''}`} className="font-medium text-brand hover:underline">
            Create an account
          </Link>
        </>
      }
    >
      <form onSubmit={submit} className="space-y-4" noValidate>
        {params.get('reset') === '1' && <Alert tone="good">Password changed. Sign in with your new password.</Alert>}
        {err && <Alert tone="bad">{err.message}</Alert>}
        <Field label="Email">{(id) => <Input id={id} type="email" autoComplete="email" required value={email} onChange={(e) => setEmail(e.target.value)} />}</Field>
        <Field label="Password">
          {(id) => <Input id={id} type="password" autoComplete="current-password" required value={password} onChange={(e) => setPassword(e.target.value)} />}
        </Field>
        <div className="flex items-center justify-between text-sm">
          <label className="flex items-center gap-2 text-ink-2">
            <input type="checkbox" checked={rememberMe} onChange={(e) => setRememberMe(e.target.checked)} className="h-4 w-4 accent-brand" />
            Keep me signed in
          </label>
          <Link to="/forgot-password" className="text-brand hover:underline">
            Forgot password?
          </Link>
        </div>
        <Button type="submit" className="w-full" busy={login.isPending} disabled={!email || !password}>
          Sign in
        </Button>
      </form>
    </AuthShell>
  )
}

export function RegisterPage() {
  const [params] = useSearchParams()
  const navigate = useNavigate()
  const { data: me } = useMe()
  const register = useRegister()
  const [displayName, setDisplayName] = useState('')
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [confirm, setConfirm] = useState('')
  const [localError, setLocalError] = useState<string | null>(null)
  const next = safeNext(params.get('next'))

  if (me?.authenticated) return <Navigate to={next} replace />

  const err = register.error as ApiError | null
  const fe = err?.fieldErrors ?? {}
  const submit = (e: FormEvent) => {
    e.preventDefault()
    if (password !== confirm) {
      setLocalError('The two passwords do not match.')
      return
    }
    setLocalError(null)
    register.mutate({ displayName: displayName.trim(), email: email.trim(), password }, { onSuccess: () => navigate(next === '/' ? '/?welcome=1' : next, { replace: true }) })
  }

  return (
    <AuthShell
      title="Create your account"
      subtitle="Free practice for all four Phase-II papers: Hindi and English typing, Word and Excel."
      footer={
        <>
          Already registered?{' '}
          <Link to="/login" className="font-medium text-brand hover:underline">
            Sign in
          </Link>
        </>
      }
    >
      <form onSubmit={submit} className="space-y-4" noValidate>
        {err && !Object.keys(fe).length && <Alert tone="bad">{err.message}</Alert>}
        {fe.form && <Alert tone="bad">{fe.form.join(' ')}</Alert>}
        <Field label="Your name" error={fe.displayName?.[0]}>
          {(id) => <Input id={id} autoComplete="name" required maxLength={100} value={displayName} onChange={(e) => setDisplayName(e.target.value)} />}
        </Field>
        <Field label="Email" error={fe.email?.[0]}>
          {(id) => <Input id={id} type="email" autoComplete="email" required value={email} onChange={(e) => setEmail(e.target.value)} />}
        </Field>
        <Field label="Password" hint="At least 8 characters, with a lowercase letter and a digit." error={fe.password?.join(' ')}>
          {(id) => <Input id={id} type="password" autoComplete="new-password" required value={password} onChange={(e) => setPassword(e.target.value)} />}
        </Field>
        <Field label="Confirm password" error={localError}>
          {(id) => <Input id={id} type="password" autoComplete="new-password" required value={confirm} onChange={(e) => setConfirm(e.target.value)} />}
        </Field>
        <Button type="submit" className="w-full" busy={register.isPending} disabled={!displayName || !email || !password || !confirm}>
          Create account
        </Button>
      </form>
    </AuthShell>
  )
}

export function ForgotPasswordPage() {
  const [email, setEmail] = useState('')
  const [state, setState] = useState<{ busy: boolean; done: string | null; error: string | null }>({ busy: false, done: null, error: null })
  const submit = async (e: FormEvent) => {
    e.preventDefault()
    setState({ busy: true, done: null, error: null })
    try {
      const r = await post<{ message: string }>('/auth/forgot-password', { email: email.trim() })
      setState({ busy: false, done: r.message, error: null })
    } catch (err) {
      setState({ busy: false, done: null, error: (err as Error).message })
    }
  }
  return (
    <AuthShell
      title="Reset your password"
      subtitle="Enter the email you registered with. We will send a link to choose a new password."
      footer={
        <Link to="/login" className="text-brand hover:underline">
          Back to sign in
        </Link>
      }
    >
      {state.done ? (
        <Alert tone="good">{state.done}</Alert>
      ) : (
        <form onSubmit={submit} className="space-y-4" noValidate>
          {state.error && <Alert tone="bad">{state.error}</Alert>}
          <Field label="Email">{(id) => <Input id={id} type="email" autoComplete="email" required value={email} onChange={(e) => setEmail(e.target.value)} />}</Field>
          <Button type="submit" className="w-full" busy={state.busy} disabled={!email}>
            Send reset link
          </Button>
        </form>
      )}
    </AuthShell>
  )
}

export function ResetPasswordPage() {
  const [params] = useSearchParams()
  const navigate = useNavigate()
  const email = params.get('email') ?? ''
  const token = params.get('token') ?? ''
  const [password, setPassword] = useState('')
  const [confirm, setConfirm] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const submit = async (e: FormEvent) => {
    e.preventDefault()
    if (password !== confirm) {
      setError('The two passwords do not match.')
      return
    }
    setBusy(true)
    setError(null)
    try {
      await post('/auth/reset-password', { email, token, newPassword: password })
      navigate('/login?reset=1', { replace: true })
    } catch (err) {
      const a = err as ApiError
      setError(a.fieldErrors?.password?.join(' ') ?? a.message)
      setBusy(false)
    }
  }

  if (!email || !token) {
    return (
      <AuthShell title="Reset link incomplete">
        <Alert tone="bad">This link is missing information. Open the link from the email again, or request a new one.</Alert>
        <p className="mt-4 text-sm">
          <Link to="/forgot-password" className="text-brand hover:underline">
            Request a new link
          </Link>
        </p>
      </AuthShell>
    )
  }

  return (
    <AuthShell title="Choose a new password" subtitle={`For ${email}`}>
      <form onSubmit={submit} className="space-y-4" noValidate>
        {error && <Alert tone="bad">{error}</Alert>}
        <Field label="New password" hint="At least 8 characters, with a lowercase letter and a digit.">
          {(id) => <Input id={id} type="password" autoComplete="new-password" value={password} onChange={(e) => setPassword(e.target.value)} />}
        </Field>
        <Field label="Confirm new password">{(id) => <Input id={id} type="password" autoComplete="new-password" value={confirm} onChange={(e) => setConfirm(e.target.value)} />}</Field>
        <Button type="submit" className="w-full" busy={busy} disabled={!password || !confirm}>
          Set new password
        </Button>
      </form>
    </AuthShell>
  )
}
