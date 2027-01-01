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
        className={cn('w-full justify-start font-normal', className)}
        {...props}
      >
        <CalendarDays aria-hidden className='text-muted-foreground' />
        <span className='truncate'>{children}</span>
      </Button>
    </PopoverTrigger>
  )
}

function ClearButton(props: ComponentProps<typeof Button>) {
  return (
    <div className='border-t p-2'>
      <Button
        type='button'
        variant='ghost'
        size='sm'
        className='w-full'
        {...props}
      />
    </div>
  )
}

/** Picks one yyyy-mm-dd date. Extra props reach the trigger, so it works inside FormControl. */
export function DatePicker({
  label,
  value,
  onChange,
  none,
  ...trigger
}: {
  label: string
  value: string
  onChange: (value: string) => void
  /** Makes the date optional. Shown when there is none, and on the button that clears it. */
  none?: string
} & Omit<ComponentProps<typeof Button>, 'value' | 'onChange'>) {
  const [open, setOpen] = useState(false)
  const selected = parseDate(value)
  const text = selected ? formatDate(value) : (none ?? 'Choose a date')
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
        {none && (
          <ClearButton
            onClick={() => {
              onChange('')
              setOpen(false)
            }}
          >
            {none}
          </ClearButton>
        )}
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
        <ClearButton
          onClick={() => {
            onChange('', '')
            setOpen(false)
          }}
        >
          Any date
        </ClearButton>
      </PopoverContent>
    </Popover>
  )
}
