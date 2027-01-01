import { type ReactNode, useRef, useState } from 'react'
import { zodResolver } from '@hookform/resolvers/zod'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { useForm } from 'react-hook-form'
import { toast } from 'sonner'
import { z } from 'zod'
import { api, showFormErrors } from '@/lib/api'
import { CURRENCIES } from '@/lib/money'
import { newPassword } from '@/lib/password'
import { ME, useMe, useSignedOut } from '@/lib/queries'
import { username } from '@/lib/username'
import { ConfirmDialog } from '@/components/confirm-dialog'
import {
  Field,
  FormError,
  OptionSelect,
  PageHeader,
  SubmitButton,
} from '@/components/controls'
import { PasswordInput } from '@/components/password-input'
import { Button } from '@/components/ui/button'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import { Form } from '@/components/ui/form'
import { Input } from '@/components/ui/input'

const AUTOMATIC = 'automatic'

export function ProfilePage() {
  const { data: me } = useMe()
  if (me?.desktop)
    return (
      <div className='flex max-w-3xl flex-col gap-page'>
        <PageHeader title='Settings' />
        <div className='divide-y rounded-lg border bg-card'>
          <DefaultCurrency value={me.defaultCurrency ?? AUTOMATIC} />
          <Backup />
          <Restore />
          <MoveToNewApp />
        </div>
      </div>
    )
  return (
    <div className='flex max-w-3xl flex-col gap-page'>
      <PageHeader title='Profile' />
      <div className='divide-y rounded-lg border bg-card'>
        {me && <Username current={me.username} />}
        <Section
          title='Email'
          description='Password reset links go here. You can also log in with it.'
        >
          <p className='text-sm break-all'>{me?.email}</p>
        </Section>
        <DefaultCurrency value={me?.defaultCurrency ?? AUTOMATIC} />
        <ChangePassword />
        <MoveToNewApp />
        <LogoutEverywhere />
        <DeleteAccount />
      </div>
    </div>
  )
}

function Section({
  title,
  description,
  children,
}: {
  title: string
  description: string
  children: ReactNode
}) {
  return (
    <section className='grid gap-page p-page sm:grid-cols-2'>
      <div>
        <h2 className='text-sm font-medium'>{title}</h2>
        <p className='mt-1 text-sm text-muted-foreground'>{description}</p>
      </div>
      <div>{children}</div>
    </section>
  )
}

function Username({ current }: { current: string }) {
  const client = useQueryClient()
  const form = useForm({
    resolver: zodResolver(z.object({ username })),
    // An account from before usernames existed has its email here.
    defaultValues: { username: current.includes('@') ? '' : current },
  })
  const submit = form.handleSubmit(async (body) => {
    try {
      await api('/profile/username', { method: 'PUT', body })
      await client.invalidateQueries({ queryKey: ME })
      toast.success('Username saved')
    } catch (error) {
      showFormErrors(form, error)
    }
  })
  return (
    <Section title='Username' description='You can log in with this name.'>
      <Form {...form}>
        <form onSubmit={submit} noValidate className='grid gap-4'>
          <FormError />
          <Field
            name='username'
            label='Username'
            render={(field) => (
              <Input
                autoComplete='username'
                autoCapitalize='none'
                spellCheck={false}
                {...field}
              />
            )}
          />
          <SubmitButton className='justify-self-start'>
            Save username
          </SubmitButton>
        </form>
      </Form>
    </Section>
  )
}

function DefaultCurrency({ value }: { value: string }) {
  const client = useQueryClient()
  const save = useMutation({
    mutationFn: (currency: string) =>
      api('/profile/currency', {
        method: 'PUT',
        body: { currency: currency === AUTOMATIC ? null : currency },
      }),
    onSuccess: async () => {
      await client.invalidateQueries({ queryKey: ME })
      toast.success('Default currency saved')
    },
    onError: (error) => toast.error(error.message),
  })
  return (
    <Section
      title='Default currency'
      description='Shown first on the dashboard and picked for new expenses and budgets.'
    >
      <OptionSelect
        aria-label='Default currency'
        className='w-full'
        value={save.isPending ? save.variables : value}
        disabled={save.isPending}
        onChange={(currency) => save.mutate(currency)}
        options={[
          { value: AUTOMATIC, label: 'The one I use most' },
          ...CURRENCIES.map((c) => ({ value: c, label: c })),
        ]}
      />
    </Section>
  )
}

function Backup() {
  const open = useMutation({
    mutationFn: () => api('/desktop/backup-folder', { method: 'POST' }),
    onError: (error) => toast.error(error.message),
  })
  return (
    <Section
      title='Backup'
      description='The app saves a backup on this computer every day and keeps the last 30. Save a copy to another drive now and then, in case this computer breaks.'
    >
      <div className='flex flex-wrap gap-2'>
        <Button variant='outline' asChild>
          <a href='/api/desktop/backup' download>
            Save a copy
          </a>
        </Button>
        <Button
          variant='outline'
          disabled={open.isPending}
          onClick={() => open.mutate()}
        >
          Open daily backups
        </Button>
      </div>
    </Section>
  )
}

