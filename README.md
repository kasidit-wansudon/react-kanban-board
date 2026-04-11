# react-kanban-board

Drag-and-drop Kanban board for React 18. Multiple lanes, card management, WIP limits, optimistic UI updates, and optional REST API persistence.

[![React](https://img.shields.io/badge/React-18-blue)](https://react.dev)
[![TypeScript](https://img.shields.io/badge/TypeScript-5-blue)](https://typescriptlang.org)
[![License: MIT](https://img.shields.io/badge/License-MIT-yellow.svg)](LICENSE)

## Features

- Drag-and-drop: card within lane, card between lanes
- Customizable lanes (title, color, WIP limit)
- WIP limit enforcement (visual warning + optional block)
- Card: title, description, assignee, labels, due date
- Optimistic UI (update instantly, sync in background)
- REST API persistence (bring your own backend)
- Filters: by assignee, label, due date
- Keyboard accessible

## Quick Start

```bash
npm install @kasidit/react-kanban-board @dnd-kit/core @dnd-kit/sortable
```

```tsx
import { KanbanBoard } from '@kasidit/react-kanban-board'

const lanes: Lane[] = [
  { id: 'todo',      title: 'To Do',       color: '#6B7280', wipLimit: null },
  { id: 'doing',     title: 'In Progress', color: '#3B82F6', wipLimit: 3 },
  { id: 'review',    title: 'Review',      color: '#F59E0B', wipLimit: 2 },
  { id: 'done',      title: 'Done',        color: '#10B981', wipLimit: null },
]

<KanbanBoard
  lanes={lanes}
  cards={cards}
  onCardMove={handleCardMove}
  onCardCreate={handleCardCreate}
  onCardUpdate={handleCardUpdate}
  onCardDelete={handleCardDelete}
/>
```

## Data Types

```typescript
interface Lane {
  id: string
  title: string
  color?: string
  wipLimit?: number | null    // null = no limit
  collapsed?: boolean
}

interface Card {
  id: string
  laneId: string
  title: string
  description?: string
  assigneeId?: string
  assignee?: { id: string; name: string; avatar?: string }
  labels?: Label[]
  dueDate?: string            // ISO date
  priority?: 'low' | 'medium' | 'high' | 'urgent'
  order: number               // for sorting within lane
}

interface Label {
  id: string
  name: string
  color: string               // hex
}
```

## Event Handlers

```typescript
// Card moved to different lane or position
onCardMove: (cardId: string, toLaneId: string, toIndex: number) => Promise<void>

// New card created
onCardCreate: (laneId: string, data: Partial<Card>) => Promise<Card>

// Card updated
onCardUpdate: (cardId: string, data: Partial<Card>) => Promise<Card>

// Card deleted
onCardDelete: (cardId: string) => Promise<void>
```

## WIP Limit Behavior

```
Lane "In Progress" (wipLimit: 3)
  Current cards: 3

  Drag new card into lane:
    -> Visual warning: lane header turns orange
    -> If enforced mode: drop rejected, card returns to origin
    -> If warning mode: drop allowed, header stays orange
```

## Zustand Store

```typescript
// Internal store (exposed for custom UI)
const useBoardStore = create<BoardStore>()((set, get) => ({
  lanes: [],
  cards: [],
  moveCard: (cardId, toLaneId, toIndex) => { /* optimistic update */ },
  // ...
}))
```

## API Schema (Backend Reference)

```sql
CREATE TABLE kanban_lanes (
    id          VARCHAR(36)  NOT NULL PRIMARY KEY,
    board_id    VARCHAR(36)  NOT NULL,
    title       VARCHAR(100) NOT NULL,
    color       VARCHAR(7),
    wip_limit   INT,
    position    INT          NOT NULL DEFAULT 0,
    created_at  DATETIME
) ENGINE=InnoDB;

CREATE TABLE kanban_cards (
    id          VARCHAR(36)  NOT NULL PRIMARY KEY,
    lane_id     VARCHAR(36)  NOT NULL,
    title       VARCHAR(255) NOT NULL,
    description TEXT,
    assignee_id INT UNSIGNED,
    priority    ENUM('low','medium','high','urgent') DEFAULT 'medium',
    due_date    DATE,
    position    INT          NOT NULL DEFAULT 0,
    created_at  DATETIME,
    updated_at  DATETIME,
    FOREIGN KEY (lane_id) REFERENCES kanban_lanes(id)
) ENGINE=InnoDB;

CREATE TABLE kanban_labels (
    id          VARCHAR(36)  NOT NULL PRIMARY KEY,
    name        VARCHAR(50)  NOT NULL,
    color       VARCHAR(7)   NOT NULL
) ENGINE=InnoDB;

CREATE TABLE kanban_card_labels (
    card_id     VARCHAR(36)  NOT NULL,
    label_id    VARCHAR(36)  NOT NULL,
    PRIMARY KEY (card_id, label_id)
) ENGINE=InnoDB;
```

## Related Projects

- [react-dashboard-kit](https://github.com/kasidit-wansudon/react-dashboard-kit)
- [board_backend](https://github.com/kasidit-wansudon/board_backend)

## License

MIT
