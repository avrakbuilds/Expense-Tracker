import {
  Bus,
  Clapperboard,
  HeartPulse,
  type LucideIcon,
  ShoppingBasket,
  Utensils,
} from 'lucide-react'
import { cn } from '@/lib/utils'

// Decoration only: the figures are made up, and hidden from screen readers.

const RECEIPT: [LucideIcon, string, string][] = [
  [ShoppingBasket, 'Groceries', '64.20'],
  [Utensils, 'Dining out', '28.50'],
  [Bus, 'Transport', '12.00'],
  [Clapperboard, 'Entertainment', '15.99'],
  [HeartPulse, 'Health', '9.40'],
]

export function Receipt({ className }: { className?: string }) {
  return (
    <svg
      aria-hidden
      viewBox='0 0 280 400'
      className={cn('fill-foreground text-[13px]', className)}
    >
      <path
        d={`M4 4H276V386${'l-8.5 10l-8.5 -10'.repeat(16)}Z`}
        className='fill-card stroke-border'
        strokeWidth='1.5'
        strokeLinejoin='round'
      />
      <text x='28' y='44' className='text-[17px] font-semibold'>
        Saturday
      </text>
      <text x='28' y='64' className='fill-muted-foreground'>
        5 expenses
      </text>
      {RECEIPT.map(([Icon, name, amount], i) => (
        <g key={name} transform={`translate(0 ${88 + i * 42})`}>
          <rect
            x='28'
            width='30'
            height='30'
            rx='6'
            className='fill-sidebar-accent'
          />
          <Icon
            x='35'
            y='7'
            width='16'
            height='16'
            className='fill-none text-primary'
          />
          <text x='70' y='20'>
            {name}
          </text>
          <text x='252' y='20' textAnchor='end' className='tabular-nums'>
            {amount}
          </text>
        </g>
      ))}
      <path
        d='M28 312H252'
        className='stroke-input'
        strokeWidth='1.5'
        strokeDasharray='5 5'
      />
      <g className='text-[17px] font-semibold'>
        <text x='28' y='348'>
          Total
        </text>
        <text x='252' y='348' textAnchor='end' className='tabular-nums'>
          130.09
        </text>
      </g>
    </svg>
  )
}

const BUDGETS = [
  { name: 'Groceries', used: 62, bar: 'fill-primary' },
  { name: 'Dining out', used: 91, bar: 'fill-warning' },
  { name: 'Transport', used: 35, bar: 'fill-primary' },
]

export function Budgets({ className }: { className?: string }) {
  return (
    <svg
      aria-hidden
      viewBox='0 0 280 400'
      className={cn('fill-foreground text-[13px]', className)}
    >
      <rect
        x='4'
        y='4'
        width='272'
        height='214'
        rx='12'
        className='fill-card stroke-border'
        strokeWidth='1.5'
      />
      <text x='28' y='44' className='text-[17px] font-semibold'>
        Budgets
      </text>
      {BUDGETS.map(({ name, used, bar }, i) => (
        <g key={name} transform={`translate(28 ${76 + i * 46})`}>
          <text>{name}</text>
          <text
            x='224'
            textAnchor='end'
            className='fill-muted-foreground tabular-nums'
          >
            {used}%
          </text>
          <rect
            y='10'
            width='224'
            height='8'
            rx='4'
            className='fill-secondary'
          />
          <rect y='10' width={2.24 * used} height='8' rx='4' className={bar} />
        </g>
      ))}
      <Coins x={28} count={3} />
      <Coins x={106} count={6} />
      <Coins x={184} count={4} />
    </svg>
  )
}

function Coins({ x, count }: { x: number; count: number }) {
  return Array.from({ length: count }, (_, i) => (
    <g
      key={i}
      transform={`translate(${x} ${366 - i * 18})`}
      className='stroke-primary'
      strokeWidth='1.5'
    >
      <path
        d='M0 0V16C0 21 15 25 34 25S68 21 68 16V0'
        className='fill-sidebar-accent'
      />
      <ellipse cx='34' rx='34' ry='9' className='fill-card' />
    </g>
  ))
}

// Percentages of the strip's height. Phones show the first half.
const DAYS = [
  30, 48, 22, 60, 38, 74, 52, 26, 44, 66, 34, 90, 56, 28, 46, 70, 36, 58, 24,
  50, 80, 42, 62, 32, 54, 40, 68, 30,
]

/** A bar chart along the bottom of the page. */
export function SpendingBars() {
  return (
    <div aria-hidden className='flex h-20 items-end gap-2 px-2 sm:h-28 sm:px-4'>
      {DAYS.map((height, i) => (
        <div
          key={i}
          style={{ height: `${height}%` }}
          className={cn(
            'flex-1 rounded-t-sm',
            i === 11 ? 'bg-primary' : 'bg-sidebar-accent',
            i > 13 && 'max-sm:hidden'
          )}
        />
      ))}
    </div>
  )
}
