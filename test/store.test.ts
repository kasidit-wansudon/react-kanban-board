import { expect, test, vi } from 'vitest'
import { createBoardStore, WipLimitError, type BoardOptions, type Card } from '../src/index.ts'
import { cards, lanes, layout, manual, settle } from './helpers.ts'

const board = (options: BoardOptions) => {
  const store = createBoardStore({ lanes, cards: cards(), ...options })
  return { store, now: () => store.getState(), layout: () => layout(store.getState().cards) }
}

test('a move is visible at once and is reported with the index without the moved card', async () => {
  const onCardMove = vi.fn(async () => {})
  const { now, layout } = board({ onCardMove })
  const saved = now().moveCard('a', 'todo', 1)
  expect(layout()).toBe('b a c | d | ')
  expect(now().saving).toEqual(new Set(['a']))
  expect(await saved).toBe(true)
  expect(onCardMove).toHaveBeenCalledExactlyOnceWith('a', 'todo', 1)
  expect(now().saving.size).toBe(0)
})

test('an index outside the lane is limited, and a move to the same place sends nothing', async () => {
  const onCardMove = vi.fn(async () => {})
  const { now, layout } = board({ onCardMove })
  await now().moveCard('a', 'doing', 99)
  await now().moveCard('b', 'doing', -5)
  expect(layout()).toBe('c | b d a | ')
  onCardMove.mockClear()
  expect(await now().moveCard('d', 'doing', 1)).toBe(true)
  expect(onCardMove).not.toHaveBeenCalled()
})

test('requests go out one after the other, in the order of the changes', async () => {
  const { calls, handler } = manual()
  const { now } = board({ onCardMove: handler, onCardDelete: handler })
  void now().moveCard('a', 'done', 0)
  void now().moveCard('b', 'done', 1)
  void now().deleteCard('c')
  await settle()
  expect(calls.map((call) => call.args)).toEqual([['a', 'done', 0]])
  calls[0]!.resolve()
  await settle()
  expect(calls.map((call) => call.args)).toEqual([['a', 'done', 0], ['b', 'done', 1]])
  calls[1]!.resolve()
  await settle()
  expect(calls[2]!.args).toEqual(['c'])
})

test('a failed change is undone alone; later changes stay and are sent with a corrected index', async () => {
  const { calls, handler } = manual()
  const onError = vi.fn()
  const { now, layout } = board({ onCardMove: handler, onError })
  const first = now().moveCard('a', 'done', 0)
  const second = now().moveCard('b', 'done', 1)
  expect(layout()).toBe('c | d | a b')

  calls[0]!.reject(new Error('offline'))
  expect(await first).toBe(false)
  expect(layout()).toBe('a c | d | b')
  expect(calls[1]!.args).toEqual(['b', 'done', 0])
  expect(onError).toHaveBeenCalledExactlyOnceWith(new Error('offline'), expect.objectContaining({ cardId: 'a' }))
  expect(now().problems.map((problem) => problem.title)).toEqual(['Card a'])

  calls[1]!.resolve()
  expect(await second).toBe(true)
  expect(layout()).toBe('a c | d | b')
})

test('a handler that throws instead of rejecting does not stop the queue', async () => {
  const { now, layout } = board({
    onCardMove: () => {
      throw new Error('typo in the handler')
    },
    onCardDelete: async () => {},
  })
  const results = await Promise.all([now().moveCard('a', 'done', 0), now().deleteCard('b')])
  expect(results).toEqual([false, true])
  expect(layout()).toBe('a c | d | ')
})

test('retry repeats the failed change', async () => {
  const onCardMove = vi.fn(async () => {}).mockRejectedValueOnce(new Error('offline'))
  const { now, layout } = board({ onCardMove })
  await now().moveCard('a', 'done', 0)
  expect(layout()).toBe('a b c | d | ')
  expect(await now().retry()).toBe(true)
  expect(layout()).toBe('b c | d | a')
  expect(now().problems).toEqual([])
})

