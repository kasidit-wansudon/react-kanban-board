import { afterEach, beforeEach, expect, test } from 'vitest'
import { matches, type Card, type Filter } from '../src/board.ts'

// West of Greenwich a plain date read as UTC lands on the day before.
const timezone = process.env.TZ
beforeEach(() => void (process.env.TZ = 'America/Mexico_City'))
afterEach(() => void (process.env.TZ = timezone))

const due = (dueDate: string | undefined, filter: Filter['due'], now: string) =>
  matches({ id: '1', laneId: 'l', title: 't', order: 0, dueDate } as Card, { due: filter }, new Date(now))

test('a card due today is not overdue until the local day is over', () => {
  expect(due('2026-03-10', 'overdue', '2026-03-10T23:59:00-06:00')).toBe(false)
  expect(due('2026-03-10', 'week', '2026-03-10T23:59:00-06:00')).toBe(true)
  expect(due('2026-03-10', 'overdue', '2026-03-11T00:00:00-06:00')).toBe(true)
})

test('a due date with a time counts on its local day', () => {
  // 03:00 UTC on the 11th is still the 10th in Mexico City
  expect(due('2026-03-11T03:00:00Z', 'overdue', '2026-03-11T00:30:00-06:00')).toBe(true)
})

test('the next seven days end after the seventh, across a month', () => {
  expect(due('2026-04-04', 'week', '2026-03-28T08:00:00-06:00')).toBe(true)
  expect(due('2026-04-05', 'week', '2026-03-28T08:00:00-06:00')).toBe(false)
  expect(due(undefined, 'week', '2026-03-28T08:00:00-06:00')).toBe(false)
  expect(due(undefined, 'none', '2026-03-28T08:00:00-06:00')).toBe(true)
})

test('filters are combined, and an assignee is found by id or by object', () => {
  const card: Card = { id: '1', laneId: 'l', title: 't', order: 0, assignee: { id: 'ana', name: 'Ana' }, labels: [{ id: 'x', name: 'X', color: '#000' }] }
  expect(matches(card, { assigneeId: 'ana', labelId: 'x' })).toBe(true)
  expect(matches(card, { assigneeId: 'ana', labelId: 'y' })).toBe(false)
  expect(matches(card, { assigneeId: 'ben', labelId: 'x' })).toBe(false)
})
