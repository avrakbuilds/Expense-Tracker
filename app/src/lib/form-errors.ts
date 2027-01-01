import {
  type FieldValues,
  type Path,
  type UseFormReturn,
} from 'react-hook-form'

/** A problem with particular form fields. */
export class FieldError extends Error {
  fields: Record<string, string>

  constructor(fields: Record<string, string>) {
    super(Object.values(fields)[0])
    this.fields = fields
  }
}

/** Puts messages next to their fields, and anything else at the form's top. */
export function showFormErrors<T extends FieldValues>(
  form: Pick<UseFormReturn<T>, 'setError' | 'getValues'>,
  error: unknown
) {
  const fields = error instanceof FieldError ? error.fields : {}
  const known = Object.entries(fields).filter(
    ([key]) => key in form.getValues()
  )
  for (const [key, message] of known) form.setError(key as Path<T>, { message })
  if (known.length === 0)
    form.setError('root', { message: (error as Error).message })
}
