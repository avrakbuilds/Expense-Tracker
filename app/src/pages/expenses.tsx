import { useEffect, useState } from 'react'
import { useMutation } from '@tanstack/react-query'
import {
  type ColumnDef,
  flexRender,
  getCoreRowModel,
  useReactTable,
} from '@tanstack/react-table'
import {
  ArrowDown,
  ArrowUp,
  ArrowUpDown,
  ChevronLeft,
  ChevronRight,
  Download,
  FileSpreadsheet,
  FileText,
  Pencil,
  Plus,
  Trash2,
} from 'lucide-react'
import { useSearchParams } from 'react-router'
import { toast } from 'sonner'
import { saveFile } from '@/lib/backup'
import { type Expense, PAYMENT_METHODS, paymentLabel, toCsv } from '@/lib/data'
import { formatDate, thisMonth, today } from '@/lib/dates'
import { CURRENCIES, formatMoney } from '@/lib/money'
import { useCategories, useExpenses, useUsedCurrencies } from '@/lib/queries'
import { deleteExpense, load } from '@/lib/store'
import { cn } from '@/lib/utils'
import { type Option, OptionSelect, PageHeader } from '@/components/controls'
import { DateRangePicker } from '@/components/date-picker'
import { DeleteDialog } from '@/components/delete-dialog'
import { EmptyState, QueryView } from '@/components/states'
import { Button } from '@/components/ui/button'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import { Input } from '@/components/ui/input'
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table'
import { ExpenseDialog } from './expense-dialog'

const PAGE_SIZE = 20
const FILTERS = [
  'search',
  'categoryId',
  'paymentMethod',
  'currency',
  'from',
  'to',
]
const ALL = 'all'

const columns: ColumnDef<Expense>[] = [
  {
    id: 'Date',
    header: 'Date',
    accessorKey: 'date',
    cell: ({ row }) => formatDate(row.original.date),
  },
  { id: 'Category', header: 'Category', accessorKey: 'categoryName' },
  {
    id: 'note',
    header: 'Note',
    enableSorting: false,
    cell: ({ row }) => (
      <span
        className='block max-w-64 truncate text-muted-foreground'
        title={row.original.note ?? undefined}
      >
        {row.original.note}
      </span>
    ),
  },
  {
    id: 'payment',
    header: 'Payment',
    enableSorting: false,
    cell: ({ row }) => paymentLabel(row.original.paymentMethod),
  },
  {
    id: 'Amount',
    header: 'Amount',
    accessorKey: 'amount',
    cell: ({ row }) => formatMoney(row.original.amount, row.original.currency),
  },
]

export function ExpensesPage() {
  const [params, setParams] = useSearchParams()
  const [editing, setEditing] = useState<Expense | 'new'>()
  const [deleting, setDeleting] = useState<Expense>()

  const sort = params.get('sort') ?? 'Date'
  const descending = params.get('descending') !== 'false'
  const filtered = FILTERS.some((key) => params.get(key))

  /** Changes the address, going back to page 1 unless the page itself changes. */
  const update = (changes: Record<string, string>) =>
    setParams(
      () => {
        // From the address itself, because the search timer can still hold an older copy of it.
        const next = new URLSearchParams(window.location.search)
        next.delete('page')
        for (const [key, value] of Object.entries(changes))
          if (value && value !== ALL) next.set(key, value)
          else next.delete(key)
        return next
      },
      { replace: true }
    )

  const query = new URLSearchParams({ sort, descending: String(descending) })
  for (const key of FILTERS) {
    const value = params.get(key)
    if (value) query.set(key, value)
  }
  const expenses = useExpenses(String(query))
  const total = expenses.data?.length ?? 0
  const pageCount = Math.max(1, Math.ceil(total / PAGE_SIZE))
  // Deleting the last row of the last page would otherwise leave an empty page.
  const page = Math.min(
    Math.max(1, Math.floor(Number(params.get('page'))) || 1),
    pageCount
  )

  const add = (
    <Button onClick={() => setEditing('new')}>
      <Plus aria-hidden /> Add expense
    </Button>
  )

  return (
    <>
      <PageHeader title='Expenses'>
        <ExportMenu expenses={expenses.data ?? []} />
        {add}
      </PageHeader>

      <Filters params={params} update={update} filtered={filtered} />

      <QueryView query={expenses}>
        {(matching) => {
          const items = matching.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE)
          return total === 0 ? (
            filtered ? (
              <EmptyState title='No matching expenses'>
                Try a different search or clear the filters.
              </EmptyState>
            ) : (
              <EmptyState title='No expenses yet' action={add}>
                Record what you spend and it will be listed here.
              </EmptyState>
            )
          ) : (
            <div className='flex flex-col gap-page'>
              <ExpenseTable
                items={items}
                sort={sort}
                descending={descending}
                onSort={(id, desc) =>
                  update({ sort: id, descending: desc ? '' : 'false' })
                }
                onEdit={setEditing}
                onDelete={setDeleting}
              />
              <ExpenseCards
                items={items}
                onEdit={setEditing}
                onDelete={setDeleting}
              />
              <nav
                aria-label='Pages'
                className='flex items-center justify-between text-sm text-muted-foreground'
              >
                <span>
                  {total} {total === 1 ? 'expense' : 'expenses'}
                </span>
                <span className='flex items-center gap-2'>
                  <Button
                    variant='outline'
                    size='icon'
                    aria-label='Previous page'
                    disabled={page <= 1}
                    onClick={() => update({ page: String(page - 1) })}
                  >
                    <ChevronLeft />
                  </Button>
                  Page {page} of {pageCount}
                  <Button
                    variant='outline'
                    size='icon'
                    aria-label='Next page'
                    disabled={page >= pageCount}
                    onClick={() => update({ page: String(page + 1) })}
                  >
                    <ChevronRight />
                  </Button>
                </span>
              </nav>
            </div>
          )
        }}
      </QueryView>

      {editing && (
        <ExpenseDialog
          expense={editing === 'new' ? undefined : editing}
          onClose={() => setEditing(undefined)}
        />
      )}
      {deleting && (
        <DeleteDialog
          remove={() => deleteExpense(deleting.id)}
          title='Delete this expense?'
          description={`${deleting.categoryName}, ${formatMoney(deleting.amount, deleting.currency)} on ${formatDate(deleting.date)}. This cannot be undone.`}
          onClose={() => setDeleting(undefined)}
        />
      )}
    </>
  )
}

