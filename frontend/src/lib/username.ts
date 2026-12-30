import { z } from 'zod'

/** The API's rules for a username. */
export const username = z
  .string()
  .trim()
  .regex(
    /^[A-Za-z0-9._-]{3,30}$/,
    'Use 3 to 30 letters, numbers, dots, dashes or underscores.'
  )
