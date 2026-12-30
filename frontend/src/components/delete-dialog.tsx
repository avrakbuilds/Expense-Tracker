import { toast } from 'sonner'
import { api } from '@/lib/api'
import { useWrite } from '@/lib/queries'
import { ConfirmDialog } from '@/components/confirm-dialog'

/** Confirms, then deletes the item at the given API path. */
export function DeleteDialog({
  path,
  title,
  description,
  onClose,
}: {
  path: string
  title: string
  description: string
  onClose: () => void
}) {
  const remove = useWrite(() => api(path, { method: 'DELETE' }))
  return (
    <ConfirmDialog
      open
      onOpenChange={(open) => !open && onClose()}
      title={title}
      desc={description}
      confirmText='Delete'
      destructive
      isLoading={remove.isPending}
      handleConfirm={() =>
        remove.mutate(undefined, {
          onSuccess: () => toast.success('Deleted'),
          onError: (error) => toast.error(error.message),
          onSettled: onClose,
        })
      }
    />
  )
}
