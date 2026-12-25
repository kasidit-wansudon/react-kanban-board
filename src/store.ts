import { createStore, type StoreApi } from 'zustand/vanilla'
import {
  apply,
  cardsIn,
  isFull,
  toMove,
  type Card,
  type CardData,
  type Change,
  type Filter,
  type Lane,
} from './board.ts'

export interface BoardHandlers {
  /** `toIndex` counts the cards of the target lane without the moved card. */
  onCardMove?: (cardId: string, toLaneId: string, toIndex: number) => Promise<void>
  /** Must resolve to the saved card with its final id. */
  onCardCreate?: (laneId: string, data: Partial<Card>) => Promise<Card>
  onCardUpdate?: (cardId: string, data: Partial<Card>) => Promise<Card | void>
  onCardDelete?: (cardId: string) => Promise<void>
}

export interface BoardOptions extends BoardHandlers {
  /** `warn` (default) lets a card into a full lane and marks the lane, `enforce` refuses it. */
  wipMode?: 'warn' | 'enforce'
  /** Called when a handler rejects. The board has already undone that change. */
  onError?: (error: unknown, change: Change) => void
}

export class WipLimitError extends Error {
  constructor(readonly lane: Lane) {
    super(`${lane.title} is full (limit ${lane.wipLimit})`)
    this.name = 'WipLimitError'
  }
}

export type Problem = { error: unknown; change: Change; title: string }

/** A card that is held by the pointer or the keyboard, and the place it would drop to. */
export interface Held {
  cardId: string
  laneId: string
  after: string | null
  by: 'pointer' | 'keyboard'
}

export interface BoardStore {
  lanes: Lane[]
  /** What the user sees: the saved cards with all unsaved changes on top. */
  cards: Card[]
  /** Ids of cards with a change that is not saved yet. */
  saving: ReadonlySet<string>
  /** Temporary ids of cards that the backend has not created yet; they cannot be changed. */
  creating: ReadonlySet<string>
  filter: Filter
  held: Held | null
  /** Changes that were refused or not saved, oldest first. They are undone already. */
  problems: Problem[]
  wipMode: 'warn' | 'enforce'
  /** What the given handlers allow; the board hides everything else. */
  can: Record<'move' | 'create' | 'update' | 'delete', boolean>

  /** All four resolve to true once saved and to false when refused or failed; they never reject. */
  moveCard: (cardId: string, toLaneId: string, toIndex: number) => Promise<boolean>
  createCard: (laneId: string, data: CardData & { title: string }) => Promise<boolean>
  updateCard: (cardId: string, data: CardData) => Promise<boolean>
  deleteCard: (cardId: string) => Promise<boolean>

  /** Repeats everything in `problems`, in the old order. */
  retry: () => Promise<boolean>
  dismissProblems: () => void
  setFilter: (filter: Filter) => void

  hold: (held: Held | null) => void
  drop: () => Promise<boolean>

  /** New data from the parent. Unsaved changes stay on top of it. */
  load: (data: { lanes?: Lane[]; cards?: Card[] }) => void
  configure: (options: BoardOptions) => void
}

interface Queued {
  change: Change
  done: (saved: boolean) => void
}

const settings = (options: BoardOptions) => ({
  wipMode: options.wipMode ?? 'warn',
  can: {
    move: !!options.onCardMove,
    create: !!options.onCardCreate,
    update: !!options.onCardUpdate,
    delete: !!options.onCardDelete,
  },
})

export const cardIdOf = (change: Change) => (change.type === 'create' ? change.card.id : change.cardId)

/** Does `next` make it pointless to repeat `old`? Two edits do so only if they touch the same fields. */
function replaces(next: Change, old: Change): boolean {
  if (cardIdOf(next) !== cardIdOf(old)) return false
  if (next.type === 'update' && old.type === 'update') return Object.keys(old.data).every((field) => field in next.data)
  return next.type === 'delete' || next.type === old.type
}

let temporaryIds = 0

