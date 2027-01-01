import { useSearchParams } from 'react-router'
import { isMonth, thisMonth } from './dates'
import { CURRENCIES } from './money'
import { useDefaultCurrency, useUsedCurrencies } from './queries'

/** The month and currency on screen, kept in the address so reload and back work. */
export function useView() {
  const [params, setParams] = useSearchParams()
  const used = useUsedCurrencies()
  const defaultCurrency = useDefaultCurrency()

  const set = (key: string, value: string) =>
    setParams(
      (previous) => {
        previous.set(key, value)
        return previous
      },
      { replace: true }
    )

  const month = params.get('month')
  const asked = params.get('currency')
  const chosen = asked && CURRENCIES.includes(asked) ? asked : undefined
  const currency = chosen ?? defaultCurrency

  return {
    month: isMonth(month) ? month : thisMonth(),
    setMonth: (value: string) => set('month', value),
    currency,
    currencies: [
      ...new Set([...(used.data ?? []), ...(currency ? [currency] : [])]),
    ],
    setCurrency: (value: string) => set('currency', value),
    used,
  }
}
