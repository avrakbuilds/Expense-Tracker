import { zodResolver } from '@hookform/resolvers/zod'
import { useForm } from 'react-hook-form'
import { toast } from 'sonner'
import { z } from 'zod'
import { api, showFormErrors } from '@/lib/api'
import { today } from '@/lib/dates'
import { AMOUNT_PATTERN, CURRENCIES } from '@/lib/money'
import {
  type Category,
  type Expense,
  PAYMENT_METHODS,
  useCategories,
  useDefaultCurrency,
  useUsedCurrencies,
  useWrite,
} from '@/lib/queries'
import {
  Field,
  FormError,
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

const schema = z.object({
  amount: z
    .string()
    .trim()
    .regex(AMOUNT_PATTERN, 'Enter an amount above 0, like 12.50.'),
  currency: z.string(),
  date: z.string().min(1, 'Choose a date.'),
  categoryId: z.string().min(1, 'Choose a category.'),
  paymentMethod: z.string(),
  note: z.string().max(500, 'Use at most 500 characters.'),
})

type Props = { expense?: Expense; onClose: () => void }

/** Adds an expense, or edits the one given. */
export function ExpenseDialog({ expense, onClose }: Props) {
  const categories = useCategories()
  const currencies = useUsedCurrencies()
  const defaultCurrency = useDefaultCurrency()
  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className='max-h-[calc(100svh-2rem)] overflow-y-auto'>
        <DialogHeader>
          <DialogTitle>{expense ? 'Edit expense' : 'Add expense'}</DialogTitle>
          <DialogDescription className='sr-only'>
            Amount, date, category and payment method are required.
          </DialogDescription>
        </DialogHeader>
        <QueryView query={currencies}>
          {() => (
            <QueryView query={categories}>
              {(list) => (
                <ExpenseForm
                  expense={expense}
                  onClose={onClose}
                  categories={list}
                  defaultCurrency={defaultCurrency ?? 'USD'}
                />
              )}
            </QueryView>
          )}
        </QueryView>
      </DialogContent>
    </Dialog>
  )
}

function ExpenseForm({
  expense,
  onClose,
  categories,
  defaultCurrency,
}: Props & { categories: Category[]; defaultCurrency: string }) {
  const form = useForm({
    resolver: zodResolver(schema),
    defaultValues: {
      amount: expense?.amount.toString() ?? '',
      currency: expense?.currency ?? defaultCurrency,
      date: expense?.date ?? today(),
      categoryId: expense?.categoryId ?? '',
      paymentMethod: expense?.paymentMethod ?? 'Card',
      note: expense?.note ?? '',
    },
  })
  const save = useWrite((body: unknown) =>
    expense
      ? api(`/expenses/${expense.id}`, { method: 'PUT', body })
      : api('/expenses', { method: 'POST', body })
  )

  const submit = form.handleSubmit(async (values) => {
    try {
      await save.mutateAsync({ ...values, amount: Number(values.amount) })
      toast.success(expense ? 'Expense updated' : 'Expense added')
      onClose()
    } catch (error) {
      showFormErrors(form, error)
    }
  })

  return (
    <Form {...form}>
      <form onSubmit={submit} noValidate className='grid gap-4'>
        <FormError />
        <div className='grid grid-cols-[1fr_7rem] gap-3'>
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
        <div className='grid gap-4 sm:grid-cols-2 sm:gap-3'>
          <Field
            name='date'
            label='Date'
            render={(field) => <DatePicker label='Date' {...field} />}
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
        <DialogFooter>
          <Button type='button' variant='outline' onClick={onClose}>
            Cancel
          </Button>
          <SubmitButton>
            {expense ? 'Save changes' : 'Add expense'}
          </SubmitButton>
        </DialogFooter>
      </form>
    </Form>
  )
}
