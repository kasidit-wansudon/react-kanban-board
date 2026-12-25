'use client'
import type { Filter } from './board.ts'
import { useBoard, useBoardStore, useChoices } from './context.tsx'

export function FilterBar() {
  const { messages: m } = useBoard()
  const filter = useBoardStore((board) => board.filter)
  const setFilter = useBoardStore((board) => board.setFilter)
  const { people, labels } = useChoices()
  const change = (part: Filter) => setFilter({ ...filter, ...part })

  return (
    <div className="kb-filter" role="group" aria-label={m.filter}>
      <label>
        {m.assignee}
        <select value={filter.assigneeId ?? ''} onChange={(event) => change({ assigneeId: event.target.value || undefined })}>
          <option value="">{m.any}</option>
          {people.map((person) => (
            <option key={person.id} value={person.id}>
              {person.name}
            </option>
          ))}
        </select>
      </label>
      <label>
        {m.label}
        <select value={filter.labelId ?? ''} onChange={(event) => change({ labelId: event.target.value || undefined })}>
          <option value="">{m.any}</option>
          {labels.map((label) => (
            <option key={label.id} value={label.id}>
              {label.name}
            </option>
          ))}
        </select>
      </label>
      <label>
        {m.due}
        <select
          value={filter.due ?? ''}
          onChange={(event) => change({ due: (event.target.value || undefined) as Filter['due'] })}
        >
          <option value="">{m.any}</option>
          <option value="overdue">{m.overdue}</option>
          <option value="week">{m.dueWeek}</option>
          <option value="none">{m.noDueDate}</option>
        </select>
      </label>
      {Object.values(filter).some(Boolean) && (
        <button type="button" onClick={() => setFilter({})}>
          {m.clearFilter}
        </button>
      )}
    </div>
  )
}