function ExportMenu({ expenses }: { expenses: Expense[] }) {
  const save = useMutation({
    mutationFn: async (kind: 'excel' | 'csv') => {
      const month = thisMonth()
      if (kind === 'csv')
        return saveFile(toCsv(expenses), 'expenses.csv', 'text/csv')
      // Loaded on demand because few visits need it.
      const { buildReport, EXCEL } = await import('@/lib/report')
      const report = await buildReport(await load(today()), month)
      return saveFile(report, `expenses-${month}.xlsx`, EXCEL)
    },
    onError: (error) => toast.error(error.message),
  })
  const used = useUsedCurrencies()
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button
          variant='outline'
          disabled={!used.data?.length || save.isPending}
        >
          <Download aria-hidden /> Export
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align='end'>
        <DropdownMenuItem onSelect={() => save.mutate('excel')}>
          <FileSpreadsheet aria-hidden />
          <span>
            Excel report
            <span className='block text-xs text-muted-foreground'>
              Everything, with a summary and budgets
            </span>
          </span>
        </DropdownMenuItem>
        <DropdownMenuItem onSelect={() => save.mutate('csv')}>
          <FileText aria-hidden />
          <span>
            CSV
            <span className='block text-xs text-muted-foreground'>
              Only the expenses matching your filters
            </span>
          </span>
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  )
}

function Filters({
  params,
  update,
  filtered,
}: {
  params: URLSearchParams
  update: (changes: Record<string, string>) => void
  filtered: boolean
}) {
  const categories = useCategories()
  const applied = params.get('search') ?? ''
  const [search, setSearch] = useState(applied)
  const [before, setBefore] = useState(applied)
  // Empties the box when a link to this page cleared the address.
  if (applied !== before) {
    setBefore(applied)
    if (!applied) setSearch('')
  }

  // Waits for a pause in typing before searching.
  useEffect(() => {
    if (search === applied) return
    const timer = setTimeout(() => update({ search }), 300)
    return () => clearTimeout(timer)
    // eslint-disable-next-line react-hooks/exhaustive-deps -- only typing starts the timer
  }, [search])

  const select = (
    key: string,
    label: string,
    all: string,
    options: readonly Option[]
  ) => (
    <OptionSelect
      aria-label={label}
      className='w-full'
      value={params.get(key) ?? ALL}
      onChange={(value) => update({ [key]: value })}
      options={[{ value: ALL, label: all }, ...options]}
    />
  )

  return (
    <div className='grid grid-cols-2 gap-2 lg:grid-cols-[1.4fr_1.5fr_1fr_1fr_1fr_auto]'>
      <Input
        type='search'
        aria-label='Search notes and categories'
        placeholder='Search'
        className='col-span-2 lg:col-span-1'
        maxLength={100}
        value={search}
        onChange={(e) => setSearch(e.target.value)}
      />
      <DateRangePicker
        className='col-span-2 lg:col-span-1'
        from={params.get('from')}
        to={params.get('to')}
        onChange={(from, to) => update({ from, to })}
      />
      {select(
        'categoryId',
        'Category',
        'All categories',
        (categories.data ?? []).map((c) => ({ value: c.id, label: c.name }))
      )}
      {select(
        'paymentMethod',
        'Payment method',
        'Any payment',
        PAYMENT_METHODS
      )}
      {select(
        'currency',
        'Currency',
        'All currencies',
        CURRENCIES.map((c) => ({ value: c, label: c }))
      )}
      <Button
        variant='ghost'
        className='justify-self-start'
        disabled={!filtered}
        onClick={() => {
          setSearch('')
          update(Object.fromEntries(FILTERS.map((key) => [key, ''])))
        }}
      >
        Clear
      </Button>
    </div>
  )
}

