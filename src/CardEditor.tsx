import { useEffect, useRef, useState, type FormEvent } from 'react'
import { dueDay, type Card, type CardData, type Label, type Person, type Priority } from './board.ts'
import { useBoard, useBoardStore, useChoices } from './context.tsx'

/**
 * The fields that somebody edited, so that nothing else gets overwritten. The form is compared with
 * itself as it was opened and not with the card: an input cannot show every value, for example a
 * line break of Windows or a date in another format, and would look edited.
 */
function changes(opened: FormData, form: FormData, people: Person[], labels: Label[]): CardData {
  const edited = (name: string) => form.getAll(name).join('\n') !== opened.getAll(name).join('\n')
  const text = (name: string) => String(form.get(name) ?? '').trim()
  const data: CardData = {}
  if (edited('title')) data.title = text('title')
  if (edited('description')) data.description = text('description') || undefined
  if (edited('dueDate')) data.dueDate = text('dueDate') || undefined
  if (edited('priority')) data.priority = (text('priority') || undefined) as Priority | undefined
  if (edited('assignee')) {
    data.assignee = people.find((person) => person.id === text('assignee'))
    data.assigneeId = data.assignee?.id
  }
  if (edited('labels')) data.labels = labels.filter((label) => form.getAll('labels').includes(label.id))
  return data
}

/** What the card has now can always be kept, also when it is not among the choices. */
const including = <T extends { id: string }>(choices: T[], own: T[]) => [
  ...choices,
  ...own.filter((item) => !choices.some(({ id }) => id === item.id)),
]

export function CardEditor({ card: current, onClose }: { card: Card; onClose: (deleted?: boolean) => void }) {
  const { messages: m } = useBoard()
  const { can, updateCard, deleteCard } = useBoardStore((board) => board)
  const [card] = useState(current)
  // The choices stay as they were too: an option that disappears would change the form.
  const [choices] = useState(useChoices())
  const assigneeId = card.assigneeId ?? card.assignee?.id
  const people = including(choices.people, assigneeId ? [{ id: assigneeId, name: assigneeId, ...card.assignee }] : [])
  const labels = including(choices.labels, card.labels ?? [])
  const dialog = useRef<HTMLDialogElement>(null)
  const opened = useRef<FormData>(null)

  useEffect(() => {
    if (!dialog.current?.open) dialog.current?.showModal()
    opened.current = new FormData(dialog.current!.querySelector('form')!)
  }, [])

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const data = changes(opened.current!, new FormData(event.currentTarget), people, labels)
    if (Object.keys(data).length) void updateCard(card.id, data)
    onClose()
  }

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
              <select name="assignee" defaultValue={assigneeId ?? ''}>
                <option value="">{m.none}</option>
                {people.map((person) => (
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
