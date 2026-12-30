import { useState } from 'react'
import { zodResolver } from '@hookform/resolvers/zod'
import { CircleAlert, Pencil, Plus, Trash2, TriangleAlert } from 'lucide-react'
import { useForm } from 'react-hook-form'
import { toast } from 'sonner'
import { z } from 'zod'
import { api, showFormErrors } from '@/lib/api'
import { formatMonth } from '@/lib/dates'
import { AMOUNT_PATTERN, CURRENCIES, formatMoney } from '@/lib/money'
import { type Budget, useBudgets, useCategories, useWrite } from '@/lib/queries'
import { useView } from '@/lib/use-view'
import { cn } from '@/lib/utils'
import {
  Field,
  FormError,
  MonthPicker,
  OptionSelect,
  PageHeader,
  SubmitButton,
} from '@/components/controls'
import { DeleteDialog } from '@/components/delete-dialog'
import { EmptyState, QueryView } from '@/components/states'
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

export function BudgetsPage() {
  const { month, setMonth, currency } = useView()
  const budgets = useBudgets(month)
  const [editing, setEditing] = useState<Budget | 'new'>()
  const [deleting, setDeleting] = useState<Budget>()

  const add = (
    <Button onClick={() => setEditing('new')}>
      <Plus aria-hidden /> Add budget
    </Button>
  )

  return (
    <>
      <PageHeader title='Budgets'>
        <MonthPicker month={month} onChange={setMonth} />
        {add}
      </PageHeader>

      <QueryView query={budgets}>
        {(list) =>
          list.length === 0 ? (
            <EmptyState
              title={`No budgets for ${formatMonth(month)}`}
              action={add}
            >
              Set a monthly limit for a category and get a warning at 80% of it.
            </EmptyState>
          ) : (
            <ul className='divide-y rounded-lg border bg-card'>
              {list.map((b) => (
                <BudgetRow
                  key={b.id}
                  budget={b}
                  onEdit={() => setEditing(b)}
                  onDelete={() => setDeleting(b)}
                />
              ))}
            </ul>
          )
        }
      </QueryView>

      {editing && (
        <BudgetDialog
          budget={editing === 'new' ? undefined : editing}
          month={month}
          defaultCurrency={currency ?? 'USD'}
          onClose={() => setEditing(undefined)}
        />
      )}
      {deleting && (
        <DeleteDialog
          path={`/budgets/${deleting.id}`}
          title={`Delete the ${deleting.categoryName} budget?`}
          description='Your expenses are not affected.'
          onClose={() => setDeleting(undefined)}
        />
      )}
    </>
  )
}

function BudgetRow({
  budget: b,
  onEdit,
  onDelete,
}: {
  budget: Budget
  onEdit: () => void
  onDelete: () => void
}) {
  const left = formatMoney(Math.abs(b.amount - b.spent), b.currency)
  return (
    <li className='flex items-center gap-2 py-3 ps-4 pe-2'>
      <div className='min-w-0 flex-1 text-sm'>
        <div className='flex flex-wrap justify-between gap-x-3'>
          <span className='truncate font-medium'>{b.categoryName}</span>
          <span className='tabular-nums'>
            {formatMoney(b.spent, b.currency)}{' '}
            <span className='text-muted-foreground'>
              of {formatMoney(b.amount, b.currency)}
            </span>
          </span>
        </div>
        <div
          role='meter'
          aria-label={`${b.categoryName} budget used`}
          aria-valuemin={0}
          aria-valuemax={b.amount}
          aria-valuenow={Math.min(b.spent, b.amount)}
          aria-valuetext={`${formatMoney(b.spent, b.currency)} of ${formatMoney(b.amount, b.currency)}`}
          className='my-2 h-2 overflow-hidden rounded-full bg-muted'
        >
          <div
            className={cn(
              'h-full rounded-full',
              b.status === 'Over'
                ? 'bg-destructive'
                : b.status === 'Warning'
                  ? 'bg-warning'
                  : 'bg-primary'
            )}
            style={{ width: `${Math.min(100, (b.spent / b.amount) * 100)}%` }}
          />
        </div>
        <p className='flex items-center gap-1.5 text-muted-foreground'>
          {b.status === 'Over' && (
            <CircleAlert aria-hidden className='size-4 text-destructive' />
          )}
          {b.status === 'Warning' && (
            <TriangleAlert aria-hidden className='size-4 text-warning' />
          )}
          {b.status === 'Over'
            ? `Over budget by ${left}`
            : b.status === 'Warning'
              ? `Almost used up, ${left} left`
              : `${left} left`}
        </p>
      </div>
      <Button
        variant='ghost'
        size='icon'
        aria-label={`Edit ${b.categoryName} ${b.currency} budget`}
        onClick={onEdit}
      >
        <Pencil />
      </Button>
      <Button
        variant='ghost'
        size='icon'
        aria-label={`Delete ${b.categoryName} ${b.currency} budget`}
        onClick={onDelete}
      >
        <Trash2 />
      </Button>
    </li>
  )
}

