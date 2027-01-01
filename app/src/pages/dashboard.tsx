import { memo, useState } from 'react'
import { CircleAlert, Plus, TriangleAlert } from 'lucide-react'
import { Link } from 'react-router'
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts'
import { type Dashboard } from '@/lib/data'
import { formatMonth } from '@/lib/dates'
import { formatMoney, percentChange } from '@/lib/money'
import { useBudgets, useDashboard } from '@/lib/queries'
import { useView } from '@/lib/use-view'
import { MonthPicker, OptionSelect, PageHeader } from '@/components/controls'
import { Meter } from '@/components/meter'
import { EmptyState, ErrorState, QueryView } from '@/components/states'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { ExpenseDialog } from './expense-dialog'

export function DashboardPage() {
  const view = useView()
  const { month, currency } = view
  const dashboard = useDashboard(month, currency)
  const [adding, setAdding] = useState(false)

  return (
    <>
      <PageHeader title='Dashboard'>
        {view.currencies.length > 1 && (
          <OptionSelect
            aria-label='Currency'
            value={currency ?? ''}
            onChange={view.setCurrency}
            options={view.currencies.map((c) => ({ value: c, label: c }))}
          />
        )}
        <MonthPicker month={month} onChange={view.setMonth} />
        <Button onClick={() => setAdding(true)}>
          <Plus aria-hidden /> Add expense
        </Button>
      </PageHeader>

      {view.used.error ? (
        <ErrorState error={view.used.error} retry={() => view.used.refetch()} />
      ) : view.used.data?.length === 0 ? (
        <EmptyState
          title='No expenses yet'
          action={
            <Button onClick={() => setAdding(true)}>
              Add your first expense
            </Button>
          }
        >
          Your monthly total, category split and trend appear here once you
          record some spending.
        </EmptyState>
      ) : (
        <QueryView query={dashboard}>
          {(data) => (
            <div className='grid gap-page min-[56rem]:grid-cols-2 lg:grid-cols-5'>
              <Total data={data} month={month} currency={currency!} />
              <BudgetAlerts month={month} currency={currency!} />
              <CategorySplit data={data} month={month} currency={currency!} />
              <Trend data={data} currency={currency!} />
            </div>
          )}
        </QueryView>
      )}

      {adding && <ExpenseDialog onClose={() => setAdding(false)} />}
    </>
  )
}

type Props = { data: Dashboard; month: string; currency: string }

function Total({ data, month, currency }: Props) {
  const change = percentChange(data.total, data.previousTotal)
  return (
    <Card className='justify-between bg-muted sm:border-feature sm:bg-feature sm:text-feature-foreground lg:col-span-2'>
      <CardHeader>
        <CardTitle className='text-base'>
          Spent in {formatMonth(month)}
        </CardTitle>
      </CardHeader>
      <CardContent>
        <p
          data-testid='month-total'
          className='text-4xl font-semibold tracking-tight break-words sm:text-5xl lg:text-4xl xl:text-5xl'
        >
          {formatMoney(data.total, currency)}
        </p>
        <p className='mt-2 text-sm opacity-90'>
          {data.count} {data.count === 1 ? 'expense' : 'expenses'}
          {change !== null &&
            (change === 0
              ? ', about the same as the month before'
              : `, ${Math.abs(change)}% ${change > 0 ? 'more' : 'less'} than the month before`)}
        </p>
      </CardContent>
    </Card>
  )
}

function BudgetAlerts({ month, currency }: Omit<Props, 'data'>) {
  const budgets = useBudgets(month)
  return (
    <Card className='lg:col-span-3'>
      <CardHeader>
        <CardTitle className='text-base'>Budgets</CardTitle>
      </CardHeader>
      <CardContent>
        <QueryView query={budgets}>
          {(all) => {
            const mine = all.filter((b) => b.currency === currency)
            const alerts = mine.filter((b) => b.status !== 'Ok')
            return (
              <div className='space-y-4 text-sm'>
                {alerts.map((b) => (
                  <p key={b.id} className='flex gap-2'>
                    {b.status === 'Over' ? (
                      <CircleAlert
                        aria-hidden
                        className='h-5 w-4 shrink-0 text-destructive'
                      />
                    ) : (
                      <TriangleAlert
                        aria-hidden
                        className='h-5 w-4 shrink-0 text-warning'
                      />
                    )}
                    <span>
                      <strong className='font-medium'>{b.categoryName}</strong>{' '}
                      {b.status === 'Over'
                        ? `is ${formatMoney(b.spent - b.amount, currency)} over budget`
                        : `has ${formatMoney(b.amount - b.spent, currency)} left`}
                    </span>
                  </p>
                ))}
                {alerts.length === 0 && (
                  <p className='text-muted-foreground'>
                    {mine.length > 0
                      ? 'All budgets are on track.'
                      : `No ${currency} budgets for this month.`}
                  </p>
                )}
                <Button variant='link' asChild className='h-auto p-0'>
                  <Link to={`/budgets?month=${month}`}>
                    {mine.length > 0 ? 'See all budgets' : 'Set a budget'}
                  </Link>
                </Button>
              </div>
            )
          }}
        </QueryView>
      </CardContent>
    </Card>
  )
}

