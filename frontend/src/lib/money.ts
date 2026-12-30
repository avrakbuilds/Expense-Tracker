// Mirrors CurrencyAttribute in backend/ExpenseTracker.Api/Infrastructure/Validation.cs.
export const CURRENCIES = [
  'AED', 'AUD', 'BRL', 'CAD', 'CHF', 'CNY', 'DKK', 'EUR', 'GBP', 'HKD',
  'INR', 'JPY', 'MXN', 'NOK', 'NZD', 'SEK', 'SGD', 'THB', 'USD', 'ZAR',
] // prettier-ignore

export function formatMoney(amount: number, currency: string, compact = false) {
  return new Intl.NumberFormat(undefined, {
    style: 'currency',
    currency,
    ...(compact && { notation: 'compact', maximumFractionDigits: 1 }),
  }).format(amount)
}

/** Percentage change, or null when there is nothing to compare with. */
export function percentChange(current: number, previous: number) {
  return previous === 0
    ? null
    : Math.round(((current - previous) / previous) * 100)
}

/** Accepts what the API accepts: above zero, twelve digits, two decimals. */
export const AMOUNT_PATTERN = /^(?=.*[1-9])\d{1,12}(\.\d{1,2})?$/
