// What the home's page asks its server (home.mjs): the answer, or its refusal in its words.

/** A refusal of the home's server, in its own words, with its status and body. */
export class HomeError extends Error {
  constructor(
    message: string,
    readonly status: number,
    readonly body: unknown,
  ) {
    super(message)
  }
}

/** The server's own words when it gave some, else the status. */
export async function call<T>(url: string, init?: RequestInit): Promise<T> {
  const response = await fetch(url, {
    ...init,
    // home.mjs refuses /api/home without it: a page of another site cannot set it.
    headers: { 'content-type': 'application/json', 'x-tranchant': 'home' },
  }).catch(() => undefined)
  if (!response)
    throw new Error('Tranchant does not answer: run tranchant, or /tranchant, again')
  const body: unknown = await response.json().catch(() => undefined)
  if (response.ok && body === undefined)
    throw new HomeError(
      'Tranchant answered something other than JSON',
      response.status,
      body,
    )
  if (!response.ok) {
    const said =
      body &&
      typeof body === 'object' &&
      'error' in body &&
      typeof body.error === 'string'
        ? body.error
        : `Request failed (${response.status})`
    throw new HomeError(said, response.status, body)
  }
  // The server is ours: its JSON has the shape the caller asks for.
  // oxlint-disable-next-line typescript/no-unsafe-type-assertion
  return body as T
}

/** The command a refused pick gives to run by hand, when it gives one. */
export function commandOf(error: unknown): string | undefined {
  if (!(error instanceof HomeError)) return undefined
  const { body } = error
  return body &&
    typeof body === 'object' &&
    'command' in body &&
    typeof body.command === 'string'
    ? body.command
    : undefined
}

/** Where a refused terminal says the settings are, to name one there. */
export function settingsOf(error: unknown): string | undefined {
  if (!(error instanceof HomeError)) return undefined
  const { body } = error
  return body &&
    typeof body === 'object' &&
    'settings' in body &&
    typeof body.settings === 'string'
    ? body.settings
    : undefined
}

export const said = (error: unknown) =>
  error instanceof Error ? error.message : String(error)
