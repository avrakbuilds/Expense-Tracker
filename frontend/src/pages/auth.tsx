import { type ReactNode, useState } from 'react'
import { zodResolver } from '@hookform/resolvers/zod'
import { useQueryClient } from '@tanstack/react-query'
import { useForm } from 'react-hook-form'
import { Link, Navigate, useLocation } from 'react-router'
import { toast } from 'sonner'
import { z } from 'zod'
import { api, showFormErrors } from '@/lib/api'
import { newPassword } from '@/lib/password'
import { ME, useMe, type User } from '@/lib/queries'
import { username } from '@/lib/username'
import { Budgets, Receipt, SpendingBars } from '@/components/auth-scenery'
import { Field, FormError, SubmitButton } from '@/components/controls'
import { Brand } from '@/components/layout'
import { PasswordInput } from '@/components/password-input'
import { Checkbox } from '@/components/ui/checkbox'
import { Form } from '@/components/ui/form'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'

const email = z.email('Enter a valid email address.')

function AuthPage({ title, children }: { title: string; children: ReactNode }) {
  return (
    <div className='flex min-h-svh flex-col overflow-hidden'>
      <div className='grid flex-1 items-center justify-items-center gap-12 px-4 py-8 lg:grid-cols-[1fr_26rem_1fr]'>
        <Receipt className='hidden w-full max-w-72 -rotate-3 justify-self-end lg:block' />
        <main className='flex w-full max-w-[26rem] flex-col gap-6 rounded-xl border bg-card p-6 sm:p-8'>
          <Brand />
          <h1 className='text-2xl font-semibold tracking-tight'>{title}</h1>
          {children}
        </main>
        <Budgets className='hidden w-full max-w-72 rotate-2 justify-self-start lg:block' />
      </div>
      <SpendingBars />
    </div>
  )
}

const link = 'font-medium text-primary underline-offset-4 hover:underline'

/** Shared by login and register: both end with a signed-in user. */
function CredentialsForm({ mode }: { mode: 'login' | 'register' }) {
  const registering = mode === 'register'
  const client = useQueryClient()
  const me = useMe()
  const from = useLocation().state?.from ?? '/'
  const [rememberMe, setRememberMe] = useState(false)
  const form = useForm({
    resolver: zodResolver(
      registering
        ? z.object({
            login: z.string(),
            username,
            email,
            password: newPassword,
          })
        : z.object({
            login: z.string().trim().min(1, 'Enter your username or email.'),
            username: z.string(),
            email: z.string(),
            password: z.string().min(1, 'Enter your password.'),
          })
    ),
    defaultValues: { login: '', username: '', email: '', password: '' },
  })

  if (me.data) return <Navigate to={from} replace />

  const submit = form.handleSubmit(
    async ({ login, username, email, password }) => {
      try {
        const body = registering
          ? { username, email, password }
          : { login, password, rememberMe }
        const user = await api<User>(`/auth/${mode}`, { method: 'POST', body })
        client.removeQueries({ queryKey: ['data'] })
        client.setQueryData(ME, user)
      } catch (error) {
        showFormErrors(form, error)
      }
    }
  )

  return (
    <Form {...form}>
      <form onSubmit={submit} noValidate className='grid gap-4'>
        <FormError />
        {registering ? (
          <>
            <Field
              name='username'
              label='Username'
              render={(field) => (
                <Input
                  autoComplete='username'
                  autoCapitalize='none'
                  spellCheck={false}
                  autoFocus
                  {...field}
                />
              )}
            />
            <Field
              name='email'
              label='Email (to reset your password)'
              render={(field) => (
                <Input type='email' autoComplete='email' {...field} />
              )}
            />
          </>
        ) : (
          <Field
            name='login'
            label='Username or email'
            render={(field) => (
              <Input
                autoComplete='username'
                autoCapitalize='none'
                spellCheck={false}
                autoFocus
                {...field}
              />
            )}
          />
        )}
        <Field
          name='password'
          label={registering ? 'Password (at least 10 characters)' : 'Password'}
          render={(field) => (
            <PasswordInput
              autoComplete={registering ? 'new-password' : 'current-password'}
              {...field}
            />
          )}
        />
        {!registering && (
          <div className='flex items-center justify-between'>
            <Label className='font-normal'>
              <Checkbox
                checked={rememberMe}
                onCheckedChange={(checked) => setRememberMe(checked === true)}
              />
              Keep me logged in
            </Label>
            <Link to='/forgot-password' className={`text-sm ${link}`}>
              Forgot password?
            </Link>
          </div>
        )}
        <SubmitButton>{registering ? 'Create account' : 'Log in'}</SubmitButton>
      </form>
    </Form>
  )
}

