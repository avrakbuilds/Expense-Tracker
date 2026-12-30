import { z } from 'zod'

/** The API's rules for a new password. */
export const newPassword = z
  .string()
  .min(10, 'Use at least 10 characters.')
  .max(128, 'Use at most 128 characters.')