function Restore() {
  const client = useQueryClient()
  const input = useRef<HTMLInputElement>(null)
  const [file, setFile] = useState<File>()
  const restore = useMutation({
    mutationFn: (body: File) =>
      api('/desktop/restore', { method: 'POST', body }),
    onSuccess: async () => {
      await client.invalidateQueries()
      toast.success('Backup restored')
    },
    onError: (error) => toast.error(error.message),
    onSettled: () => setFile(undefined),
  })
  return (
    <Section
      title='Restore'
      description='Replaces everything in the app with a backup. What you have now is saved in the backups folder first.'
    >
      <Button variant='outline' onClick={() => input.current?.click()}>
        Choose a backup
      </Button>
      <input
        ref={input}
        type='file'
        accept='.db'
        hidden
        aria-label='Backup file'
        onChange={(event) => {
          setFile(event.target.files?.[0])
          // Lets the same file be chosen again.
          event.target.value = ''
        }}
      />
      <ConfirmDialog
        open={!!file}
        onOpenChange={(open) => !open && setFile(undefined)}
        title='Restore this backup?'
        desc={`All expenses, categories and budgets are replaced with the ones in ${file?.name}.`}
        confirmText='Restore'
        destructive
        isLoading={restore.isPending}
        handleConfirm={() => file && restore.mutate(file)}
      />
    </Section>
  )
}

function MoveToNewApp() {
  return (
    <Section
      title='Move to the new app'
      description='Saves your expenses, categories and budgets in a file. In the new app, open Settings and restore it.'
    >
      <Button variant='outline' asChild>
        <a href='/api/profile/export' download>
          Save the file
        </a>
      </Button>
    </Section>
  )
}

function ChangePassword() {
  const form = useForm({
    resolver: zodResolver(
      z.object({
        currentPassword: z.string().min(1, 'Enter your current password.'),
        newPassword,
      })
    ),
    defaultValues: { currentPassword: '', newPassword: '' },
  })
  const submit = form.handleSubmit(async (body) => {
    try {
      await api('/profile/password', { method: 'POST', body })
      form.reset()
      toast.success('Password changed')
    } catch (error) {
      showFormErrors(form, error)
    }
  })
  return (
    <Section
      title='Password'
      description='Changing it logs you out on your other devices.'
    >
      <Form {...form}>
        <form onSubmit={submit} noValidate className='grid gap-4'>
          <FormError />
          <Field
            name='currentPassword'
            label='Current password'
            render={(field) => (
              <PasswordInput autoComplete='current-password' {...field} />
            )}
          />
          <Field
            name='newPassword'
            label='New password (at least 10 characters)'
            render={(field) => (
              <PasswordInput autoComplete='new-password' {...field} />
            )}
          />
          <SubmitButton className='justify-self-start'>
            Change password
          </SubmitButton>
        </form>
      </Form>
    </Section>
  )
}

function LogoutEverywhere() {
  const [open, setOpen] = useState(false)
  const signedOut = useSignedOut()
  const logout = useMutation({
    mutationFn: () => api('/profile/logout-everywhere', { method: 'POST' }),
    onSuccess: signedOut,
    onError: (error) => toast.error(error.message),
  })
  return (
    <Section
      title='Log out everywhere'
      description='Use this if you lost a device or used a shared computer.'
    >
      <Button variant='outline' onClick={() => setOpen(true)}>
        Log out on all devices
      </Button>
      <ConfirmDialog
        open={open}
        onOpenChange={setOpen}
        title='Log out on all devices?'
        desc='This device is logged out now, and the others within a minute.'
        confirmText='Log out'
        isLoading={logout.isPending}
        handleConfirm={() => logout.mutate()}
      />
    </Section>
  )
}

function DeleteAccount() {
  const [open, setOpen] = useState(false)
  return (
    <Section
      title='Delete account'
      description='Removes your account, expenses, categories and budgets for good. Export your data first if you want a copy.'
    >
      <Button variant='destructive' onClick={() => setOpen(true)}>
        Delete account
      </Button>
      {open && <DeleteAccountDialog onClose={() => setOpen(false)} />}
    </Section>
  )
}

function DeleteAccountDialog({ onClose }: { onClose: () => void }) {
  const signedOut = useSignedOut()
  const form = useForm({
    resolver: zodResolver(
      z.object({ password: z.string().min(1, 'Enter your password.') })
    ),
    defaultValues: { password: '' },
  })
  const submit = form.handleSubmit(async (body) => {
    try {
      await api('/profile/delete', { method: 'POST', body })
      toast.success('Your account was deleted')
      signedOut()
    } catch (error) {
      showFormErrors(form, error)
    }
  })
  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Delete your account?</DialogTitle>
          <DialogDescription>
            Everything you recorded is deleted. This cannot be undone.
          </DialogDescription>
        </DialogHeader>
        <Form {...form}>
          <form onSubmit={submit} noValidate className='grid gap-4'>
            <FormError />
            <Field
              name='password'
              label='Enter your password to confirm'
              render={(field) => (
                <PasswordInput autoComplete='current-password' {...field} />
              )}
            />
            <DialogFooter>
              <Button type='button' variant='outline' onClick={onClose}>
                Cancel
              </Button>
              <SubmitButton variant='destructive'>Delete account</SubmitButton>
            </DialogFooter>
          </form>
        </Form>
      </DialogContent>
    </Dialog>
  )
}
