import { type ReactNode } from 'react'
import { type UseQueryResult } from '@tanstack/react-query'
import { CircleAlert } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Skeleton } from '@/components/ui/skeleton'

export function EmptyState({
  title,
  children,
  action,
}: {
  title: string
  children: ReactNode
  action?: ReactNode
}) {
  return (
    <div className='flex flex-col items-center gap-4 rounded-lg border border-dashed px-page py-12 text-center'>
      <h2 className='font-medium'>{title}</h2>
      <p className='max-w-sm text-sm text-muted-foreground'>{children}</p>
      {action}
    </div>
  )
}

export function ErrorState({
  error,
  retry,
}: {
  error: Error
  retry: () => void
}) {
  return (
    <div
      role='alert'
      className='flex flex-col items-center gap-4 rounded-lg border px-page py-12 text-center'
    >
      <CircleAlert aria-hidden className='size-6 text-destructive' />
      <p className='max-w-sm text-sm'>{error.message}</p>
      <Button variant='outline' onClick={retry}>
        Try again
      </Button>
    </div>
  )
}

/** Shows the loading or error state of a query, and its content once there is data. */
export function QueryView<T>({
  query,
  children,
}: {
  query: UseQueryResult<T>
  children: (data: T) => ReactNode
}) {
  if (query.data !== undefined) return children(query.data)
  if (query.error)
    return <ErrorState error={query.error} retry={() => query.refetch()} />
  return (
    <div role='status' className='space-y-4'>
      <span className='sr-only'>Loading</span>
      <Skeleton className='h-24 w-full' />
      <Skeleton className='h-12 w-full' />
      <Skeleton className='h-12 w-full' />
      <Skeleton className='h-12 w-full' />
    </div>
  )
}
