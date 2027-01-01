import { useCallback, useEffect } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { backupStatus } from './backup'
import {
  dashboard,
  type Data,
  listBudgets,
  listCategories,
  listExpenses,
  listRepeats,
  usedCurrencies,
} from './data'
import { today } from './dates'
import { load, onOtherWindowChange } from './store'

const DATA = ['data']
const BACKUP = ['backup']
let askedToKeep = false

/** Everything is read once, and each screen picks its part from it. */
const useData = <T>(select: (data: Data) => T) =>
  useQuery({
    queryKey: DATA,
    queryFn: () => load(today()),
    // Catches expenses that fall due while the app stays open.
    refetchOnWindowFocus: 'always',
    refetchInterval: 60 * 60 * 1000,
    select,
  })

export const useCategories = () => useData(listCategories)
export const useUsedCurrencies = () => useData(usedCurrencies)
export const useRepeats = () => useData(listRepeats)
export const useSettings = () => useData(pickSettings)
const pickSettings = ({ defaultCurrency }: Data) => ({ defaultCurrency })

/** The chosen currency, else the one used most. Undefined while loading. */
export const useDefaultCurrency = () => useData(pickCurrency).data
const pickCurrency = (data: Data) =>
  data.defaultCurrency ?? usedCurrencies(data)[0] ?? 'USD'

/** `filter` is the address bar's filters and sorting. */
export const useExpenses = (filter: string) =>
  useData(
    useCallback(
      (data: Data) => listExpenses(data, new URLSearchParams(filter)),
      [filter]
    )
  )

export const useBudgets = (month: string) =>
  useData(useCallback((data: Data) => listBudgets(data, month), [month]))

export const useDashboard = (month: string, currency = 'USD') =>
  useData(
    useCallback(
      (data: Data) => dashboard(data, month, currency),
      [month, currency]
    )
  )

export const useBackupStatus = () =>
  useQuery({
    queryKey: BACKUP,
    queryFn: backupStatus,
    refetchOnWindowFocus: 'always',
  })

/** Any write can change totals, counts and budgets, so everything is read again after it. */
export function useWrite<T = void>(write: (input: T) => Promise<unknown>) {
  const client = useQueryClient()
  return useMutation({
    mutationFn: write,
    onSuccess: async () => {
      // Asks the browser once not to clear the data when the device runs low on space.
      if (!askedToKeep) void navigator.storage?.persist?.()
      askedToKeep = true
      await client.invalidateQueries({ queryKey: DATA })
      void client.invalidateQueries({ queryKey: BACKUP })
    },
  })
}

/** Shows changes made in the app's other windows. */
export function useOtherWindows() {
  const client = useQueryClient()
  useEffect(
    () => onOtherWindowChange(() => void client.invalidateQueries()),
    [client]
  )
}