type RowProps = {
  items: Expense[]
  onEdit: (expense: Expense) => void
  onDelete: (expense: Expense) => void
}

function RowActions({
  expense,
  onEdit,
  onDelete,
}: { expense: Expense } & Omit<RowProps, 'items'>) {
  const name = `${expense.categoryName} expense of ${formatMoney(expense.amount, expense.currency)}`
  return (
    <span className='flex justify-end gap-2'>
      <Button
        variant='ghost'
        size='icon'
        aria-label={`Edit ${name}`}
        onClick={() => onEdit(expense)}
      >
        <Pencil />
      </Button>
      <Button
        variant='ghost'
        size='icon'
        aria-label={`Delete ${name}`}
        onClick={() => onDelete(expense)}
      >
        <Trash2 />
      </Button>
    </span>
  )
}

function ExpenseTable({
  items,
  sort,
  descending,
  onSort,
  onEdit,
  onDelete,
}: RowProps & {
  sort: string
  descending: boolean
  onSort: (id: string, descending: boolean) => void
}) {
  // eslint-disable-next-line react-hooks/incompatible-library -- the React compiler is not used here
  const table = useReactTable({
    data: items,
    columns,
    getCoreRowModel: getCoreRowModel(),
    getRowId: (row) => row.id,
    manualSorting: true,
    manualPagination: true,
    enableSortingRemoval: false,
    state: { sorting: [{ id: sort, desc: descending }] },
    onSortingChange: (updater) => {
      const next =
        typeof updater === 'function'
          ? updater([{ id: sort, desc: descending }])
          : updater
      onSort(next[0].id, next[0].desc)
    },
  })

  return (
    <div className='hidden overflow-hidden rounded-lg border bg-card md:block'>
      <Table>
        <TableHeader className='bg-muted'>
          {table.getHeaderGroups().map((group) => (
            <TableRow key={group.id}>
              {group.headers.map(({ id, column, getContext }) => {
                const sorted = column.getIsSorted()
                const title = flexRender(column.columnDef.header, getContext())
                return (
                  <TableHead
                    key={id}
                    aria-sort={
                      sorted === 'asc'
                        ? 'ascending'
                        : sorted === 'desc'
                          ? 'descending'
                          : undefined
                    }
                    className={cn('px-4', id === 'Amount' && 'text-end')}
                  >
                    {column.getCanSort() ? (
                      <Button
                        variant='ghost'
                        size='sm'
                        className={id === 'Amount' ? '-me-2' : '-ms-2'}
                        onClick={column.getToggleSortingHandler()}
                      >
                        {title}
                        {sorted === 'asc' ? (
                          <ArrowUp aria-hidden />
                        ) : sorted === 'desc' ? (
                          <ArrowDown aria-hidden />
                        ) : (
                          <ArrowUpDown aria-hidden className='opacity-40' />
                        )}
                      </Button>
                    ) : (
                      title
                    )}
                  </TableHead>
                )
              })}
              <TableHead>
                <span className='sr-only'>Actions</span>
              </TableHead>
            </TableRow>
          ))}
        </TableHeader>
        <TableBody>
          {table.getRowModel().rows.map((row) => (
            <TableRow key={row.id}>
              {row.getVisibleCells().map((cell) => (
                <TableCell
                  key={cell.id}
                  className={cn(
                    'px-4',
                    cell.column.id === 'Amount' &&
                      'text-end font-medium tabular-nums'
                  )}
                >
                  {flexRender(cell.column.columnDef.cell, cell.getContext())}
                </TableCell>
              ))}
              <TableCell className='w-24'>
                <RowActions
                  expense={row.original}
                  onEdit={onEdit}
                  onDelete={onDelete}
                />
              </TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
    </div>
  )
}

/** The same rows for narrow screens, where a table would scroll sideways. */
function ExpenseCards({ items, onEdit, onDelete }: RowProps) {
  return (
    <ul className='divide-y rounded-lg border bg-card md:hidden'>
      {items.map((e) => (
        <li key={e.id} className='flex items-center gap-2 py-4 ps-4 pe-2'>
          <div className='min-w-0 flex-1 text-sm'>
            <p className='truncate font-medium'>{e.categoryName}</p>
            <p className='truncate text-muted-foreground'>
              {formatDate(e.date)}, {paymentLabel(e.paymentMethod)}
            </p>
            {e.note && (
              <p className='truncate text-muted-foreground'>{e.note}</p>
            )}
          </div>
          <div className='text-end'>
            <p className='pe-2 text-sm font-medium tabular-nums'>
              {formatMoney(e.amount, e.currency)}
            </p>
            <RowActions expense={e} onEdit={onEdit} onDelete={onDelete} />
          </div>
        </li>
      ))}
    </ul>
  )
}