export function LoginPage() {
  return (
    <AuthPage title='Log in'>
      <CredentialsForm mode='login' />
      <p className='text-sm text-muted-foreground'>
        New here?{' '}
        <Link to='/register' className={link}>
          Create an account
        </Link>
      </p>
    </AuthPage>
  )
}

export function RegisterPage() {
  return (
    <AuthPage title='Create your account'>
      <CredentialsForm mode='register' />
      <p className='text-sm text-muted-foreground'>
        Already have an account?{' '}
        <Link to='/login' className={link}>
          Log in
        </Link>
      </p>
    </AuthPage>
  )
}

export function ForgotPasswordPage() {
  const [sentTo, setSentTo] = useState<string>()
  const form = useForm({
    resolver: zodResolver(z.object({ email })),
    defaultValues: { email: '' },
  })
  const submit = form.handleSubmit(async (body) => {
    try {
      await api('/auth/forgot-password', { method: 'POST', body })
      setSentTo(body.email)
    } catch (error) {
      showFormErrors(form, error)
    }
  })

  return (
    <AuthPage title='Reset your password'>
      {sentTo ? (
        <p role='status' className='text-sm'>
          If an account exists for <strong>{sentTo}</strong>, a reset link is on
          its way. It works for 1 hour.
        </p>
      ) : (
        <Form {...form}>
          <form onSubmit={submit} noValidate className='grid gap-4'>
            <FormError />
            <Field
              name='email'
              label='Email'
              render={(field) => (
                <Input type='email' autoComplete='email' {...field} />
              )}
            />
            <SubmitButton>Send reset link</SubmitButton>
          </form>
        </Form>
      )}
      <Link to='/login' className={`text-sm ${link}`}>
        Back to log in
      </Link>
    </AuthPage>
  )
}

export function ResetPasswordPage() {
  // The link carries its details after the # so they never reach a server log.
  const params = new URLSearchParams(useLocation().hash.slice(1))
  const [done, setDone] = useState(false)
  const form = useForm({
    resolver: zodResolver(z.object({ password: newPassword })),
    defaultValues: { password: '' },
  })

  if (done) return <Navigate to='/login' replace />

  const submit = form.handleSubmit(async ({ password }) => {
    try {
      await api('/auth/reset-password', {
        method: 'POST',
        body: {
          email: params.get('email'),
          token: params.get('token'),
          password,
        },
      })
      toast.success('Password changed. Log in with your new password.')
      setDone(true)
    } catch (error) {
      showFormErrors(form, error)
    }
  })

  return (
    <AuthPage title='Choose a new password'>
      {params.has('token') ? (
        <Form {...form}>
          <form onSubmit={submit} noValidate className='grid gap-4'>
            <FormError />
            <Field
              name='password'
              label='New password (at least 10 characters)'
              render={(field) => (
                <PasswordInput autoComplete='new-password' {...field} />
              )}
            />
            <SubmitButton>Change password</SubmitButton>
          </form>
        </Form>
      ) : (
        <p className='text-sm'>This reset link is incomplete.</p>
      )}
      <Link to='/forgot-password' className={`text-sm ${link}`}>
        Request a new link
      </Link>
    </AuthPage>
  )
}
