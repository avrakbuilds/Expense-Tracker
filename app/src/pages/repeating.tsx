import { useState } from 'react'
import { CircleStop, Pencil, Plus } from 'lucide-react'
import { paymentLabel, type RepeatView } from '@/lib/data'
import { formatDate } from '@/lib/dates'
import { formatMoney } from '@/lib/money'
import { useRepeats } from '@/lib/queries'
import { deleteRepeat } from '@/lib/store'
import { PageHeader } from '@/components/controls'
import { DeleteDialog } from '@/components/delete-dialog'
import { EmptyState, QueryView } from '@/components/states'
import { Button } from '@/components/ui/button'
import { ExpenseDialog } from './expense-dialog'

const EVERY = { week: 'Weekly', month: 'Monthly', year: 'Yearly' }

export function RepeatingPage() {
  const repeats = useRepeats()
  const [editing, setEditing] = useState<RepeatView | 'new'>()
  const [stopping, setStopping] = useState<RepeatView>()

  const add = (
    <Button onClick={() => setEditing('new')}>
      <Plus aria-hidden /> Add repeating expense
    </Button>
  )

  return (
    <>
      <PageHeader title='Repeating'>{add}</PageHeader>

      <QueryView query={repeats}>
        {(list) =>
          list.length === 0 ? (
            <EmptyState title='Nothing repeats yet' action={add}>
              Rent, subscriptions and other regular costs can add themselves on
              the day they are due.
            </EmptyState>
          ) : (
            <ul className='divide-y rounded-lg border bg-card'>
              {list.map((r) => {
                const name = `${r.categoryName} ${formatMoney(r.amount, r.currency)}`
                return (
                  <li
                    key={r.id}
                    className='flex items-center gap-2 py-4 ps-page pe-2 sm:pe-4'
                  >
                    <div className='min-w-0 flex-1 text-sm'>
                      <div className='flex flex-wrap justify-between gap-x-4'>
                        <span className='truncate font-medium'>
                          {r.categoryName}
                        </span>
                        <span className='font-medium tabular-nums'>
                          {formatMoney(r.amount, r.currency)}
                        </span>
                      </div>
                      <p className='text-muted-foreground'>
                        {EVERY[r.every]},{' '}
                        {r.next ? `next on ${formatDate(r.next)}` : 'ended'}
                        {r.next && r.end && `, until ${formatDate(r.end)}`}
                      </p>
                      <p className='truncate text-muted-foreground'>
                        {paymentLabel(r.paymentMethod)}
                        {r.note && `, ${r.note}`}
                      </p>
                    </div>
                    <Button
                      variant='ghost'
                      size='icon'
                      aria-label={`Edit repeating ${name}`}
                      onClick={() => setEditing(r)}
                    >
                      <Pencil />
                    </Button>
                    <Button
                      variant='ghost'
                      size='icon'
                      aria-label={`Stop repeating ${name}`}
                      onClick={() => setStopping(r)}
                    >
                      <CircleStop />
                    </Button>
                  </li>
                )
              })}
            </ul>
          )
        }
      </QueryView>

      {editing && (
        <ExpenseDialog repeat={editing} onClose={() => setEditing(undefined)} />
      )}
      {stopping && (
        <DeleteDialog
          remove={() => deleteRepeat(stopping.id)}
          title={`Stop repeating ${stopping.categoryName}?`}
          description='No more expenses are added. The ones already added stay.'
          confirmText='Stop'
          done='Stopped'
          onClose={() => setStopping(undefined)}
        />
      )}
    </>
  )
}
