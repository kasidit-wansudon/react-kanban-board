import type { Card } from './board.ts'
import type { BoardHandlers } from './store.ts'

export interface RestOptions {
  headers?: () => Record<string, string>
  /** After this time a request counts as failed. Default 10 seconds. */
  timeoutMs?: number
  fetch?: typeof fetch
}

export class HttpError extends Error {
  constructor(readonly status: number, message: string) {
    super(message)
    this.name = 'HttpError'
  }
}

/**
 * Handlers for a JSON backend with these four routes:
 *
 *     POST   /cards            { laneId, ...card }   -> the saved card
 *     PATCH  /cards/:id        { changed fields }    -> the saved card
 *     POST   /cards/:id/move   { laneId, index }
 *     DELETE /cards/:id
 */
export function restHandlers(baseUrl: string, options: RestOptions = {}): Required<BoardHandlers> {
  const { headers, timeoutMs = 10_000, fetch: send = fetch } = options
  const cardUrl = (id: string) => `/cards/${encodeURIComponent(id)}`

  async function request(method: string, path: string, body?: object): Promise<any> {
    let response: Response
    let text: string
    try {
      response = await send(baseUrl.replace(/\/+$/, '') + path, {
        method,
        headers: { ...(body && { 'content-type': 'application/json' }), accept: 'application/json', ...headers?.() },
        // JSON leaves out undefined, and then a cleared field would never reach the backend.
        body: body && JSON.stringify(body, (_, value) => (value === undefined ? null : value)),
        signal: AbortSignal.timeout(timeoutMs),
      })
      text = await response.text()
    } catch (error) {
      if (error instanceof Error && error.name === 'TimeoutError') throw new Error(`no answer within ${timeoutMs / 1000} s`)
      throw new Error('the server cannot be reached', { cause: error })
    }
    const json = text && response.headers.get('content-type')?.includes('json') ? JSON.parse(text) : undefined
    if (!response.ok) throw new HttpError(response.status, json?.message ?? `the server answered ${response.status}`)
    return json
  }

  return {
    onCardMove: (cardId, laneId, index) => request('POST', `${cardUrl(cardId)}/move`, { laneId, index }),
    onCardCreate: (laneId, data) => request('POST', '/cards', { ...data, laneId }).then((card) => withoutNulls(card)!),
    onCardUpdate: (cardId, data) => request('PATCH', cardUrl(cardId), data).then(withoutNulls),
    onCardDelete: async (cardId) => {
      try {
        await request('DELETE', cardUrl(cardId))
      } catch (error) {
        // It is gone, which is what was asked for: a first attempt whose answer got lost, or a colleague.
        if (!(error instanceof HttpError && (error.status === 404 || error.status === 410))) throw error
      }
    },
  }
}

/** A database row says null where a Card leaves the field out. */
function withoutNulls(card?: Record<string, unknown>): Card | undefined {
  return card && (Object.fromEntries(Object.entries(card).map(([key, value]) => [key, value ?? undefined])) as unknown as Card)
}
