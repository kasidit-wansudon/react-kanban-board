import type { IncomingMessage, ServerResponse } from 'node:http'
import { apply, cardsIn, toMove, type Card, type Lane } from '../src/board.ts'

/**
 * The smallest backend that satisfies `restHandlers`: one board in memory, gone after a restart.
 * It answers after `delayMs`, and refuses a change that carries the header `x-fail`.
 */
export function boardApi(board: { lanes: Lane[]; cards: Card[] }, delayMs = 0) {
  let nextId = 1

  function handle(method: string, path: string, body: any): [status: number, answer?: unknown] {
    if (method === 'GET' && path === '/board') return [200, board]
    if (method === 'POST' && path === '/cards') {
      const lane = board.lanes.find((candidate) => candidate.id === body.laneId)
      if (!lane || !String(body.title ?? '').trim()) return [422, { message: 'a card needs a lane and a title' }]
      const order = (cardsIn(board.cards, lane.id).at(-1)?.order ?? -1) + 1
      const card: Card = { ...body, id: `card-${nextId++}`, order }
      board.cards = apply(board.cards, { type: 'create', card })
      return [201, card]
    }
    const [, id, move] = /^\/cards\/([^/]+)(\/move)?$/.exec(path) ?? []
    const cardId = id && decodeURIComponent(id)
    if (!cardId || !board.cards.some((card) => card.id === cardId)) return [404, { message: 'there is no such card' }]
    if (method === 'POST' && move) {
      if (!board.lanes.some((lane) => lane.id === body.laneId)) return [422, { message: 'there is no such lane' }]
      board.cards = apply(board.cards, toMove(board.cards, cardId, body.laneId, body.index))
      return [204]
    }
    if (method === 'PATCH') {
      const { id: _id, laneId: _laneId, order: _order, ...data } = body
      board.cards = apply(board.cards, { type: 'update', cardId, data })
      return [200, board.cards.find((card) => card.id === cardId)]
    }
    if (method === 'DELETE') {
      board.cards = apply(board.cards, { type: 'delete', cardId })
      return [204]
    }
    return [405, { message: 'not supported' }]
  }

  return async (request: IncomingMessage, response: ServerResponse) => {
    let text = ''
    for await (const chunk of request) text += chunk
    await new Promise((done) => setTimeout(done, delayMs))
    let [status, answer]: ReturnType<typeof handle> = [503, { message: 'the server refused the change' }]
    try {
      if (!request.headers['x-fail']) [status, answer] = handle(request.method!, request.url!, text ? Object(JSON.parse(text)) : {})
    } catch {
      ;[status, answer] = [400, { message: 'the request cannot be read' }] // broken JSON or address
    }
    response.writeHead(status, { 'content-type': 'application/json' })
    response.end(answer === undefined ? undefined : JSON.stringify(answer))
  }
}
