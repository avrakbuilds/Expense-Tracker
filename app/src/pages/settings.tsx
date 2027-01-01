import { type ReactNode, useRef, useState } from 'react'
import { toast } from 'sonner'
import {
  canPickFolder,
  chooseFolder,
  readBackup,
  saveBackup,
  stopFolder,
  undoRestore,
} from '@/lib/backup'
import { type Data } from '@/lib/data'
import { useInstall } from '@/lib/install'
import { CURRENCIES } from '@/lib/money'
import { useBackupStatus, useSettings, useWrite } from '@/lib/queries'
import { replaceAll, setDefaultCurrency } from '@/lib/store'
import { inWindowsApp } from '@/lib/windows-app'
import { ConfirmDialog } from '@/components/confirm-dialog'
import { OptionSelect, PageHeader } from '@/components/controls'
import { QueryView } from '@/components/states'
import { Button } from '@/components/ui/button'

const AUTOMATIC = 'automatic'
const showError = (error: Error) => toast.error(error.message)

export function SettingsPage() {
  const settings = useSettings()
  return (
    <div className='flex max-w-3xl flex-col gap-page'>
      <PageHeader title='Settings' />
      <div className='divide-y rounded-lg border bg-card'>
        {/* Only this part waits for the data, so restoring still works if it can't be read. */}
        <QueryView query={settings}>
          {({ defaultCurrency }) => (
            <DefaultCurrency value={defaultCurrency ?? AUTOMATIC} />
          )}
        </QueryView>
        <SaveBackup />
        {inWindowsApp ? (
          <Section
            title='Daily backups'
            description='Saved on each day you use the app, in %LOCALAPPDATA%\Expense Tracker\backups. The last 30 are kept.'
          />
        ) : (
          canPickFolder && <DailyBackups />
        )}
        <Restore />
        <Install />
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
  children?: ReactNode
}) {
  return (
    <section className='grid gap-page p-page sm:grid-cols-2'>
      <div>
        <h2 className='text-sm font-medium'>{title}</h2>
        <p className='mt-1 text-sm text-muted-foreground'>{description}</p>
      </div>
      <div className='flex flex-wrap items-start gap-2'>{children}</div>
    </section>
  )
}

function DefaultCurrency({ value }: { value: string }) {
  const save = useWrite((code: string) =>
    setDefaultCurrency(code === AUTOMATIC ? null : code)
  )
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
        onChange={(code) =>
          save.mutate(code, {
            onSuccess: () => toast.success('Default currency saved'),
            onError: showError,
          })
        }
        options={[
          { value: AUTOMATIC, label: 'The one I use most' },
          ...CURRENCIES.map((c) => ({ value: c, label: c })),
        ]}
      />
    </Section>
  )
}

function SaveBackup() {
  const save = useWrite(saveBackup)
  return (
    <Section
      title='Backup'
      description='Your expenses are only on this device. Keep a backup file somewhere else, such as another drive or your cloud storage. Anyone who has the file can read it.'
    >
      <Button
        variant='outline'
        disabled={save.isPending}
        onClick={() => save.mutate(undefined, { onError: showError })}
      >
        Save a backup
      </Button>
    </Section>
  )
}

function DailyBackups() {
  const status = useBackupStatus()
  const choose = useWrite(chooseFolder)
  const stop = useWrite(stopFolder)
  const folder = status.data?.folder
  return (
    <Section
      title='Daily backups'
      description={
        status.data?.folderState === 'failed'
          ? `The folder "${folder}" can't be used now. Choose it again, or another one.`
          : folder
            ? `Saved in the folder "${folder}" on each day you use the app. The last 30 are kept.`
            : 'Choose a folder once, and the app saves a backup there on each day you use it.'
      }
    >
      <Button
        variant='outline'
        disabled={choose.isPending}
        onClick={() => choose.mutate(undefined, { onError: showError })}
      >
        {folder ? 'Change folder' : 'Choose a folder'}
      </Button>
      {folder && (
        <Button
          variant='ghost'
          disabled={stop.isPending}
          onClick={() => stop.mutate(undefined, { onError: showError })}
        >
          Turn off
        </Button>
      )}
    </Section>
  )
}

function Restore() {
  const status = useBackupStatus()
  const input = useRef<HTMLInputElement>(null)
  const [chosen, setChosen] = useState<{ name: string; data: Data }>()
  const [undoing, setUndoing] = useState(false)
  const restore = useWrite(replaceAll)
  const undo = useWrite(undoRestore)
  return (
    <Section
      title='Restore'
      description='Replaces everything in the app with a backup, including one exported from the earlier version of the app.'
    >
      <Button variant='outline' onClick={() => input.current?.click()}>
        Choose a backup
      </Button>
      {status.data?.canUndo && (
        <Button variant='ghost' onClick={() => setUndoing(true)}>
          Undo the last restore
        </Button>
      )}
      <input
        ref={input}
        type='file'
        accept='.json,application/json'
        hidden
        aria-label='Backup file'
        onChange={(event) => {
          const file = event.target.files?.[0]
          // Lets the same file be chosen again.
          event.target.value = ''
          if (file)
            readBackup(file).then(
              (data) => setChosen({ name: file.name, data }),
              showError
            )
        }}
      />
      <ConfirmDialog
        open={!!chosen}
        onOpenChange={(open) => !open && setChosen(undefined)}
        title='Restore this backup?'
        desc={`${chosen?.name} has ${chosen?.data.expenses.length} ${chosen?.data.expenses.length === 1 ? 'expense' : 'expenses'}. It replaces everything in the app now. You can undo this afterwards.`}
        confirmText='Restore'
        destructive
        isLoading={restore.isPending}
        handleConfirm={() =>
          chosen &&
          restore.mutate(chosen.data, {
            onSuccess: () => toast.success('Backup restored'),
            onError: showError,
            onSettled: () => setChosen(undefined),
          })
        }
      />
      <ConfirmDialog
        open={undoing}
        onOpenChange={setUndoing}
        title='Undo the last restore?'
        desc='The app goes back to what it had just before that restore. Anything you added or changed since then is replaced.'
        confirmText='Undo restore'
        destructive
        isLoading={undo.isPending}
        handleConfirm={() =>
          undo.mutate(undefined, {
            onSuccess: () => toast.success('Put back what was there before'),
            onError: showError,
            onSettled: () => setUndoing(false),
          })
        }
      />
    </Section>
  )
}

function Install() {
  const { install, onAppleTouch } = useInstall()
  if (!install && !onAppleTouch) return null
  return (
    <Section
      title='Install'
      description={
        install
          ? 'Opens in its own window and works without internet.'
          : 'In Safari, tap Share, then Add to Home Screen. Do this before you add expenses, because the installed app starts empty.'
      }
    >
      {install && (
        <Button variant='outline' onClick={install}>
          Install the app
        </Button>
      )}
    </Section>
  )
}
