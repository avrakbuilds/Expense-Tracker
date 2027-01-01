import { zodResolver } from '@hookform/resolvers/zod'
import { useForm, useWatch } from 'react-hook-form'
import { toast } from 'sonner'
import { z } from 'zod'
import {
  type CategoryView,
  dueDates,
  type Every,
  type Expense,
  nextDate,
  PAYMENT_METHODS,
  type RepeatView,
  toCents,
} from '@/lib/data'
import { formatDate, today } from '@/lib/dates'
import { showFormErrors } from '@/lib/form-errors'
import { AMOUNT_PATTERN, CURRENCIES } from '@/lib/money'
import { useCategories, useDefaultCurrency, useWrite } from '@/lib/queries'
import { saveExpense, saveRepeat } from '@/lib/store'
import {
  Field,
  FormError,
  type Option,
  OptionSelect,
  SubmitButton,
} from '@/components/controls'
import { DatePicker } from '@/components/date-picker'
import { QueryView } from '@/components/states'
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
import { Textarea } from '@/components/ui/textarea'

const NEVER = { value: 'never', label: 'Never' } as const
const EVERY: { value: Every; label: string }[] = [
  { value: 'week', label: 'Every week' },
  { value: 'month', label: 'Every month' },
  { value: 'year', label: 'Every year' },
]

const schema = z
  .object({
    amount: z
      .string()
      .trim()
      .regex(AMOUNT_PATTERN, 'Enter an amount above 0, like 12.50.'),
    currency: z.string(),
    date: z.string().min(1, 'Choose a date.'),
    categoryId: z.string().min(1, 'Choose a category.'),
    paymentMethod: z.enum(PAYMENT_METHODS.map((m) => m.value)),
    note: z.string().max(500, 'Use at most 500 characters.'),
    every: z.enum([NEVER.value, ...EVERY.map((e) => e.value)]),
    end: z.string(),
  })
  .refine((v) => v.every === 'never' || !v.end || v.end >= v.date, {
    path: ['end'],
    error: 'Choose the same day or a later one.',
  })

type Props = {
  expense?: Expense
  /** Edits a repeat instead. 'new' starts with a monthly one. */
  repeat?: RepeatView | 'new'
  onClose: () => void
}

/** Adds an expense, which may repeat, or edits the one given. */
export function ExpenseDialog({ expense, repeat, onClose }: Props) {
  const title = expense
    ? 'Edit expense'
    : repeat === 'new'
      ? 'Add repeating expense'
      : repeat
        ? 'Edit repeating expense'
        : 'Add expense'
  const categories = useCategories()
  const defaultCurrency = useDefaultCurrency()
  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className='max-h-[calc(100svh-2rem)] overflow-y-auto'>
        <DialogHeader>
          <DialogTitle>{title}</DialogTitle>
          <DialogDescription
            className={repeat && repeat !== 'new' ? undefined : 'sr-only'}
          >
            {repeat && repeat !== 'new'
              ? 'Expenses it has already added stay as they are.'
              : 'Amount, date, category and payment method are required.'}
          </DialogDescription>
        </DialogHeader>
        <QueryView query={categories}>
          {(list) => (
            <ExpenseForm
              expense={expense}
              repeat={repeat}
              onClose={onClose}
              categories={list}
              defaultCurrency={defaultCurrency ?? 'USD'}
            />
          )}
        </QueryView>
      </DialogContent>
    </Dialog>
  )
}

