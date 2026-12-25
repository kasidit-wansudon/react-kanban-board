import { useDraggable, useDroppable } from '@dnd-kit/react'
import { useRef, useState, type FormEvent } from 'react'
import { cardsIn, dueDay, isFull, localDay, type Card, type Lane } from './board.ts'
import { useBoard, useBoardStore } from './context.tsx'

interface LaneColumnProps {
  lane: Lane
  /** The cards to draw: filtered, and with the held card where it would drop. */
  shown: Card[]
  /** The card that Tab reaches in this lane. */
  tabStop?: string
  collapsed: boolean
  onToggle: () => void
  onOpen: (cardId: string) => void
}

export function LaneColumn({ lane, shown, tabStop, collapsed, onToggle, onOpen }: LaneColumnProps) {
  const { messages: m, id } = useBoard()
  const cards = useBoardStore((board) => board.cards)
  const held = useBoardStore((board) => board.held)
  const enforce = useBoardStore((board) => board.wipMode === 'enforce')
  const canCreate = useBoardStore((board) => board.can.create)
  const { ref } = useDroppable({ id: lane.id })

  const limit = lane.wipLimit ?? null
  const arriving = held?.laneId === lane.id && !cards.some((card) => card.id === held.cardId && card.laneId === lane.id)
  const leaving = held && held.laneId !== lane.id && cards.some((card) => card.id === held.cardId && card.laneId === lane.id)
  const count = cardsIn(cards, lane.id).length + (arriving ? 1 : 0) - (leaving ? 1 : 0)
  const over = limit !== null && count > limit
  const headingId = `${id}lane-${lane.id}`

  return (
    <section
      ref={ref}
      className="kb-lane"
      aria-labelledby={headingId}
      data-lane={lane.id}
      data-collapsed={collapsed || undefined}
      data-over={over || undefined}
      data-refused={(over && arriving && enforce) || undefined}
      style={lane.color ? { ['--kb-lane' as string]: lane.color } : undefined}
    >
      <header>
        <button
          type="button"
          className="kb-toggle"
          aria-expanded={!collapsed}
          aria-label={collapsed ? m.expand(lane.title) : m.collapse(lane.title)}
          onClick={onToggle}
        />
        <h2 id={headingId}>{lane.title}</h2>
        <span className="kb-count" title={m.cardCount(count, limit)}>
          <span aria-hidden="true">{limit === null ? count : `${count} / ${limit}`}</span>
          <span className="kb-hidden">
            {m.cardCount(count, limit)}
            {over && `, ${m.overLimit}`}
          </span>
        </span>
      </header>
      {!collapsed && (
        <>
          <ol>
            {shown.map((card, index) => (
              <CardItem
                key={card.id}
                card={card}
                tabStop={tabStop ? tabStop === card.id : index === 0}
                onOpen={() => onOpen(card.id)}
              />
            ))}
            {shown.length === 0 && <li className="kb-empty">{m.emptyLane}</li>}
          </ol>
          {canCreate && <Composer lane={lane} full={enforce && isFull(cards, lane)} />}
        </>
      )}
    </section>
  )
}

function CardItem({ card, tabStop, onOpen }: { card: Card; tabStop: boolean; onOpen: () => void }) {
  const { messages: m, id } = useBoard()
  const saving = useBoardStore((board) => board.saving.has(card.id))
  const creating = useBoardStore((board) => board.creating.has(card.id))
  const held = useBoardStore((board) => (board.held?.cardId === card.id ? board.held.by : undefined))
  const canMove = useBoardStore((board) => board.can.move)
  const { ref } = useDraggable({ id: card.id, disabled: !canMove || creating })
  return (
    <li>
      <div
        ref={ref}
        className="kb-card"
        role="button"
        tabIndex={tabStop ? 0 : -1}
        aria-describedby={`${id}instructions`}
        aria-disabled={creating || undefined}
        aria-busy={saving || undefined}
        data-card={card.id}
        data-held={held}
        onClick={(event) => creating || event.defaultPrevented || onOpen()}
      >
        <CardFace card={card} />
        {saving && <span className="kb-hidden">{m.saving}</span>}
      </div>
    </li>
  )
}

/** "5 Mar" in the user's language, with the year when it is not this one. */
function shortDate(day: string): string {
  const date = new Date(`${day}T00:00`)
  if (Number.isNaN(date.getTime())) return day
  const year = date.getFullYear() === new Date().getFullYear() ? undefined : 'numeric'
  return date.toLocaleDateString(undefined, { day: 'numeric', month: 'short', year })
}

export function CardFace({ card }: { card: Card }) {
  const { messages: m } = useBoard()
  const due = dueDay(card)
  const overdue = due !== undefined && due < localDay(new Date())
  return (
    <>
      <strong>{card.title}</strong>
      {card.description && <span className="kb-text">{card.description}</span>}
      {!!card.labels?.length && (
        <span className="kb-labels">
          {card.labels.map((label) => (
            <span key={label.id}>
              <i className="kb-dot" style={{ background: label.color }} />
              {label.name}
            </span>
          ))}
        </span>
      )}
      {(card.priority || due || card.assignee) && (
        <span className="kb-meta">
          {card.priority && (
            <span data-priority={card.priority}>
              <span className="kb-hidden">{m.priority} </span>
              {m.priorities[card.priority]}
            </span>
          )}
          {due && (
            <time dateTime={due} data-overdue={overdue || undefined}>
              {overdue && <span className="kb-hidden">{m.overdue} </span>}
              {shortDate(due)}
            </time>
          )}
          {card.assignee && (
            <span className="kb-person">
              {card.assignee.avatar && <img src={card.assignee.avatar} alt="" draggable={false} />}
              {card.assignee.name}
            </span>
          )}
        </span>
      )}
    </>
  )
}

function Composer({ lane, full }: { lane: Lane; full: boolean }) {
  const { messages: m } = useBoard()
  const createCard = useBoardStore((board) => board.createCard)
  const [open, setOpen] = useState(false)
  const closed = useRef(false)
  const close = () => {
    closed.current = true
    setOpen(false)
  }
  if (full) {
    // The last free place was filled from this form: keep the focus here instead of losing it.
    return (
      <p className="kb-full" tabIndex={-1} ref={(element) => void (open && element?.focus())}>
        {m.laneFull(lane.title, lane.wipLimit!)}
      </p>
    )
  }
  if (!open) {
    return (
      <button type="button" className="kb-add" autoFocus={closed.current} onClick={() => setOpen(true)}>
        {m.addCard}
        <span className="kb-hidden">: {lane.title}</span>
      </button>
    )
  }

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const form = event.currentTarget
    const title = String(new FormData(form).get('title')).trim()
    if (!title) return
    void createCard(lane.id, { title })
    form.reset()
  }
  return (
    <form className="kb-composer" onSubmit={submit} onKeyDown={(event) => event.key === 'Escape' && close()}>
      <input name="title" aria-label={m.addCardTo(lane.title)} placeholder={m.title} autoFocus autoComplete="off" />
      <button type="submit" className="kb-primary">
        {m.addCard}
      </button>
      <button type="button" onClick={close}>
        {m.cancel}
      </button>
    </form>
  )
}
