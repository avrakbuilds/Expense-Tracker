import { describe, expect, it, vi } from 'vitest'
import { ApiError, showFormErrors, toApiError } from './api'
import { addMonths, formatRange, isMonth, isoDate, parseDate } from './dates'
import { AMOUNT_PATTERN, percentChange } from './money'

describe('dates', () => {
  it('uses the local day, not the UTC day', () => {
    expect(isoDate(new Date(2026, 0, 1, 0, 5))).toBe('2026-01-01')
    expect(isoDate(new Date(2026, 11, 31, 23, 55))).toBe('2026-12-31')
  })

  it('reads a date back as the same local day', () => {
    expect(isoDate(parseDate('2026-03-01')!)).toBe('2026-03-01')
    expect(parseDate('nonsense')).toBeUndefined()
    expect(parseDate(null)).toBeUndefined()
  })

  it('describes open and reversed ranges without failing', () => {
    const [early, late] = [new Date(2026, 0, 5), new Date(2026, 1, 9)]
    expect(formatRange()).toBe('Any date')
    expect(formatRange(early)).toMatch(/^From /)
    expect(formatRange(undefined, late)).toMatch(/^Until /)
    expect(formatRange(late, early)).toContain(' – ')
  })

  it('crosses year boundaries', () => {
    expect(addMonths('2026-12', 1)).toBe('2027-01')
    expect(addMonths('2026-01', -1)).toBe('2025-12')
  })

  it('rejects months typed into the address bar that the API would refuse', () => {
    expect(['2026-12', '2026-13', '1900-01', 'x', null].map(isMonth)).toEqual([
      true, false, false, false, false,
    ]) // prettier-ignore
  })
})

describe('money', () => {
  it.each(['0.01', '12', '12.5', '999999999999.99'])('accepts %s', (value) =>
    expect(value).toMatch(AMOUNT_PATTERN)
  )
  it.each(['0', '0.00', '-1', '1.005', '1,5', '1e3', '', '1000000000000'])(
    'rejects "%s"',
    (value) => expect(value).not.toMatch(AMOUNT_PATTERN)
  )
  it('has no percentage when last month was empty', () => {
    expect(percentChange(50, 0)).toBeNull()
    expect(percentChange(75, 100)).toBe(-25)
  })
})

describe('api errors', () => {
  const respond = (status: number, body: unknown) =>
    toApiError(new Response(JSON.stringify(body), { status }))

  it('maps validation keys to form fields', async () => {
    const error = await respond(400, {
      errors: { Amount: ['Too small'], '$.date': ['Bad date'] },
    })
    expect(error.fields).toEqual({ amount: 'Too small', date: 'Bad date' })
  })

  it('survives a response that is not JSON', async () => {
    const error = await toApiError(new Response('<html>', { status: 502 }))
    expect(error.message).toContain('on our side')
  })

  it('shows unknown fields at the top of the form', () => {
    const setError = vi.fn()
    const form = { setError, getValues: () => ({ email: '' }) }
    showFormErrors(
      form as never,
      new ApiError(400, 'Link expired', { token: 'x' })
    )
    expect(setError).toHaveBeenCalledWith('root', { message: 'Link expired' })
  })
})