test('several failures are all kept, and retry repeats them in the old order', async () => {
  let offline = true
  const sent: string[] = []
  const send = async (id: string) => {
    if (offline) throw new Error('offline')
    sent.push(id)
  }
  const { now, layout } = board({ onCardMove: send, onCardUpdate: send, onCardDelete: send })
  await Promise.all([
    now().moveCard('a', 'done', 0),
    now().moveCard('b', 'done', 1),
    now().updateCard('c', { title: 'Card three' }),
  ])
  expect(now().problems.map((problem) => problem.title)).toEqual(['Card a', 'Card b', 'Card three'])
  offline = false
  await now().updateCard('c', { priority: 'high' }) // another field: the lost title stays on the list
  expect(now().problems).toHaveLength(3)
  expect(await now().retry()).toBe(true)
  expect(sent).toEqual(['c', 'a', 'b', 'c'])
  expect(layout()).toBe('c | d | a b')
  expect(now().cards.find((card) => card.id === 'c')).toMatchObject({ title: 'Card three', priority: 'high' })
  expect(now().problems).toEqual([])
})

test('a failure that the user has made good by hand is not repeated', async () => {
  const onCardMove = vi.fn(async () => {}).mockRejectedValueOnce(new Error('offline'))
  const { now, layout } = board({ onCardMove })
  await now().moveCard('a', 'done', 0)
  await now().moveCard('a', 'doing', 0)
  expect(now().problems).toEqual([])
  expect(await now().retry()).toBe(false)
  expect(layout()).toBe('b c | a d | ')
})

test('deleting a card settles its old failures, an edit does not settle a lost move', async () => {
  const onCardMove = vi.fn(async () => Promise.reject(new Error('offline')))
  const { now } = board({ onCardMove, onCardUpdate: async () => {}, onCardDelete: async () => {} })
  await now().moveCard('a', 'done', 0)
  await now().updateCard('a', { title: 'Card one' })
  expect(now().problems).toHaveLength(1)
  await now().deleteCard('a')
  expect(now().problems).toEqual([])
})

test('enforce: a refusal goes with the next change, a lost change does not', async () => {
  const onCardMove = vi.fn(async () => {}).mockRejectedValueOnce(new Error('offline'))
  const { now } = board({ onCardMove, wipMode: 'enforce' })
  await now().moveCard('a', 'doing', 0) // lost
  await now().moveCard('c', 'doing', 0)
  await now().moveCard('b', 'doing', 0) // refused
  expect(now().problems.map((problem) => problem.title)).toEqual(['Card a', 'Card b'])
  await now().moveCard('d', 'done', 0)
  expect(now().problems.map((problem) => problem.title)).toEqual(['Card a'])
})

test('enforce: what is refused when it is repeated stays on the list', async () => {
  const offline = new Error('offline')
  const onCardMove = vi.fn(async () => {}).mockRejectedValueOnce(offline).mockRejectedValueOnce(offline)
  const { now, layout } = board({ onCardMove, wipMode: 'enforce' })
  await Promise.all([now().moveCard('a', 'doing', 0), now().moveCard('b', 'done', 0)])
  await now().moveCard('c', 'doing', 0) // takes the last place
  expect(await now().retry()).toBe(false)
  expect(layout()).toBe('a | c d | b')
  expect(now().problems.map((problem) => problem.title)).toEqual(['Card a'])
  expect(now().problems[0]!.error).toBeInstanceOf(WipLimitError)
})

test('an onError that throws does not stop the queue', async () => {
  const log = vi.spyOn(console, 'error').mockImplementation(() => {})
  const bug = new Error('a bug in the callback')
  const { now } = board({
    onCardMove: async () => Promise.reject(new Error('offline')),
    onCardDelete: async () => {},
    onError: () => {
      throw bug
    },
  })
  expect(await now().moveCard('a', 'done', 0)).toBe(false)
  expect(await now().deleteCard('b')).toBe(true)
  expect(log).toHaveBeenCalledExactlyOnceWith(bug)
  log.mockRestore()
})

