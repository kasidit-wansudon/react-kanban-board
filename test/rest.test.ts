import { createServer, type RequestListener } from 'node:http'
import type { AddressInfo } from 'node:net'
import { afterEach, expect, test } from 'vitest'
import { boardApi } from '../example/api.ts'
import { createBoardStore, HttpError, restHandlers } from '../src/index.ts'
import { cards, lanes, layout } from './helpers.ts'

let stop: (() => void) | undefined
afterEach(() => stop?.())

async function serve(listener: RequestListener): Promise<string> {
  const server = createServer(listener)
  await new Promise<void>((done) => server.listen(0, '127.0.0.1', done))
  stop = () => {
    server.closeAllConnections()
    server.close()
  }
  return `http://127.0.0.1:${(server.address() as AddressInfo).port}`
}

test('after many quick changes the server holds exactly what the user sees', async () => {
  const board = { lanes, cards: cards() }
  const url = await serve(boardApi(board, 2))
  const store = createBoardStore({ lanes, cards: cards(), ...restHandlers(url) })
  const { moveCard, createCard, deleteCard } = store.getState()

  const changes: Promise<boolean>[] = [createCard('done', { title: 'New' })]
  const random = (n: number) => (seed = (seed * 48271) % 2147483647) % n
  let seed = 20261225
  for (let i = 0; i < 60; i++) changes.push(moveCard('abcd'[random(4)]!, lanes[random(3)]!.id, random(5)))
  changes.push(deleteCard('b'), moveCard('a', 'done', 1))

  expect(await Promise.all(changes)).not.toContain(false)
  expect(layout(board.cards)).toBe(layout(store.getState().cards))
  expect(board.cards).toHaveLength(4)
})

test('a cleared field reaches the server, and null from the server is an absent field', async () => {
  const board = { lanes, cards: cards().map((card) => ({ ...card, description: 'old' })) }
  const url = await serve(boardApi(board))
  const updated = await restHandlers(url).onCardUpdate('a', { description: undefined })
  expect(board.cards[0]!.description).toBeNull()
  expect(updated).toMatchObject({ id: 'a', description: undefined })
})

test('the message of the server becomes the error', async () => {
  const url = await serve(boardApi({ lanes, cards: cards() }))
  const error = await restHandlers(url).onCardMove('a', 'nowhere', 0).catch((reason) => reason)
  expect(error).toBeInstanceOf(HttpError)
  expect(error).toMatchObject({ status: 422, message: 'there is no such lane' })
})

test('deleting a card that is already gone is fine, any other failure is not', async () => {
  const url = await serve(boardApi({ lanes, cards: cards() }))
  await restHandlers(url).onCardDelete('gone')
  await expect(restHandlers(url, { headers: () => ({ 'x-fail': '1' }) }).onCardDelete('a')).rejects.toThrow('refused')
})

test('the example backend answers a broken request instead of falling over', async () => {
  const url = await serve(boardApi({ lanes, cards: cards() }))
  for (const [path, body] of [['/cards', '{'], ['/cards/%/move', '{}']] as const) {
    expect((await fetch(url + path, { method: 'POST', body })).status).toBe(400)
  }
  expect((await fetch(`${url}/cards`, { method: 'POST', body: 'null' })).status).toBe(422)
})

test('ids are escaped in the address', async () => {
  const board = { lanes, cards: [{ id: '../a b/ä', laneId: 'todo', title: 'odd', order: 0 }] }
  const url = await serve(boardApi(board))
  await restHandlers(`${url}/`).onCardMove('../a b/ä', 'done', 0)
  expect(board.cards[0]!.laneId).toBe('done')
})

test('a server that never answers is given up, also when it stops in the middle of an answer', async () => {
  const silent = await serve(() => {})
  await expect(restHandlers(silent, { timeoutMs: 50 }).onCardMove('a', 'done', 0)).rejects.toThrow('no answer within 0.05 s')
  stop!()
  const half = await serve((_, response) => void response.writeHead(200, { 'content-type': 'application/json' }).write('{"id"'))
  await expect(restHandlers(half, { timeoutMs: 50 }).onCardUpdate('a', {})).rejects.toThrow('no answer within 0.05 s')
})

test('an unreachable server is an error with words for the user', async () => {
  const url = await serve(() => {})
  stop!()
  await expect(restHandlers(url).onCardMove('a', 'done', 0)).rejects.toThrow('the server cannot be reached')
})