export function createBoardStore(
  initial: { lanes: Lane[]; cards: Card[] } & BoardOptions,
): StoreApi<BoardStore> {
  // `saved` is what the backend has confirmed. The visible cards are always computed as
  // saved + queue, so a failed change is undone by leaving it out, without touching the others.
  let saved = initial.cards
  let queue: Queued[] = []
  let running = false
  let options: BoardOptions = initial

  return createStore<BoardStore>()((set, get) => {
    const laneOf = (laneId: string) => get().lanes.find((lane) => lane.id === laneId)

    function publish() {
      const cards = queue.reduce((result, { change }) => apply(result, change), [...saved])
      const held = get().held
      set({
        cards,
        saving: new Set(queue.map(({ change }) => cardIdOf(change))),
        creating: new Set(queue.flatMap(({ change }) => (change.type === 'create' ? [change.card.id] : []))),
        held: held && laneOf(held.laneId) && cards.some((card) => card.id === held.cardId) ? held : null,
      })
    }

    const report = (problem: Problem) => set({ problems: [...get().problems, problem] })

    function assertRoom(cards: Card[], laneId: string, cardId: string) {
      const lane = laneOf(laneId)
      if (get().wipMode === 'enforce' && lane && isFull(cards, lane, cardId)) throw new WipLimitError(lane)
    }

    /** Sends one change and returns the saved cards that result from it. */
    async function send(change: Change): Promise<Card[]> {
      if (change.type === 'create') {
        assertRoom(saved, change.card.laneId, change.card.id)
        const { id: temporaryId, laneId, order: _, ...data } = change.card
        const created = await options.onCardCreate!(laneId, data)
        if (!created?.id) throw new Error('onCardCreate must resolve to the saved card with its id')
        for (const { change: later } of queue) {
          if (later.type === 'move' && later.after === temporaryId) later.after = created.id
        }
        const held = get().held
        if (held?.after === temporaryId) set({ held: { ...held, after: created.id } })
        return apply(saved, { type: 'create', card: { ...change.card, ...created, laneId, order: change.card.order } })
      }

      if (!saved.some((card) => card.id === change.cardId)) {
        if (change.type === 'delete') return saved // somebody else was faster
        throw new Error('the card no longer exists')
      }
      if (change.type === 'move') {
        // Another change may have failed since the drop, so limit and index are worked out again.
        assertRoom(saved, change.laneId, change.cardId)
        const index = cardsIn(apply(saved, change), change.laneId).findIndex((card) => card.id === change.cardId)
        await options.onCardMove!(change.cardId, change.laneId, index)
      } else if (change.type === 'update') {
        const returned = await options.onCardUpdate!(change.cardId, change.data)
        if (returned) {
          const { id: _id, laneId: _laneId, order: _order, ...data } = returned
          return apply(saved, { ...change, data: { ...change.data, ...data } })
        }
      } else {
        await options.onCardDelete!(change.cardId)
      }
      return apply(saved, change)
    }

    // One request at a time: an index is only right if the backend has everything before it.
    async function run() {
      if (running) return
      running = true
      for (let next = queue[0]; next; next = queue[0]) {
        const { change, done } = next
        const title = get().cards.find((card) => card.id === cardIdOf(change))?.title ?? titleOf(change)
        let failure: { error: unknown } | null = null
        try {
          saved = await send(change)
        } catch (error) {
          failure = { error }
        }
        queue = queue.slice(1)
        if (failure) report({ error: failure.error, change, title })
        publish()
        done(!failure)
        try {
          if (failure) options.onError?.(failure.error, change)
        } catch (error) {
          console.error(error) // a bug in the callback must not stop the queue
        }
      }
      running = false
    }

    const titleOf = (change: Change) =>
      change.type === 'create' ? change.card.title : (saved.find((card) => card.id === change.cardId)?.title ?? change.cardId)

    function enqueue(change: Change): Promise<boolean> {
      return new Promise((done) => {
        queue = [...queue, { change, done }]
        publish()
        void run()
      })
    }

    function change(next: Change, repeated = false): Promise<boolean> {
      const { cards, creating, can, problems } = get()
      const id = cardIdOf(next)
      if (!can[next.type] || creating.has(id)) return Promise.resolve(false)
      if (next.type !== 'create' && !cards.some((card) => card.id === id)) return Promise.resolve(false)
      if (!repeated) {
        // A full lane is old news after the next change. Changes that were lost stay on the list.
        set({ problems: problems.filter((old) => !(old.error instanceof WipLimitError) && !replaces(next, old.change)) })
      }
      const laneId = next.type === 'create' ? next.card.laneId : next.type === 'move' ? next.laneId : null
      if (laneId !== null) {
        if (!laneOf(laneId)) return Promise.resolve(false)
        try {
          assertRoom(cards, laneId, id)
        } catch (error) {
          report({ error, change: next, title: titleOf(next) })
          return Promise.resolve(false)
        }
      }
      return enqueue(next)
    }

    function move(cardId: string, laneId: string, toIndex: number) {
      const { cards } = get()
      const lane = cardsIn(cards, laneId)
      const next = toMove(cards, cardId, laneId, toIndex)
      if (lane[next.index]?.id === cardId) return Promise.resolve(true) // it is there already
      return change(next)
    }

    return {
      lanes: initial.lanes,
      cards: [...initial.cards],
      saving: new Set(),
      creating: new Set(),
      filter: {},
      held: null,
      problems: [],
      ...settings(initial),

      moveCard: move,
      createCard: (laneId, data) => {
        const last = cardsIn(get().cards, laneId).at(-1)
        const card: Card = { ...data, id: `new-${++temporaryIds}`, laneId, order: (last?.order ?? -1) + 1 }
        return change({ type: 'create', card })
      },
      updateCard: (cardId, data) => change({ type: 'update', cardId, data }),
      deleteCard: (cardId) => change({ type: 'delete', cardId }),

      retry: async () => {
        const { problems } = get()
        set({ problems: [] })
        const results = await Promise.all(problems.map((problem) => change(problem.change, true)))
        return results.length > 0 && results.every(Boolean)
      },
      dismissProblems: () => set({ problems: [] }),
      setFilter: (filter) => set({ filter }),

      hold: (held) => {
        if (held && (!get().can.move || get().creating.has(held.cardId))) return
        set({ held })
      },
      drop: () => {
        const { held, cards } = get()
        if (!held) return Promise.resolve(false)
        set({ held: null })
        const others = cardsIn(cards, held.laneId).filter((card) => card.id !== held.cardId)
        return move(held.cardId, held.laneId, others.findIndex((card) => card.id === held.after) + 1)
      },

      load: ({ lanes, cards }) => {
        if (lanes) set({ lanes })
        if (cards) saved = cards
        publish()
      },
      configure: (next) => {
        options = next
        const { wipMode, can } = settings(next)
        const now = get()
        if (wipMode !== now.wipMode || JSON.stringify(can) !== JSON.stringify(now.can)) set({ wipMode, can })
      },
    }
  })
}
