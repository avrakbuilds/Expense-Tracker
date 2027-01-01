import {
  type FieldValues,
  type Path,
  type UseFormReturn,
} from 'react-hook-form'

export class ApiError extends Error {
  status: number
  fields: Record<string, string>

  constructor(
    status: number,
    message: string,
    fields: Record<string, string> = {}
  ) {
    super(message)
    this.status = status
    this.fields = fields
  }
}

type Options = { method?: 'GET' | 'POST' | 'PUT' | 'DELETE'; body?: unknown }

export async function api<T = void>(
  path: string,
  { method = 'GET', body }: Options = {}
): Promise<T> {
  const headers: Record<string, string> = {}
  const file = body instanceof Blob
  if (body !== undefined && !file) headers['Content-Type'] = 'application/json'
  if (method !== 'GET') {
    // Fetched for every write: a cached token breaks when another tab signs in or out.
    const { token } = await api<{ token: string }>('/auth/antiforgery')
    headers['X-CSRF-TOKEN'] = token
  }

  let response: Response
  try {
    response = await fetch(`/api${path}`, {
      method,
      headers,
      body: body === undefined || file ? body : JSON.stringify(body),
    })
  } catch {
    throw new ApiError(
      0,
      'Could not reach the server. Check your connection and try again.'
    )
  }
  if (!response.ok) throw await toApiError(response)
  return (response.status === 204 ? undefined : await response.json()) as T
}

/** Turns a ProblemDetails response into an error a form can show. */
export async function toApiError(response: Response): Promise<ApiError> {
  const problem = await response.json().catch(() => null)
  const fields: Record<string, string> = {}
  for (const [key, messages] of Object.entries(problem?.errors ?? {})) {
    // Keys arrive as "Amount" from validation and "$.amount" from JSON parsing.
    const name = key.split('.').pop() ?? key
    fields[name.charAt(0).toLowerCase() + name.slice(1)] = (
      messages as string[]
    )[0]
  }
  const message =
    problem?.detail ??
    (response.status === 429
      ? 'Too many attempts. Wait a minute and try again.'
      : response.status >= 500
        ? 'Something went wrong on our side. Try again in a moment.'
        : (Object.values(fields)[0] ??
          'That did not work. Check the details and try again.'))
  return new ApiError(response.status, message, fields)
}

/** Puts server messages next to their fields, and anything else at the form's top. */
export function showFormErrors<T extends FieldValues>(
  form: Pick<UseFormReturn<T>, 'setError' | 'getValues'>,
  error: unknown
) {
  const fields = error instanceof ApiError ? error.fields : {}
  const known = Object.entries(fields).filter(
    ([key]) => key in form.getValues()
  )
  for (const [key, message] of known) form.setError(key as Path<T>, { message })
  if (known.length === 0)
    form.setError('root', { message: (error as Error).message })
}
