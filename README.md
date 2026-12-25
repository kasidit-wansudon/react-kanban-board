# react-kanban-board

A Kanban board component for React 18 and 19. Cards move by mouse, touch or keyboard; lanes can have a WIP limit; every change shows at once and is saved in the background through functions you provide.

The part worth reading is what happens when saving fails. The board does not go back to an old snapshot, because that would also throw away whatever the user did in the meantime. It keeps the saved cards and a queue of unsaved changes, and draws one on top of the other. A failed change is left out of the queue; everything after it stays, and goes to your backend with a corrected position. If several changes fail, all of them are listed and can be repeated together.

## Install

The package is not on npm. npm builds it from this repository:

```bash
npm install github:kasidit-wansudon/react-kanban-board
```

## Quick start

```tsx
import { useState } from 'react'
import { KanbanBoard, type Card, type Lane } from '@kasidit/react-kanban-board'
import '@kasidit/react-kanban-board/styles.css'

const lanes: Lane[] = [
  { id: 'todo', title: 'To Do', color: '#6B7280' },
  { id: 'doing', title: 'In Progress', color: '#3B82F6', wipLimit: 2 },
  { id: 'done', title: 'Done', color: '#10B981' },
]

const cards: Card[] = [
  { id: '1', laneId: 'todo', order: 0, title: 'Order the counter top', priority: 'high' },
  { id: '2', laneId: 'todo', order: 1, title: 'Book the electrician', dueDate: '2030-05-31' },
  { id: '3', laneId: 'doing', order: 0, title: 'Remove old shelves' },
]

export default function App() {
  const [log, setLog] = useState('')
  return (
    <>
      <KanbanBoard
        lanes={lanes}
        cards={cards}
        wipMode="enforce"
        onCardMove={async (cardId, toLaneId, toIndex) => setLog(`${cardId} is now in ${toLaneId} at ${toIndex}`)}
        onCardCreate={async (laneId, data) => ({ title: '', order: 0, ...data, laneId, id: crypto.randomUUID() })}
        onCardUpdate={async (cardId, data) => setLog(`${cardId}: ${JSON.stringify(data)}`)}
        onCardDelete={async (cardId) => setLog(`${cardId} deleted`)}
      />
      <p>{log}</p>
    </>
  )
}
```

A handler that you leave out switches that feature off, so a board without handlers is read-only.

To try it without a project of your own, with a small backend that can be told to refuse everything:

```bash
git clone https://github.com/kasidit-wansudon/react-kanban-board
cd react-kanban-board
npm install
npm run dev
```

## Keyboard

| Key | On a card | While it is picked up |
|---|---|---|
| Space | pick up | drop |
| Enter | open the editor | drop |
| Arrows, Home, End | go to another card | move it |
| Escape, Tab | | put it back |

The cards of a lane are one Tab stop. Every step is announced to screen readers with lane and position. The focus follows a card into another lane, and back when saving fails. On touch screens, press and hold to pick up a card.

Pointer and touch dragging is done by [dnd-kit](https://dndkit.com). The keys are handled here, because the board knows its lanes and positions, and dnd-kit would have to work them out from pixels.

## WIP limits

`wipMode="warn"` (default) lets a card into a full lane and marks the lane. `wipMode="enforce"` marks the lane while the card is over it, and puts the card back when it is dropped. A limit counts all cards of the lane, also those hidden by a filter or not saved yet. Moving a card within a full lane is always possible.

## Handlers

```ts
onCardMove:   (cardId: string, toLaneId: string, toIndex: number) => Promise<void>
onCardCreate: (laneId: string, data: Partial<Card>) => Promise<Card>        // with the final id
onCardUpdate: (cardId: string, data: Partial<Card>) => Promise<Card | void> // only the changed fields
onCardDelete: (cardId: string) => Promise<void>
onError?:     (error: unknown, change: Change) => void
```

- Calls are made one after the other, never two at once. Otherwise an index could reach the backend before the move it depends on.
- `toIndex` is the position among the other cards of the lane. Take the card out, then insert it at that index.
- In `onCardUpdate` a cleared field is present with the value `undefined`.
- A rejected promise undoes the change and adds it to a list with "Try again", which repeats the whole list. A newer change to the same card takes an older one of the same kind off the list.

`restHandlers` provides all four for a JSON backend, with a timeout:

```tsx
import { restHandlers } from '@kasidit/react-kanban-board'

const handlers = restHandlers('/api', { headers: () => ({ authorization: `Bearer ${token()}` }) })

<KanbanBoard lanes={lanes} cards={cards} {...handlers} />
```

| Request | Body | Answer |
|---|---|---|
| `POST /cards` | `laneId` and card fields | the saved card |
| `PATCH /cards/:id` | changed fields, `null` = cleared | the saved card |
| `POST /cards/:id/move` | `laneId`, `index` | none needed |
| `DELETE /cards/:id` | | none needed; 404 counts as deleted |

An error answer may carry `{ "message": "..." }`, which is shown to the user. [`example/api.ts`](example/api.ts) is a complete backend in about 50 lines.

## Your own controls

Children of `KanbanBoard` are placed above the lanes and can use the board's Zustand store:

```tsx
import { FilterBar, KanbanBoard, useBoardStore } from '@kasidit/react-kanban-board'

function Saving() {
  const waiting = useBoardStore((board) => board.saving.size)
  return <span>{waiting ? `Saving ${waiting}` : 'Saved'}</span>
}

<KanbanBoard lanes={lanes} cards={cards} {...handlers}>
  <FilterBar /> {/* assignee, label, due date */}
  <Saving />
</KanbanBoard>
```

The store has `cards`, `lanes`, `filter`, `setFilter`, `problems`, `retry`, `dismissProblems`, and `moveCard`, `createCard`, `updateCard`, `deleteCard`, which resolve to `true` or `false`. Use `BoardProvider` and `BoardView` to place the lanes somewhere else in your layout.

Other props: `people` and `labels` (choices in the editor; by default what the cards already use) and `messages` (every text, for translation). Colours are CSS variables on `.kb-board` and follow the `color-scheme` of the page. All types are in [`src/board.ts`](src/board.ts).

## Limits

- `cards` is loaded again when its content changes. Pass current data then: an outdated list puts the cards back where that list has them. To reset a board to the same data, give it a new `key`.
- One slow request delays the ones behind it, and closing the page loses what is still waiting. `saving.size` tells you when to warn.
- If the answer to a create request gets lost, "Try again" can create the card twice, unless the backend prevents it.
- Every card is in the DOM; there is no virtual scrolling. Lanes themselves cannot be moved or edited.
- Cards with an unknown `laneId` are not shown.
- `@dnd-kit/react` has not reached 1.0.
- Tried in Chrome only, not in Safari or Firefox and not with a real screen reader.

## Tests

```bash
npm test               # rules, queue, keyboard, REST against a real local HTTP server
npm run test:browser   # mouse, touch and keys in Chrome or Chromium (CHROME_PATH=/path/to/chrome names one)
npm run typecheck
```

## License

[MIT](LICENSE)
