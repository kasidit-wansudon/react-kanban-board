import type { Card, Lane } from '../src/index.ts'

export const lanes: Lane[] = [
  { id: 'todo', title: 'To Do' },
  { id: 'doing', title: 'Doing', wipLimit: 2 },
  { id: 'done', title: 'Done' },
]

/** To Do: a b c, Doing: d */
export const cards = (): Card[] => [
  { id: 'a', laneId: 'todo', title: 'Card a', order: 0 },
  { id: 'b', laneId: 'todo', title: 'Card b', order: 1 },
  { id: 'c', laneId: 'todo', title: 'Card c', order: 2 },
  { id: 'd', laneId: 'doing', title: 'Card d', order: 0 },
]

/** The ids per lane: "a b c | d | " */
export const layout = (all: readonly Card[], among: readonly Lane[] = lanes) =>
  among
    .map((lane) =>
      all
        .filter((card) => card.laneId === lane.id)
        .sort((x, y) => x.order - y.order)
        .map((card) => card.id)
        .join(' '),
    )
    .join(' | ')

/** Calls that are answered by the test, one at a time and in any way it likes. */
export function manual<T = void>() {
  const calls: { args: unknown[]; resolve: (value: T) => void; reject: (error: Error) => void }[] = []
  const handler = (...args: unknown[]) =>
    new Promise<T>((resolve, reject) => void calls.push({ args, resolve, reject }))
  return { calls, handler }
}

export const settle = () => new Promise<void>((done) => setTimeout(done))