function CategorySplit({ data, month, currency }: Props) {
  return (
    <Card className='min-[56rem]:col-span-2'>
      <CardHeader>
        <CardTitle className='text-base'>By category</CardTitle>
      </CardHeader>
      <CardContent>
        {data.byCategory.length === 0 ? (
          <p className='text-sm text-muted-foreground'>
            Nothing recorded in {currency} for {formatMonth(month)}.
          </p>
        ) : (
          <ul className='space-y-4'>
            {data.byCategory.map((c) => (
              <li key={c.categoryId} className='text-sm'>
                <div className='mb-2 flex justify-between gap-4'>
                  <span className='truncate'>{c.name}</span>
                  <span className='shrink-0 tabular-nums'>
                    {formatMoney(c.total, currency)}
                    <span className='ms-2 inline-block w-9 text-end text-muted-foreground'>
                      {Math.round((c.total / data.total) * 100)}%
                    </span>
                  </span>
                </div>
                <Meter aria-hidden percent={(c.total / data.total) * 100} />
              </li>
            ))}
          </ul>
        )}
      </CardContent>
    </Card>
  )
}

// Opening a dialog re-renders the page, and drawing the chart again would hold up its animation.
const Trend = memo(function Trend({ data, currency }: Omit<Props, 'month'>) {
  const tick = { fill: 'var(--muted-foreground)', fontSize: 12 }
  return (
    <Card className='min-[56rem]:col-span-2 lg:col-span-3'>
      <CardHeader>
        <CardTitle className='text-base'>Last 6 months</CardTitle>
      </CardHeader>
      <CardContent>
        <div aria-hidden className='h-64 lg:h-80'>
          <ResponsiveContainer>
            <BarChart
              data={data.trend}
              accessibilityLayer={false}
              margin={{ top: 8, right: 0, bottom: 0, left: 0 }}
            >
              <CartesianGrid vertical={false} stroke='var(--border)' />
              <XAxis
                dataKey='month'
                tickFormatter={(m: string) => formatMonth(m, 'short')}
                axisLine={false}
                tickLine={false}
                tick={tick}
              />
              <YAxis
                width={64}
                tickFormatter={(v: number) => formatMoney(v, currency, true)}
                axisLine={false}
                tickLine={false}
                tick={tick}
              />
              <Tooltip
                cursor={{ fill: 'var(--muted)' }}
                labelFormatter={(m) => formatMonth(String(m))}
                formatter={(v) => [formatMoney(Number(v), currency), 'Spent']}
                contentStyle={{
                  background: 'var(--popover)',
                  border: '1px solid var(--border)',
                  borderRadius: 'var(--radius)',
                  fontSize: 13,
                }}
                itemStyle={{ color: 'var(--popover-foreground)' }}
              />
              <Bar
                dataKey='total'
                radius={[4, 4, 0, 0]}
                maxBarSize={24}
                isAnimationActive={false}
              >
                {data.trend.map((t, i) => (
                  <Cell
                    key={t.month}
                    fill={
                      i === data.trend.length - 1
                        ? 'var(--primary)'
                        : 'var(--chart-past)'
                    }
                  />
                ))}
              </Bar>
            </BarChart>
          </ResponsiveContainer>
        </div>
        <table className='sr-only'>
          <caption>Spending in the last 6 months</caption>
          <tbody>
            {data.trend.map((t) => (
              <tr key={t.month}>
                <th scope='row'>{formatMonth(t.month)}</th>
                <td>{formatMoney(t.total, currency)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </CardContent>
    </Card>
  )
})
