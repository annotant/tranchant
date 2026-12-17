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

/** The string field `key` of a refusal's body, when it has one. */
function fieldOf(error: unknown, key: string): string | undefined {
  if (!(error instanceof HomeError)) return undefined
  const { body } = error
  if (!body || typeof body !== 'object' || !(key in body)) return undefined
  const value: unknown = Reflect.get(body, key)
  return typeof value === 'string' ? value : undefined
}

/** The command a refused pick gives to run by hand, when it gives one. */
export const commandOf = (error: unknown) => fieldOf(error, 'command')

/** Where a refused terminal says the settings are, to name one there. */
export const settingsOf = (error: unknown) => fieldOf(error, 'settings')

/** The checkout a refused pick says to trust first, when it says one. */
export const trustOf = (error: unknown) => fieldOf(error, 'trust')

export const said = (error: unknown) =>
  error instanceof Error ? error.message : String(error)
