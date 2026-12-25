import type { Card, Lane } from '../src/board.ts'

const ana = { id: 'ana', name: 'Ana' }
const ben = { id: 'ben', name: 'Ben' }
const permit = { id: 'permit', name: 'Permit', color: '#8250df' }
const electric = { id: 'electric', name: 'Electric', color: '#d29922' }
const paint = { id: 'paint', name: 'Paint', color: '#2da44e' }

const day = (offset: number) => new Date(Date.now() + offset * 86_400_000).toISOString().slice(0, 10)

export const lanes: Lane[] = [
  { id: 'todo', title: 'To Do', color: '#6B7280', wipLimit: null },
  { id: 'doing', title: 'In Progress', color: '#3B82F6', wipLimit: 3 },
  { id: 'review', title: 'Review', color: '#F59E0B', wipLimit: 2 },
  { id: 'done', title: 'Done', color: '#10B981', wipLimit: null },
]

export const cards: Card[] = [
  { id: 'a', laneId: 'todo', order: 0, title: 'Order the counter top', assignee: ana, dueDate: day(4), priority: 'high' },
  { id: 'b', laneId: 'todo', order: 1, title: 'Choose the wall colour', labels: [paint], description: 'Three samples are in the back room. Look at them in the evening light too.' },
  { id: 'c', laneId: 'todo', order: 2, title: 'Book the electrician', assignee: ben, labels: [electric], dueDate: day(-1), priority: 'urgent' },
  { id: 'd', laneId: 'doing', order: 0, title: 'Sign application', assignee: ana, labels: [permit], dueDate: day(10) },
  { id: 'e', laneId: 'doing', order: 1, title: 'Remove old shelves', assignee: ben },
  { id: 'f', laneId: 'review', order: 0, title: 'Floor plan, second draft', assignee: ana, priority: 'medium' },
  { id: 'g', laneId: 'review', order: 1, title: 'Lighting offer', labels: [electric], assignee: ben },
  { id: 'h', laneId: 'done', order: 0, title: 'Measure the rooms', assignee: ben },
]
