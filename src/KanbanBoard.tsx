'use client'
import { Accessibility, PointerSensor } from '@dnd-kit/dom'
import { DragDropProvider, DragOverlay } from '@dnd-kit/react'
import { useEffect, useLayoutEffect, useRef, useState, type KeyboardEvent } from 'react'
import { apply, cardsIn, isFull, matches, type Card } from './board.ts'
import { CardEditor } from './CardEditor.tsx'
import { BoardProvider, useBoard, useBoardStore, type BoardProviderProps } from './context.tsx'
import { CardFace, LaneColumn } from './LaneColumn.tsx'
import { WipLimitError, type Held } from './store.ts'

/** The board with its own state. `children` are shown above the lanes and can use `useBoardStore`. */
export function KanbanBoard({ children, ...props }: BoardProviderProps) {
  return (
    <BoardProvider {...props}>
      {children}
      <BoardView />
    </BoardProvider>
  )
}

const useIsomorphicLayoutEffect = typeof window === 'undefined' ? useEffect : useLayoutEffect

/** Only the lanes, for layouts that place the provider themselves. */
export function BoardView() {
  const { store, id, messages: m } = useBoard()
  const { lanes, cards, held, filter, problem, retry, dismissProblem } = useBoardStore((board) => board)
  const root = useRef<HTMLDivElement>(null)
  const focusNext = useRef<string | null>(null)
  const [spoken, setSpoken] = useState('')
  const [activeCard, setActiveCard] = useState<string>()
  const [openCard, setOpenCard] = useState<string>()
  const [toggled, setToggled] = useState<Record<string, boolean>>({})

  const isCollapsed = (laneId: string) => toggled[laneId] ?? !!lanes.find((lane) => lane.id === laneId)?.collapsed

  /** The cards of a lane as they are on screen while `held` is in the air. */
  function shownIn(laneId: string, place: Held | null): Card[] {
    const placed = place ? apply(cards, { type: 'move', index: 0, ...place }) : cards
    return cardsIn(placed, laneId).filter((card) => card.id === place?.cardId || matches(card, filter))
  }

  // A card that changes lane is a new element, so the keyboard focus has to follow it.
  useIsomorphicLayoutEffect(() => {
    if (!focusNext.current) return
    const target = root.current?.querySelector<HTMLElement>(`[data-card="${CSS.escape(focusNext.current)}"]`)
    focusNext.current = null
    target?.focus()
    target?.scrollIntoView?.({ block: 'nearest', inline: 'nearest' })
  })

  const heldByKeyboard = held?.by === 'keyboard'
  useEffect(() => {
    if (!heldByKeyboard) return
    const cancel = () => store.getState().hold(null)
    document.addEventListener('pointerdown', cancel, true)
    return () => document.removeEventListener('pointerdown', cancel, true)
  }, [heldByKeyboard, store])

  const titleOf = (cardId: string) => cards.find((card) => card.id === cardId)?.title ?? cardId

  function placeOf(place: Held) {
    const lane = lanes.find((candidate) => candidate.id === place.laneId)!
    const shown = shownIn(lane.id, place)
    return { lane, shown, index: shown.findIndex((card) => card.id === place.cardId) }
  }

  function lift(cardId: string, by: Held['by']) {
    const card = cards.find((candidate) => candidate.id === cardId)
    if (!card) return
    const lane = cardsIn(cards, card.laneId)
    const place: Held = { cardId, by, laneId: card.laneId, after: lane[lane.indexOf(card) - 1]?.id ?? null }
    store.getState().hold(place)
    if (!store.getState().held) return // moving is switched off, or the card is not saved yet
    const { index, shown, lane: from } = placeOf(place)
    setSpoken(m.lifted(card.title, from.title, index + 1, shown.length))
  }

  function carry(place: Held) {
    if (held && held.laneId === place.laneId && held.after === place.after) return
    store.getState().hold(place)
    const { lane, index, shown } = placeOf(place)
    const blocked = store.getState().wipMode === 'enforce' && isFull(cards, lane, place.cardId)
    setSpoken(m.over(titleOf(place.cardId), lane.title, index + 1, shown.length, blocked))
  }

  function drop() {
    const place = store.getState().held
    if (!place) return
    const { lane, index } = placeOf(place)
    void store.getState().drop()
    // A refused card is reported by the alert below, not as a drop.
    setSpoken(store.getState().problem ? '' : m.dropped(titleOf(place.cardId), lane.title, index + 1))
  }

  function cancel() {
    if (!held) return
    store.getState().hold(null)
    setSpoken(m.cancelled(titleOf(held.cardId)))
  }

  /** The card right above the pointer decides the place; the held card itself does not count. */
  function carryToPointer(laneId: string, y: number) {
    const place = store.getState().held
    if (!place) return
    let above: string | null = null
    if (isCollapsed(laneId)) {
      above = cardsIn(cards, laneId).filter((card) => card.id !== place.cardId).at(-1)?.id ?? null
    } else {
      const lane = root.current?.querySelector(`[data-lane="${CSS.escape(laneId)}"]`)
      for (const element of lane?.querySelectorAll<HTMLElement>('[data-card]') ?? []) {
        if (element.dataset.card === place.cardId) continue
        const box = element.getBoundingClientRect()
        if (box.top + box.height / 2 > y) break
        above = element.dataset.card!
      }
    }
    carry({ ...place, laneId, after: above })
  }

  function onKeyDown(event: KeyboardEvent) {
    const cardId = (event.target as HTMLElement).closest<HTMLElement>('[data-card]')?.dataset.card
    if (!cardId || event.ctrlKey || event.metaKey || event.altKey) return
    const moving = held?.cardId === cardId && heldByKeyboard ? held : null

    if (event.key === ' ' || (event.key === 'Enter' && moving)) {
      event.preventDefault()
      if (event.repeat) return
      focusNext.current = cardId
      if (moving) drop()
      else lift(cardId, 'keyboard')
    } else if (event.key === 'Enter') {
      event.preventDefault()
      event.currentTarget.querySelector<HTMLElement>(`[data-card="${CSS.escape(cardId)}"]`)?.click()
    } else if (moving && (event.key === 'Escape' || event.key === 'Tab')) {
      if (event.key === 'Escape') event.preventDefault()
      focusNext.current = event.key === 'Escape' ? cardId : null
      cancel()
    } else {
      const target = neighbour(event.key, cardId, moving)
      if (!target) return
      event.preventDefault()
      focusNext.current = moving ? cardId : target.focus
      if (moving) carry({ ...moving, laneId: target.laneId, after: target.after })
      else setActiveCard(target.focus ?? undefined)
    }
  }

  /** Where an arrow key leads: a place for the held card, otherwise the card to focus. */
  function neighbour(key: string, cardId: string, moving: Held | null) {
    const from = moving?.laneId ?? cards.find((card) => card.id === cardId)?.laneId
    const open = lanes.filter((lane) => !isCollapsed(lane.id) || lane.id === from)
    const index = shownIn(from!, moving).findIndex((card) => card.id === cardId)
    let column = open.findIndex((lane) => lane.id === from)
    let row = index
    if (key === 'ArrowUp') row -= 1
    else if (key === 'ArrowDown') row += 1
    else if (key === 'Home') row = 0
    else if (key === 'End') row = Infinity
    else if (key === 'ArrowLeft' || key === 'ArrowRight') {
      const step = key === 'ArrowLeft' ? -1 : 1
      column += step
      // An empty lane can take a card but has none to focus, so without a card it is skipped.
      while (!moving && open[column] && shownIn(open[column]!.id, null).length === 0) column += step
    } else return null

    const laneId = open[column]?.id
    if (!laneId) return { laneId: from!, focus: cardId, after: moving?.after ?? null }
    const others = shownIn(laneId, null).filter((card) => !moving || card.id !== cardId)
    row = Math.max(0, Math.min(row, moving ? others.length : others.length - 1))
    return { laneId, focus: others[row]?.id ?? null, after: others[row - 1]?.id ?? null }
  }

  const editing = cards.find((card) => card.id === openCard)
  const heldCard = held?.by === 'pointer' ? cards.find((card) => card.id === held.cardId) : undefined
  const reason =
    problem?.error instanceof WipLimitError
      ? m.laneFull(problem.error.lane.title, problem.error.lane.wipLimit!)
      : problem?.error instanceof Error
        ? problem.error.message
        : String(problem?.error ?? '')

  return (
    <div
      ref={root}
      className="kb-board"
      onKeyDown={onKeyDown}
      onFocus={(event) => {
        const cardId = event.target.closest<HTMLElement>('[data-card]')?.dataset.card
        if (cardId) setActiveCard(cardId)
      }}
    >
      <p id={`${id}instructions`} className="kb-hidden">
        {m.instructions}
      </p>
      <p className="kb-hidden" aria-live="assertive">
        {spoken}
      </p>
      {/* dnd-kit follows the pointer; the keyboard goes through the same `hold` and `drop` of the store,
          because lane and position are known there and need no guessing from pixels. */}
      <DragDropProvider
        sensors={[PointerSensor]}
        plugins={(defaults) => defaults.filter((plugin) => plugin !== Accessibility)}
        onDragStart={({ operation }) => lift(String(operation.source!.id), 'pointer')}
        onDragMove={({ operation, to }) =>
          operation.target && carryToPointer(String(operation.target.id), (to ?? operation.position.current).y)
        }
        onDragOver={({ operation }) =>
          operation.target && carryToPointer(String(operation.target.id), operation.position.current.y)
        }
        onDragEnd={({ canceled }) => (canceled ? cancel() : drop())}
      >
        <div className="kb-lanes">
          {lanes.map((lane) => {
            const shown = shownIn(lane.id, held)
            return (
              <LaneColumn
                key={lane.id}
                lane={lane}
                shown={shown}
                tabStop={shown.find((card) => card.id === activeCard)?.id}
                collapsed={isCollapsed(lane.id)}
                onToggle={() => setToggled({ ...toggled, [lane.id]: !isCollapsed(lane.id) })}
                onOpen={setOpenCard}
              />
            )
          })}
        </div>
        <DragOverlay dropAnimation={null}>
          {heldCard && (
            <div className="kb-card kb-overlay">
              <CardFace card={heldCard} />
            </div>
          )}
        </DragOverlay>
      </DragDropProvider>
      <div role="alert" className="kb-alert">
        {problem && (
          <div className="kb-problem">
            <span>{m.cardFailed(problem.title, m.failed[problem.change.type], reason)}</span>
            <button type="button" onClick={() => void retry()}>
              {m.retry}
            </button>
            <button type="button" onClick={dismissProblem}>
              {m.dismiss}
            </button>
          </div>
        )}
      </div>
      {editing && (
        <CardEditor
          key={editing.id}
          card={editing}
          onClose={(deleted) => {
            const lane = shownIn(editing.laneId, null)
            const index = lane.findIndex((card) => card.id === editing.id)
            focusNext.current = deleted ? ((lane[index + 1] ?? lane[index - 1])?.id ?? null) : editing.id
            setOpenCard(undefined)
          }}
        />
      )}
    </div>
  )
}
