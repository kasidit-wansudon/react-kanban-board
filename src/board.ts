/** Data types and the pure rules of a board. Nothing in this file knows about React. */

export interface Label {
  id: string
  name: string
  color: string
}

export interface Person {
  id: string
  name: string
  avatar?: string
}

export type Priority = 'low' | 'medium' | 'high' | 'urgent'

export interface Lane {
  id: string
  title: string
  color?: string
  /** null or absent = no limit */
  wipLimit?: number | null
  /** Whether the lane starts collapsed. */
  collapsed?: boolean
}

export interface Card {
  id: string
  laneId: string
  title: string
  description?: string
  assigneeId?: string
  assignee?: Person
  labels?: Label[]
  /** ISO date (2026-05-31) or ISO date and time */
  dueDate?: string
  priority?: Priority
  /** Position within the lane; any ascending numbers will do. */
  order: number
}

/** The fields an edit may change. Position changes go through a move. */
export type CardData = Partial<Omit<Card, 'id' | 'laneId' | 'order'>>

/**
 * A move names the card it lands behind (null = top of the lane), not only a number: the
 * neighbour still means the same place after another change was undone or reloaded.
 * `index` is used when that neighbour is gone.
 */
export interface Move {
  type: 'move'
  cardId: string
  laneId: string
  after: string | null
  index: number
}

export type Change =
  | Move
  | { type: 'create'; card: Card }
  | { type: 'update'; cardId: string; data: CardData }
  | { type: 'delete'; cardId: string }

export function cardsIn(cards: readonly Card[], laneId: string): Card[] {
  return cards.filter((card) => card.laneId === laneId).sort((a, b) => a.order - b.order)
}

export function toMove(cards: readonly Card[], cardId: string, laneId: string, toIndex: number): Move {
  const others = cardsIn(cards, laneId).filter((card) => card.id !== cardId)
  const index = Math.max(0, Math.min(Math.trunc(toIndex) || 0, others.length))
  return { type: 'move', cardId, laneId, index, after: others[index - 1]?.id ?? null }
}

export function apply(cards: readonly Card[], change: Change): Card[] {
  switch (change.type) {
    case 'create':
      return [...cards.filter((card) => card.id !== change.card.id), change.card]
    case 'update':
      return cards.map((card) => (card.id === change.cardId ? { ...card, ...change.data } : card))
    case 'delete':
      return cards.filter((card) => card.id !== change.cardId)
    case 'move': {
      const moved = cards.find((card) => card.id === change.cardId)
      if (!moved) return [...cards]
      const lane = cardsIn(cards, change.laneId).filter((card) => card !== moved)
      const neighbour = lane.findIndex((card) => card.id === change.after)
      const at = change.after === null ? 0 : neighbour >= 0 ? neighbour + 1 : Math.min(change.index, lane.length)
      lane.splice(at, 0, moved)
      const order = new Map(lane.map((card, index) => [card.id, index]))
      return cards.map((card) => {
        const position = order.get(card.id)
        return position === undefined ? card : { ...card, laneId: change.laneId, order: position }
      })
    }
  }
}

/** Would one more card break the lane's limit? Cards that are already in the lane never do. */
export function isFull(cards: readonly Card[], lane: Lane, cardId?: string): boolean {
  if (lane.wipLimit == null) return false
  const inLane = cardsIn(cards, lane.id)
  return !inLane.some((card) => card.id === cardId) && inLane.length >= lane.wipLimit
}

export interface Filter {
  assigneeId?: string
  labelId?: string
  /** `week` = today and the seven days after it */
  due?: 'overdue' | 'week' | 'none'
}

const pad = (n: number) => String(n).padStart(2, '0')

/** The user's calendar day as YYYY-MM-DD. */
export function localDay(date: Date): string {
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`
}

/** A plain date is that day everywhere; only a value with a time is converted to local time. */
export function dueDay(card: Card): string | undefined {
  if (!card.dueDate) return undefined
  return card.dueDate.length > 10 ? localDay(new Date(card.dueDate)) : card.dueDate
}

export function matches(card: Card, filter: Filter, now = new Date()): boolean {
  if (filter.assigneeId && (card.assigneeId ?? card.assignee?.id) !== filter.assigneeId) return false
  if (filter.labelId && !card.labels?.some((label) => label.id === filter.labelId)) return false
  if (!filter.due) return true
  const due = dueDay(card)
  if (filter.due === 'none') return !due
  if (!due) return false
  const today = localDay(now)
  if (filter.due === 'overdue') return due < today
  const lastDay = localDay(new Date(now.getFullYear(), now.getMonth(), now.getDate() + 7))
  return due >= today && due <= lastDay
}