function ExpenseForm({
  expense,
  repeat,
  onClose,
  categories,
  defaultCurrency,
}: Props & { categories: CategoryView[]; defaultCurrency: string }) {
  const saved = repeat === 'new' ? undefined : repeat
  const from = expense ?? saved
  // A repeat that has ended still shows the date it would have had next.
  const savedNext = saved && nextDate({ ...saved, end: null })!
  const form = useForm<z.infer<typeof schema>>({
    resolver: zodResolver(schema),
    defaultValues: {
      amount: from?.amount.toString() ?? '',
      currency: from?.currency ?? defaultCurrency,
      date: expense?.date ?? savedNext ?? today(),
      categoryId: from?.categoryId ?? '',
      paymentMethod: from?.paymentMethod ?? 'Card',
      note: from?.note ?? '',
      every: saved?.every ?? (repeat ? 'month' : 'never'),
      end: saved?.end ?? '',
    },
  })
  const save = useWrite(
    ({ date, every, end, ...values }: z.infer<typeof schema>) => {
      const input = { ...values, amount: toCents(values.amount) }
      return every === 'never'
        ? saveExpense({ ...input, date }, expense?.id)
        : saveRepeat(
            { ...input, every, start: date, end: end || null },
            saved?.id,
            saved?.done
          )
    }
  )

  const submit = form.handleSubmit(async (values) => {
    if (saved && values.date !== savedNext && values.date < today())
      return form.setError('date', { message: 'Choose today or a later day.' })
    try {
      await save.mutateAsync(values)
      toast.success(
        from
          ? 'Changes saved'
          : values.every === 'never'
            ? 'Expense added'
            : 'Repeating expense added'
      )
      onClose()
    } catch (error) {
      showFormErrors(form, error)
    }
  })

  return (
    <Form {...form}>
      <form onSubmit={submit} noValidate className='grid gap-4'>
        <FormError />
        <div className='grid grid-cols-[1fr_7rem] gap-4'>
          <Field
            name='amount'
            label='Amount'
            render={(field) => (
              <Input
                inputMode='decimal'
                autoComplete='off'
                autoFocus
                {...field}
              />
            )}
          />
          <Field
            name='currency'
            label='Currency'
            render={(field) => (
              <OptionSelect
                className='w-full'
                {...field}
                options={CURRENCIES.map((c) => ({ value: c, label: c }))}
              />
            )}
          />
        </div>
        <Field
          name='categoryId'
          label='Category'
          render={(field) => (
            <OptionSelect
              className='w-full'
              placeholder='Choose a category'
              {...field}
              options={categories.map((c) => ({ value: c.id, label: c.name }))}
            />
          )}
        />
        <div className='grid gap-4 sm:grid-cols-2'>
          <Field
            name='date'
            label={saved ? 'Next date' : repeat ? 'First date' : 'Date'}
            render={(field) => (
              <DatePicker
                label={saved ? 'Next date' : repeat ? 'First date' : 'Date'}
                {...field}
              />
            )}
          />
          <Field
            name='paymentMethod'
            label='Payment method'
            render={(field) => (
              <OptionSelect
                className='w-full'
                {...field}
                options={PAYMENT_METHODS}
              />
            )}
          />
        </div>
        <Field
          name='note'
          label='Note (optional)'
          render={(field) => <Textarea rows={2} {...field} />}
        />
        {!expense && (
          <RepeatFields options={repeat ? EVERY : [NEVER, ...EVERY]} />
        )}
        <DialogFooter>
          <Button type='button' variant='outline' onClick={onClose}>
            Cancel
          </Button>
          <SubmitButton>{from ? 'Save changes' : 'Add expense'}</SubmitButton>
        </DialogFooter>
      </form>
    </Form>
  )
}

function RepeatFields({ options }: { options: readonly Option[] }) {
  const [every, start, end] = useWatch<
    z.infer<typeof schema>,
    ['every', 'date', 'end']
  >({ name: ['every', 'date', 'end'] })
  return (
    <div className='grid gap-4 sm:grid-cols-2'>
      <Field
        name='every'
        label='Repeat'
        render={(field) => (
          <OptionSelect className='w-full' {...field} options={options} />
        )}
      />
      {every !== 'never' && (
        <>
          <Field
            name='end'
            label='Ends'
            render={(field) => (
              <DatePicker label='Ends' none='Never' {...field} />
            )}
          />
          <p className='text-sm text-muted-foreground sm:col-span-2'>
            {describe({ every, start, end: end || null, done: 0 })}
          </p>
        </>
      )}
    </div>
  )
}

/** Says what saving will do, so a mistyped year can't quietly add hundreds of expenses. */
function describe(schedule: Parameters<typeof nextDate>[0]) {
  const added = dueDates(schedule, today()).length
  const next = nextDate({ ...schedule, done: added })
  const now = added > 1 ? `${added} expenses are added now, up to today. ` : ''
  return now + (next ? `The next one is on ${formatDate(next)}.` : '')
}