test('a new card gets its real id, also where a waiting move refers to it', async () => {
  const create = manual<Card>()
  const move = manual()
  const { now, layout } = board({ onCardCreate: create.handler, onCardMove: move.handler, onCardUpdate: async () => {} })
  void now().createCard('done', { title: 'New' })
  const temporary = [...now().creating][0]!
  expect(await now().updateCard(temporary, { title: 'too early' })).toBe(false)
  void now().moveCard('a', 'done', 1)
  expect(layout()).toBe(`b c | d | ${temporary} a`)
  now().hold({ cardId: 'b', laneId: 'done', after: temporary, by: 'pointer' })
  now().load({ cards: [...cards(), { id: 'z', laneId: 'done', title: 'From a colleague', order: -1 }] })

  create.calls[0]!.resolve({ id: '77', laneId: 'done', title: 'New', order: 500 })
  await settle()
  expect(layout()).toBe('b c | d | z 77 a')
  expect(now().held?.after).toBe('77')
  expect(move.calls[0]!.args).toEqual(['a', 'done', 2])
  move.calls[0]!.resolve()
  await settle()
  expect(layout()).toBe('b c | d | z 77 a')
})

test('a new card stays at the end of its lane, whatever order number the backend uses', async () => {
  const { now, layout } = board({ onCardCreate: async (laneId, data) => ({ title: '', ...data, laneId, id: '77', order: -1 }) })
  await now().createCard('todo', { title: 'New' })
  expect(layout()).toBe('a b c 77 | d | ')
})

test('a move whose neighbour disappeared uses its index', async () => {
  const { calls, handler } = manual()
  const { now, layout } = board({ onCardMove: handler })
  void now().moveCard('d', 'todo', 2)
  expect(layout()).toBe('a b d c |  | ')
  now().load({ cards: cards().filter((card) => card.id !== 'b') })
  expect(layout()).toBe('a c d |  | ')
  calls[0]!.resolve()
})

test('a backend that forgets to return the new card is an error, not a card without id', async () => {
  const { now, layout } = board({ onCardCreate: (async () => undefined) as never })
  expect(await now().createCard('done', { title: 'New' })).toBe(false)
  expect(layout()).toBe('a b c | d | ')
  expect(String(now().problems[0]?.error)).toContain('onCardCreate must resolve')
})

test('an update takes over what the backend corrected, but never the position', async () => {
  const { now, layout } = board({
    onCardUpdate: async (id, data) => ({ ...data, id, title: 'Trimmed', laneId: 'done', order: 9 }) as Card,
  })
  await now().updateCard('b', { title: ' Trimmed ', priority: 'high' })
  expect(layout()).toBe('a b c | d | ')
  expect(now().cards.find((card) => card.id === 'b')).toMatchObject({ title: 'Trimmed', priority: 'high' })
})

test('new data from outside keeps unsaved changes on top', async () => {
  const { calls, handler } = manual()
  const { now, layout } = board({ onCardMove: handler })
  void now().moveCard('a', 'done', 0)
  now().load({ cards: [{ id: 'z', laneId: 'done', title: 'From a colleague', order: 0 }, ...cards()] })
  expect(layout()).toBe('b c | d | a z')
  calls[0]!.resolve()
  await settle()
  expect(layout()).toBe('b c | d | a z')
})

test('a change to a card that a reload removed is reported and not sent', async () => {
  const { calls, handler } = manual()
  const { now, layout } = board({ onCardMove: handler })
  void now().moveCard('a', 'done', 0)
  const second = now().moveCard('b', 'done', 0)
  now().load({ cards: cards().filter((card) => card.id !== 'b') })
  calls[0]!.resolve()
  expect(await second).toBe(false)
  expect(calls).toHaveLength(1)
  expect(layout()).toBe('c | d | a')
})

