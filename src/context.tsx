'use client'
import { createContext, useContext, useEffect, useId, useRef, useState, type ReactNode } from 'react'
import { useStore, type StoreApi } from 'zustand'
import type { Card, Label, Lane, Person } from './board.ts'
import { defaultMessages, type Messages } from './messages.ts'
import { createBoardStore, type BoardOptions, type BoardStore } from './store.ts'

export interface BoardProviderProps extends BoardOptions {
  lanes: Lane[]
  cards: Card[]
  /** Choices for the assignee field; without it, everybody who already has a card. */
  people?: Person[]
  /** Choices for the label field; without it, every label that is already in use. */
  labels?: Label[]
  messages?: Partial<Messages>
  children?: ReactNode
}

interface Context {
  store: StoreApi<BoardStore>
  messages: Messages
  /** Prefix for element ids, so that two boards fit on one page. */
  id: string
  people?: Person[]
  labels?: Label[]
}

const BoardContext = createContext<Context | null>(null)

export function useBoard(): Context {
  const context = useContext(BoardContext)
  if (!context) throw new Error('useBoardStore must be used inside <KanbanBoard> or <BoardProvider>')
  return context
}

/** Reads the state of the surrounding board: `const cards = useBoardStore((board) => board.cards)`. */
export function useBoardStore<T>(selector: (board: BoardStore) => T): T {
  return useStore(useBoard().store, selector)
}

/** Loads `value` when its content changes: a parent that builds the array on every render must not undo moves. */
function useLoadOnChange<K extends 'lanes' | 'cards'>(store: StoreApi<BoardStore>, key: K, value: BoardStore[K]) {
  const seen = useRef<string | null>(null)
  useEffect(() => {
    const content = JSON.stringify(value)
    if (seen.current !== null && seen.current !== content) store.getState().load({ [key]: value })
    seen.current = content
  }, [store, key, value])
}

export function BoardProvider({ children, people, labels, messages, ...props }: BoardProviderProps) {
  const [store] = useState(() => createBoardStore(props))
  const id = useId()
  useLoadOnChange(store, 'lanes', props.lanes)
  useLoadOnChange(store, 'cards', props.cards)
  useEffect(() => store.getState().configure(props))
  return (
    <BoardContext.Provider value={{ store, id, people, labels, messages: { ...defaultMessages, ...messages } }}>
      {children}
    </BoardContext.Provider>
  )
}

const byName = (a: { name: string }, b: { name: string }) => a.name.localeCompare(b.name)
const unique = <T extends { id: string; name: string }>(items: T[]) =>
  [...new Map(items.map((item) => [item.id, item])).values()].sort(byName)

/** People and labels to choose from, in the filter bar and in the editor. */
export function useChoices() {
  const { people, labels } = useBoard()
  const cards = useBoardStore((board) => board.cards)
  return {
    people: people ?? unique(cards.flatMap((card) => (card.assignee ? [card.assignee] : []))),
    labels: labels ?? unique(cards.flatMap((card) => card.labels ?? [])),
  }
}
