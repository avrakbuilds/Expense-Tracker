import {
  keepPreviousData,
  useMutation,
  useQuery,
  useQueryClient,
} from '@tanstack/react-query'
import { api, ApiError } from './api'

/** `username` is the email until an account from before usernames chooses one. */
export type User = {
  username: string
  email: string
  defaultCurrency: string | null
  /** The desktop app has one user, without an account or password. */
  desktop: boolean
}
export type Category = { id: string; name: string; expenseCount: number }
export type PaymentMethod =
  'Cash' | 'Card' | 'BankTransfer' | 'Upi' | 'Wallet' | 'Other'
export type Expense = {
  id: string
  amount: number
  currency: string
  date: string
  categoryId: string
  categoryName: string
  paymentMethod: PaymentMethod
  note: string | null
}
export type Budget = {
  id: string
  categoryId: string
  categoryName: string
  currency: string
  amount: number
  spent: number
  status: 'Ok' | 'Warning' | 'Over'
}
export type Dashboard = {
  total: number
  previousTotal: number
  count: number
  byCategory: { categoryId: string; name: string; total: number }[]
  trend: { month: string; total: number }[]
}

export const PAYMENT_METHODS: { value: PaymentMethod; label: string }[] = [
  { value: 'Card', label: 'Card' },
  { value: 'Cash', label: 'Cash' },
  { value: 'BankTransfer', label: 'Bank transfer' },
  { value: 'Upi', label: 'UPI' },
  { value: 'Wallet', label: 'Wallet' },
  { value: 'Other', label: 'Other' },
]
export const paymentLabel = (value: PaymentMethod) =>
  PAYMENT_METHODS.find((m) => m.value === value)?.label ?? value

export const ME = ['me']

/** The signed-in user, or null when signed out. */
export const useMe = () =>
  useQuery({
    queryKey: ME,
    queryFn: () =>
      api<User>('/auth/me').catch((error) => {
        if (error instanceof ApiError && error.status === 401) return null
        throw error
      }),
    staleTime: Infinity,
  })

export const useCategories = () =>
  useQuery({
    queryKey: ['data', 'categories'],
    queryFn: () => api<Category[]>('/categories'),
  })

export const useUsedCurrencies = () =>
  useQuery({
    queryKey: ['data', 'currencies'],
    queryFn: () => api<string[]>('/expenses/currencies'),
  })

/** The user's chosen currency, else the one they use most. Undefined while loading. */
export function useDefaultCurrency() {
  const me = useMe()
  const used = useUsedCurrencies()
  return (
    me.data?.defaultCurrency ??
    (used.isSuccess ? (used.data[0] ?? 'USD') : undefined)
  )
}

export const useExpenses = (query: string) =>
  useQuery({
    queryKey: ['data', 'expenses', query],
    queryFn: () =>
      api<{ items: Expense[]; total: number }>(`/expenses?${query}`),
    placeholderData: keepPreviousData,
  })

export const useBudgets = (month: string) =>
  useQuery({
    queryKey: ['data', 'budgets', month],
    queryFn: () => api<Budget[]>(`/budgets?month=${month}-01`),
  })

export const useDashboard = (month: string, currency: string | undefined) =>
  useQuery({
    queryKey: ['data', 'dashboard', month, currency],
    queryFn: () =>
      api<Dashboard>(`/dashboard?month=${month}-01&currency=${currency}`),
    enabled: !!currency,
  })

/** Forgets everything about the signed-in user, which shows the login page. */
export function useSignedOut() {
  const client = useQueryClient()
  return () => {
    // The next person on this device must not see cached data.
    client.removeQueries({ queryKey: ['data'] })
    client.setQueryData(ME, null)
  }
}

/** Any write can change totals, counts and budgets, so all user data is refetched after it. */
export function useWrite<T>(write: (input: T) => Promise<unknown>) {
  const client = useQueryClient()
  return useMutation({
    mutationFn: write,
    onSuccess: () => client.invalidateQueries({ queryKey: ['data'] }),
  })
}