test('deleting a card that a reload removed counts as done', async () => {
  const { calls, handler } = manual()
  const onCardDelete = vi.fn(async () => {})
  const { now } = board({ onCardMove: handler, onCardDelete })
  void now().moveCard('a', 'done', 0)
  const gone = now().deleteCard('b')
  now().load({ cards: cards().filter((card) => card.id !== 'b') })
  calls[0]!.resolve()
  expect(await gone).toBe(true)
  expect(onCardDelete).not.toHaveBeenCalled()
})

test('a reload that removes the lane under the held card ends the drag', () => {
  const { now } = board({ onCardMove: async () => {} })
  now().hold({ cardId: 'a', laneId: 'done', after: null, by: 'keyboard' })
  now().load({ lanes: lanes.slice(0, 2) })
  expect(now().held).toBeNull()
})

test('a reload that removes the held card ends the drag', () => {
  const { now } = board({ onCardMove: async () => {} })
  now().hold({ cardId: 'a', laneId: 'done', after: null, by: 'keyboard' })
  now().load({ cards: cards().filter((card) => card.id !== 'a') })
  expect(now().held).toBeNull()
})

test('enforce: unsaved cards count too, moves inside a full lane and out of it stay possible', async () => {
  const { calls, handler } = manual()
  const { now, layout } = board({ onCardMove: handler, onCardCreate: vi.fn(), wipMode: 'enforce' })
  void now().moveCard('a', 'doing', 0)
  expect(await now().moveCard('b', 'doing', 0)).toBe(false)
  expect(now().problems[0]?.error).toBeInstanceOf(WipLimitError)
  expect(await now().createCard('doing', { title: 'New' })).toBe(false)
  expect(layout()).toBe('b c | a d | ')

  void now().moveCard('a', 'doing', 1)
  expect(layout()).toBe('b c | d a | ')
  void now().moveCard('d', 'todo', 0)
  expect(layout()).toBe('d b c | a | ')
  expect(calls).toHaveLength(1)
})

test('enforce: a card is not sent into a lane that is full again because the move out of it failed', async () => {
  const { calls, handler } = manual()
  const { now, layout } = board({ onCardMove: handler, wipMode: 'enforce' })
  void now().moveCard('a', 'doing', 1)
  calls[0]!.resolve()
  await settle()
  void now().moveCard('d', 'done', 0)
  const into = now().moveCard('b', 'doing', 0)
  calls[1]!.reject(new Error('offline'))
  expect(await into).toBe(false)
  expect(calls).toHaveLength(2)
  expect(layout()).toBe('b c | d a | ')
})

test('enforce: a new card is not sent either when its place was not freed after all', async () => {
  const { calls, handler } = manual()
  const onCardCreate = vi.fn()
  const { now, layout } = board({ onCardMove: handler, onCardCreate, wipMode: 'enforce' })
  void now().moveCard('a', 'doing', 1)
  calls[0]!.resolve()
  await settle()
  void now().moveCard('d', 'done', 0)
  const created = now().createCard('doing', { title: 'New' })
  calls[1]!.reject(new Error('offline'))
  expect(await created).toBe(false)
  expect(onCardCreate).not.toHaveBeenCalled()
  expect(layout()).toBe('b c | d a | ')
})

test('a lane that does not exist takes no card', async () => {
  const onCardMove = vi.fn(async () => {})
  const { now, layout } = board({ onCardMove })
  expect(await now().moveCard('a', 'nowhere', 0)).toBe(false)
  expect(onCardMove).not.toHaveBeenCalled()
  expect(layout()).toBe('a b c | d | ')
})

test('warn: a full lane takes the card', async () => {
  const { now, layout } = board({ onCardMove: async () => {} })
  await now().moveCard('a', 'doing', 0)
  expect(await now().moveCard('b', 'doing', 0)).toBe(true)
  expect(layout()).toBe('c | b a d | ')
})

test('without a handler the change is not possible', async () => {
  const { now, layout } = board({})
  expect(await now().moveCard('a', 'done', 0)).toBe(false)
  expect(await now().deleteCard('a')).toBe(false)
  expect(layout()).toBe('a b c | d | ')
})
