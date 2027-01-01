import { toast } from 'sonner'
import { useWrite } from '@/lib/queries'
import { ConfirmDialog } from '@/components/confirm-dialog'

/** Confirms, then removes something. */
export function DeleteDialog({
  remove,
  title,
  description,
  confirmText = 'Delete',
  done = 'Deleted',
  onClose,
}: {
  remove: () => Promise<unknown>
  title: string
  description: string
  confirmText?: string
  done?: string
  onClose: () => void
}) {
  const write = useWrite(remove)
  return (
    <ConfirmDialog
      open
      onOpenChange={(open) => !open && onClose()}
      title={title}
      desc={description}
      confirmText={confirmText}
      destructive
      isLoading={write.isPending}
      handleConfirm={() =>
        write.mutate(undefined, {
          onSuccess: () => toast.success(done),
          onError: (error) => toast.error(error.message),
          onSettled: onClose,
        })
      }
    />
  )
}
