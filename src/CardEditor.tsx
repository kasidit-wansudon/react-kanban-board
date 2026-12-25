import { useEffect, useRef, useState, type FormEvent } from 'react'
import { dueDay, type Card, type CardData, type Priority } from './board.ts'
import { useBoard, useBoardStore, useChoices } from './context.tsx'

/** The fields that differ from the card as it was opened, so that nothing else gets overwritten. */
function changes(card: Card, form: FormData, choices: ReturnType<typeof useChoices>): CardData {
  const text = (name: string) => String(form.get(name) ?? '').trim()
  const data: CardData = {}
  if (text('title') !== card.title) data.title = text('title')
  if (text('description') !== (card.description ?? '')) data.description = text('description') || undefined
  if (text('dueDate') !== (dueDay(card) ?? '')) data.dueDate = text('dueDate') || undefined
  if (text('priority') !== (card.priority ?? '')) data.priority = (text('priority') || undefined) as Priority | undefined
  if (text('assignee') !== (card.assigneeId ?? card.assignee?.id ?? '')) {
    data.assignee = choices.people.find((person) => person.id === text('assignee'))
    data.assigneeId = data.assignee?.id
  }
  const labelIds = form.getAll('labels').map(String)
  const before = (card.labels ?? []).map((label) => label.id)
  if (labelIds.length !== before.length || before.some((id) => !labelIds.includes(id))) {
    data.labels = [...choices.labels, ...(card.labels ?? [])].filter(
      (label, index, all) => labelIds.includes(label.id) && all.findIndex((other) => other.id === label.id) === index,
    )
  }
  return data
}

export function CardEditor({ card: current, onClose }: { card: Card; onClose: (deleted?: boolean) => void }) {
  const { messages: m } = useBoard()
  const { can, updateCard, deleteCard } = useBoardStore((board) => board)
  const [card] = useState(current)
  const choices = useChoices()
  const dialog = useRef<HTMLDialogElement>(null)

  useEffect(() => {
    if (!dialog.current?.open) dialog.current?.showModal()
  }, [])

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const data = changes(card, new FormData(event.currentTarget), choices)
    if (Object.keys(data).length) void updateCard(card.id, data)
    onClose()
  }

  const labels = [...choices.labels, ...(card.labels ?? []).filter((own) => !choices.labels.some(({ id }) => id === own.id))]
  return (
    <dialog ref={dialog} className="kb-editor" aria-label={m.editCard} onClose={() => onClose()}>
      <form onSubmit={submit}>
        <fieldset disabled={!can.update}>
          <label>
            {m.title}
            <input name="title" defaultValue={card.title} required pattern=".*\S.*" autoFocus />
          </label>
          <label>
            {m.description}
            <textarea name="description" rows={4} defaultValue={card.description} />
          </label>
          <div className="kb-editor-row">
            <label>
              {m.assignee}
              <select name="assignee" defaultValue={card.assigneeId ?? card.assignee?.id ?? ''}>
                <option value="">{m.none}</option>
                {choices.people.map((person) => (
                  <option key={person.id} value={person.id}>
                    {person.name}
                  </option>
                ))}
              </select>
            </label>
            <label>
              {m.priority}
              <select name="priority" defaultValue={card.priority ?? ''}>
                <option value="">{m.none}</option>
                {(['low', 'medium', 'high', 'urgent'] as const).map((priority) => (
                  <option key={priority} value={priority}>
                    {m.priorities[priority]}
                  </option>
                ))}
              </select>
            </label>
            <label>
              {m.due}
              <input name="dueDate" type="date" defaultValue={dueDay(card)} />
            </label>
          </div>
          {labels.length > 0 && (
            <fieldset className="kb-editor-labels">
              <legend>{m.labels}</legend>
              {labels.map((label) => (
                <label key={label.id}>
                  <input
                    type="checkbox"
                    name="labels"
                    value={label.id}
                    defaultChecked={card.labels?.some(({ id }) => id === label.id)}
                  />
                  <i className="kb-dot" style={{ background: label.color }} />
                  {label.name}
                </label>
              ))}
            </fieldset>
          )}
        </fieldset>
        <footer>
          {can.delete && (
            <button
              type="button"
              className="kb-danger"
              onClick={() => {
                void deleteCard(card.id)
                onClose(true)
              }}
            >
              {m.delete}
            </button>
          )}
          <button type="button" onClick={() => onClose()}>
            {m.cancel}
          </button>
          {can.update && (
            <button type="submit" className="kb-primary">
              {m.save}
            </button>
          )}
        </footer>
      </form>
    </dialog>
  )
}