const schema = z.object({
  categoryId: z.string().min(1, 'Choose a category.'),
  currency: z.string(),
  amount: z
    .string()
    .trim()
    .regex(AMOUNT_PATTERN, 'Enter an amount above 0, like 250.'),
})

function BudgetDialog({
  budget,
  month,
  defaultCurrency,
  onClose,
}: {
  budget?: Budget
  month: string
  defaultCurrency: string
  onClose: () => void
}) {
  const categories = useCategories()
  const form = useForm({
    resolver: zodResolver(schema),
    defaultValues: {
      categoryId: budget?.categoryId ?? '',
      currency: budget?.currency ?? defaultCurrency,
      amount: budget?.amount.toString() ?? '',
    },
  })
  const save = useWrite((body: unknown) =>
    budget
      ? api(`/budgets/${budget.id}`, { method: 'PUT', body })
      : api('/budgets', { method: 'POST', body })
  )
  const submit = form.handleSubmit(async (values) => {
    try {
      const amount = Number(values.amount)
      await save.mutateAsync(
        budget ? { amount } : { ...values, amount, month: `${month}-01` }
      )
      toast.success(budget ? 'Budget updated' : 'Budget added')
      onClose()
    } catch (error) {
      showFormErrors(form, error)
    }
  })

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>
            {budget ? `Edit ${budget.categoryName} budget` : 'Add budget'}
          </DialogTitle>
          <DialogDescription>For {formatMonth(month)}</DialogDescription>
        </DialogHeader>
        <Form {...form}>
          <form onSubmit={submit} noValidate className='grid gap-4'>
            <FormError />
            {!budget && (
              <Field
                name='categoryId'
                label='Category'
                render={(field) => (
                  <OptionSelect
                    className='w-full'
                    placeholder='Choose a category'
                    {...field}
                    options={(categories.data ?? []).map((c) => ({
                      value: c.id,
                      label: c.name,
                    }))}
                  />
                )}
              />
            )}
            <div className='grid grid-cols-[1fr_7rem] gap-3'>
              <Field
                name='amount'
                label='Monthly limit'
                render={(field) => (
                  <Input inputMode='decimal' autoComplete='off' {...field} />
                )}
              />
              <Field
                name='currency'
                label='Currency'
                render={(field) => (
                  <OptionSelect
                    className='w-full'
                    disabled={!!budget}
                    {...field}
                    options={CURRENCIES.map((c) => ({ value: c, label: c }))}
                  />
                )}
              />
            </div>
            <DialogFooter>
              <Button type='button' variant='outline' onClick={onClose}>
                Cancel
              </Button>
              <SubmitButton>{budget ? 'Save' : 'Add budget'}</SubmitButton>
            </DialogFooter>
          </form>
        </Form>
      </DialogContent>
    </Dialog>
  )
}
