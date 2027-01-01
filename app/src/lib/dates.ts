// Dates travel as yyyy-mm-dd and months as yyyy-mm. toISOString would give the UTC day, which is
// yesterday or tomorrow for part of the day in most of the world.

export function isoDate(date: Date) {
  return `${thisMonth(date)}-${String(date.getDate()).padStart(2, '0')}`
}

export const today = () => isoDate(new Date())

export function thisMonth(now = new Date()) {
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`
}

export function addMonths(month: string, count: number) {
  const [year, index] = month.split('-').map(Number)
  return thisMonth(new Date(year, index - 1 + count, 1))
}

export function isMonth(value: string | null): value is string {
  return !!value && /^(19[7-9]\d|20\d\d)-(0[1-9]|1[0-2])$/.test(value)
}

/** Undefined for an empty value or one mistyped in the address bar. */
export function parseDate(value: string | null) {
  return value && /^\d{4}-\d\d-\d\d$/.test(value) ? local(value) : undefined
}

function local(date: string) {
  const [year, month, day = 1] = date.split('-').map(Number)
  return new Date(year, month - 1, day)
}

export function formatMonth(month: string, style: 'long' | 'short' = 'long') {
  return local(month).toLocaleDateString(
    undefined,
    style === 'long' ? { month: 'long', year: 'numeric' } : { month: 'short' }
  )
}

const dayFormat = new Intl.DateTimeFormat(undefined, {
  day: 'numeric',
  month: 'short',
  year: 'numeric',
})

export const formatDate = (date: string) => dayFormat.format(local(date))

/** Writes a shared month or year once, like "Dec 1 – 24, 2026". */
export function formatRange(from?: Date, to?: Date) {
  if (from && to)
    return from > to
      ? `${dayFormat.format(from)} – ${dayFormat.format(to)}`
      : dayFormat.formatRange(from, to)
  if (from) return `From ${dayFormat.format(from)}`
  if (to) return `Until ${dayFormat.format(to)}`
  return 'Any date'
}
