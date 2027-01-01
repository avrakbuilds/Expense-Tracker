import { type ComponentProps } from 'react'
import { cn } from '@/lib/utils'

/** A bar filled up to a percentage. It slides instead of changing width, which is cheap to animate. */
export function Meter({
  percent,
  fill = 'bg-primary',
  className,
  ...props
}: { percent: number; fill?: string } & ComponentProps<'div'>) {
  return (
    <div
      className={cn('h-2 overflow-hidden rounded-full bg-muted', className)}
      {...props}
    >
      <div
        className={cn(
          'h-full rounded-full transition-transform duration-300 ease-out',
          fill
        )}
        style={{ transform: `translateX(${Math.min(100, percent) - 100}%)` }}
      />
    </div>
  )
}
