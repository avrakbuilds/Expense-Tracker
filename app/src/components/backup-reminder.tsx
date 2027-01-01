import { useState } from 'react'
import { toast } from 'sonner'
import { allowFolder, saveBackup } from '@/lib/backup'
import { useBackupStatus, useWrite } from '@/lib/queries'
import { inWindowsApp } from '@/lib/windows-app'
import { Button } from '@/components/ui/button'

/** Asks for a backup when the last one is old, or when the daily ones have stopped working. */
export function BackupReminder() {
  const { data: status } = useBackupStatus()
  const [dismissed, setDismissed] = useState(false)
  const blocked = status?.folderState === 'blocked'
  const failed = status?.folderState === 'failed'
  const save = useWrite(blocked ? allowFolder : saveBackup)

  if (!status || dismissed || !(blocked || failed || status.overdue))
    return null
  return (
    <div
      role='status'
      className='flex flex-wrap items-center justify-between gap-2 rounded-lg border bg-card px-page py-2 text-sm'
    >
      <p>
        {blocked
          ? `Daily backups need your permission to use the folder "${status.folder}" again.`
          : failed
            ? `The daily backup could not be saved in the folder "${status.folder}". ${inWindowsApp ? 'Start the app again.' : 'If it was moved, choose it again in Settings.'}`
            : status.backedUpAt
              ? 'You have not made a backup for more than a week.'
              : 'Your expenses are only on this device, and there is no backup yet.'}
      </p>
      <span className='flex gap-2'>
        <Button variant='ghost' size='sm' onClick={() => setDismissed(true)}>
          Later
        </Button>
        <Button
          variant='outline'
          size='sm'
          disabled={save.isPending}
          onClick={() =>
            save.mutate(undefined, {
              onError: (error) => toast.error(error.message),
            })
          }
        >
          {blocked ? 'Allow' : 'Back up now'}
        </Button>
      </span>
    </div>
  )
}
