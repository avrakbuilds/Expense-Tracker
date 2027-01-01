import { type ComponentProps, type ReactElement, type ReactNode } from 'react'
import { ChevronLeft, ChevronRight, LoaderCircle } from 'lucide-react'
import {
  type ControllerRenderProps,
  type FieldValues,
  type Path,
  useFormContext,
} from 'react-hook-form'
import { addMonths, formatMonth } from '@/lib/dates'
import { Alert, AlertDescription } from '@/components/ui/alert'
import { Button } from '@/components/ui/button'
import {
  FormControl,
  FormField,
  FormItem,
  FormLabel,
  FormMessage,
} from '@/components/ui/form'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'

export type Option = { value: string; label: string }

export function PageHeader({
  title,
  children,
}: {
  title: string
  children?: ReactNode
}) {
  return (
    <div className='flex min-h-9 flex-wrap items-center justify-between gap-4'>
      <title>{`${title} - Expense Tracker`}</title>
      <h1 className='text-2xl font-semibold tracking-tight'>{title}</h1>
      {children && (
        <div className='flex flex-wrap items-center gap-2 max-sm:w-full max-sm:*:grow'>
          {children}
        </div>
      )}
    </div>
  )
}

/** Extra props reach the trigger, so it works both inside FormControl and with an aria-label. */
export function OptionSelect({
  value,
  onChange,
  options,
  placeholder,
  ...trigger
}: {
  value: string
  onChange: (value: string) => void
  options: readonly Option[]
  placeholder?: string
} & Omit<ComponentProps<typeof SelectTrigger>, 'value' | 'onChange'>) {
  return (
    <Select value={value} onValueChange={onChange}>
      <SelectTrigger {...trigger}>
        <SelectValue placeholder={placeholder} />
      </SelectTrigger>
      <SelectContent>
        {options.map((o) => (
          <SelectItem key={o.value} value={o.value}>
            {o.label}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  )
}

export function MonthPicker({
  month,
  onChange,
}: {
  month: string
  onChange: (month: string) => void
}) {
  return (
    <div className='flex h-9 items-center rounded-md border bg-card'>
      <Button
        variant='ghost'
        size='icon'
        className='h-full'
        aria-label='Previous month'
        onClick={() => onChange(addMonths(month, -1))}
      >
        <ChevronLeft />
      </Button>
      <span
        aria-live='polite'
        className='min-w-28 grow text-center text-sm font-medium sm:min-w-36'
      >
        {formatMonth(month)}
      </span>
      <Button
        variant='ghost'
        size='icon'
        className='h-full'
        aria-label='Next month'
        onClick={() => onChange(addMonths(month, 1))}
      >
        <ChevronRight />
      </Button>
    </div>
  )
}

/** A labelled form field with its error message. */
export function Field<T extends FieldValues>({
  name,
  label,
  render,
}: {
  name: Path<T>
  label: string
  render: (field: ControllerRenderProps<T, Path<T>>) => ReactElement
}) {
  const { control } = useFormContext<T>()
  return (
    <FormField
      control={control}
      name={name}
      render={({ field }) => (
        <FormItem className='content-start'>
          <FormLabel>{label}</FormLabel>
          <FormControl>{render(field)}</FormControl>
          <FormMessage role='alert' />
        </FormItem>
      )}
    />
  )
}

export function FormError() {
  const { root } = useFormContext().formState.errors
  return root?.message ? (
    <Alert variant='destructive'>
      <AlertDescription>{root.message}</AlertDescription>
    </Alert>
  ) : null
}

export function SubmitButton({
  children,
  ...props
}: Pick<ComponentProps<typeof Button>, 'children' | 'className' | 'variant'>) {
  const { isSubmitting } = useFormContext().formState
  return (
    <Button type='submit' disabled={isSubmitting} {...props}>
      {isSubmitting && <LoaderCircle aria-hidden className='animate-spin' />}
      {children}
    </Button>
  )
}
