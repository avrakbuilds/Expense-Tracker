import { type ComponentProps, useState } from 'react'
import { CalendarDays } from 'lucide-react'
import { formatDate, formatRange, isoDate, parseDate } from '@/lib/dates'
import { cn } from '@/lib/utils'
import { Button } from '@/components/ui/button'
import { Calendar } from '@/components/ui/calendar'
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from '@/components/ui/popover'

const calendar = {
  captionLayout: 'dropdown',
  autoFocus: true,
  // The default marks today with the same shade as a selected range.
  classNames: { today: '[&>button]:font-semibold [&>button]:underline' },
  startMonth: new Date(1970, 0),
  endMonth: new Date(new Date().getFullYear() + 5, 11),
} as const

function Trigger({
  className,
  children,
  ...props
}: ComponentProps<typeof Button>) {
  return (
    <PopoverTrigger asChild>
      <Button
        type='button'
        variant='outline'
        className={cn('w-full justify-start px-3 font-normal', className)}
        {...props}
      >
        <CalendarDays aria-hidden className='text-muted-foreground' />
        <span className='truncate'>{children}</span>
      </Button>
    </PopoverTrigger>
  )
}

/** Picks one yyyy-mm-dd date. Extra props reach the trigger, so it works inside FormControl. */
export function DatePicker({
  label,
  value,
  onChange,
  ...trigger
}: {
  label: string
  value: string
  onChange: (value: string) => void
} & Omit<ComponentProps<typeof Button>, 'value' | 'onChange'>) {
  const [open, setOpen] = useState(false)
  const selected = parseDate(value)
  const text = selected ? formatDate(value) : 'Choose a date'
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <Trigger aria-label={`${label}: ${text}`} {...trigger}>
        {text}
      </Trigger>
      <PopoverContent align='start' className='w-auto p-0'>
        <Calendar
          {...calendar}
          mode='single'
          required
          selected={selected}
          defaultMonth={selected}
          onSelect={(day) => {
            onChange(isoDate(day))
            setOpen(false)
          }}
        />
      </PopoverContent>
    </Popover>
  )
}

/** Picks a range: the first click sets the start, the second the end. */
export function DateRangePicker({
  from,
  to,
  onChange,
  className,
}: {
  from: string | null
  to: string | null
  onChange: (from: string, to: string) => void
  className?: string
}) {
  const [open, setOpen] = useState(false)
  const range = { from: parseDate(from), to: parseDate(to) }
  const text = formatRange(range.from, range.to)
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <Trigger aria-label={`Dates: ${text}`} className={className}>
        {text}
      </Trigger>
      <PopoverContent align='start' className='w-auto p-0'>
        <Calendar
          {...calendar}
          mode='range'
          resetOnSelect
          selected={range}
          defaultMonth={range.from}
          onSelect={(next) => {
            onChange(
              next?.from ? isoDate(next.from) : '',
              next?.to ? isoDate(next.to) : ''
            )
            if (next?.from && next.to) setOpen(false)
          }}
        />
        <div className='border-t p-2'>
          <Button
            variant='ghost'
            size='sm'
            className='w-full'
            onClick={() => {
              onChange('', '')
              setOpen(false)
            }}
          >
            Any date
          </Button>
        </div>
      </PopoverContent>
    </Popover>
  )
}
