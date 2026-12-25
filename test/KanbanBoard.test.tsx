// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { userEvent } from '@testing-library/user-event'
import { StrictMode } from 'react'
import { renderToString } from 'react-dom/server'
import { afterEach, beforeAll, expect, test, vi } from 'vitest'
import { FilterBar, KanbanBoard, useBoardStore, type BoardProviderProps, type Card } from '../src/index.ts'
import { cards, lanes, manual } from './helpers.ts'

beforeAll(() => {
  // jsdom has no layout and no modal dialogs
  HTMLDialogElement.prototype.showModal = function () {
    this.open = true
  }
  HTMLElement.prototype.scrollIntoView = () => {}
})
afterEach(cleanup)

function setup(props: Partial<BoardProviderProps> = {}) {
  const handlers = {
    onCardMove: vi.fn(async () => {}),
    onCardCreate: vi.fn(async (laneId: string, data: Partial<Card>) => ({ order: 0, title: '', ...data, laneId, id: 'srv-1' })),
    onCardUpdate: vi.fn(async () => {}),
    onCardDelete: vi.fn(async () => {}),
  }
  const element = (extra: Partial<BoardProviderProps> = {}) => (
    <StrictMode>
      <KanbanBoard lanes={lanes} cards={cards()} {...handlers} {...props} {...extra} />
    </StrictMode>
  )
  const view = render(element())
  return { ...handlers, user: userEvent.setup(), rerender: (extra: Partial<BoardProviderProps>) => view.rerender(element(extra)) }
}

const shown = () =>
  screen.getAllByRole('region').map((lane) =>
    within(lane)
      .queryAllByRole('button', { name: /^Card|^New/ })
      .map((card) => card.dataset.card)
      .join(' '),
  )
const card = (id: string) => document.querySelector<HTMLElement>(`[data-card="${id}"]`)!
const spoken = () => document.querySelector('[aria-live]')!.textContent

test('keyboard: pick up, carry across lanes, drop; the focus stays on the card', async () => {
  const { user, onCardMove } = setup()
  await user.tab() // collapse button
  await user.tab()
  expect(card('a')).toHaveFocus()
  await user.keyboard(' ')
  expect(spoken()).toBe('Picked up Card a. To Do, position 1 of 3.')
  await user.keyboard('{ArrowRight}{ArrowDown}')
  expect(shown()).toEqual(['b c', 'd a', ''])
  expect(spoken()).toBe('Card a: Doing, position 2 of 2.')
  expect(card('a')).toHaveFocus()
  expect(onCardMove).not.toHaveBeenCalled()
  await user.keyboard(' ')
  expect(onCardMove).toHaveBeenCalledExactlyOnceWith('a', 'doing', 1)
  expect(spoken()).toBe('Dropped Card a in Doing, position 2.')
  expect(card('a')).toHaveFocus()
})

test('keyboard: a card can be carried into an empty lane and stops at the edges', async () => {
  const { user, onCardMove } = setup()
  act(() => card('c').focus())
  await user.keyboard(' {ArrowRight}{ArrowRight}{ArrowRight}{ArrowDown}{Enter}')
  expect(shown()).toEqual(['a b', 'd', 'c'])
  expect(onCardMove).toHaveBeenCalledExactlyOnceWith('c', 'done', 0)
})

test.each(['{Escape}', '{Tab}'])('keyboard: %s puts the card back and sends nothing', async (key) => {
  const { user, onCardMove } = setup()
  act(() => card('a').focus())
  await user.keyboard(` {ArrowRight}${key}`)
  expect(shown()).toEqual(['a b c', 'd', ''])
  expect(spoken()).toContain('Cancelled')
  await user.keyboard('{ArrowRight}')
  expect(shown()).toEqual(['a b c', 'd', ''])
  expect(onCardMove).not.toHaveBeenCalled()
})

test('a click somewhere else puts a card back that the keyboard holds', async () => {
  const { user, onCardMove } = setup()
  act(() => card('a').focus())
  await user.keyboard(' {ArrowRight}')
  await user.click(screen.getByRole('heading', { name: 'Done' }))
  expect(shown()).toEqual(['a b c', 'd', ''])
  expect(onCardMove).not.toHaveBeenCalled()
})

test('holding the space bar down does not drop the card again', () => {
  setup()
  fireEvent.keyDown(card('a'), { key: ' ' })
  fireEvent.keyDown(card('a'), { key: ' ', repeat: true })
  expect(card('a').dataset.held).toBe('keyboard')
})

test('arrow keys go from card to card, and each lane is one Tab stop', async () => {
  const { user } = setup()
  act(() => card('a').focus())
  await user.keyboard('{ArrowDown}{ArrowDown}')
  expect(card('c')).toHaveFocus()
  await user.keyboard('{ArrowRight}')
  expect(card('d')).toHaveFocus()
  await user.keyboard('{ArrowRight}')
  expect(card('d')).toHaveFocus()
  expect([...document.querySelectorAll('[data-card][tabindex="0"]')]).toHaveLength(2)
})

test('enforce: the full lane warns while the card is over it, and the drop is refused', async () => {
  const { user, onCardMove } = setup({ wipMode: 'enforce', lanes: lanes.map((lane) => ({ ...lane, wipLimit: lane.id === 'doing' ? 1 : null })) })
  const doing = screen.getByRole('region', { name: 'Doing' })
  act(() => card('a').focus())
  await user.keyboard(' {ArrowRight}')
  expect(doing).toHaveAttribute('data-over')
  expect(spoken()).toContain('cannot be dropped here')
  await user.keyboard(' ')
  expect(shown()).toEqual(['a b c', 'd', ''])
  expect(doing).not.toHaveAttribute('data-over')
  expect(screen.getByRole('alert')).toHaveTextContent('"Card a" was not moved: Doing is full (limit 1).')
  expect(spoken()).toBe('')
  expect(within(doing).queryByRole('button', { name: /Add card/ })).toBeNull()
  expect(onCardMove).not.toHaveBeenCalled()

  // The full lane does not block the way to the lane behind it.
  await user.keyboard(' {ArrowRight}{ArrowRight} ')
  expect(onCardMove).toHaveBeenCalledExactlyOnceWith('a', 'done', 0)
})

test('with a filter a card lands right behind the visible card above it', async () => {
  const ana = { id: 'ana', name: 'Ana' }
  const all = cards().map((each) => (each.id === 'b' ? each : { ...each, assignee: ana }))
  const { user, onCardMove } = setup({ cards: all, children: <FilterBar /> })
  await user.selectOptions(screen.getByRole('combobox', { name: 'Assignee' }), 'Ana')
  expect(shown()).toEqual(['a c', 'd', ''])
  act(() => card('d').focus())
  await user.keyboard(' {ArrowLeft}{ArrowDown} ')
  expect(shown()).toEqual(['a d c', '', ''])
  expect(onCardMove).toHaveBeenCalledExactlyOnceWith('d', 'todo', 1) // a d b c
})

test('a held card stays in view when a reload makes it fall out of the filter', async () => {
  const ana = { id: 'ana', name: 'Ana' }
  const { user, rerender } = setup({ cards: cards().map((each) => ({ ...each, assignee: ana })), children: <FilterBar /> })
  await user.selectOptions(screen.getByRole('combobox', { name: 'Assignee' }), 'Ana')
  act(() => card('a').focus())
  await user.keyboard(' ')
  rerender({ cards: cards().map((each) => (each.id === 'a' ? each : { ...each, assignee: ana })) })
  expect(shown()).toEqual(['a b c', 'd', ''])
  await user.keyboard('{Escape}')
  expect(shown()).toEqual(['b c', 'd', ''])
})

test('a failure is shown and can be repeated', async () => {
  const onCardMove = vi.fn(async () => {}).mockRejectedValueOnce(new Error('offline'))
  const { user } = setup({ onCardMove })
  act(() => card('a').focus())
  await user.keyboard(' {ArrowRight} ')
  expect(screen.getByRole('alert')).toHaveTextContent('"Card a" was not moved: offline')
  expect(shown()).toEqual(['a b c', 'd', ''])
  await user.click(screen.getByRole('button', { name: 'Try again' }))
  expect(shown()).toEqual(['b c', 'a d', ''])
  expect(screen.getByRole('alert')).toBeEmptyDOMElement()
  expect(card('a')).toHaveFocus() // the button is gone
})

test('the focus follows a card that comes back because saving failed', async () => {
  const { calls, handler } = manual()
  const { user } = setup({ onCardMove: handler })
  act(() => card('a').focus())
  await user.keyboard(' {ArrowRight} ')
  await act(async () => calls[0]!.reject(new Error('offline')))
  expect(shown()).toEqual(['a b c', 'd', ''])
  expect(card('a')).toHaveFocus()
})

test('the board does not take the focus from where the user went', async () => {
  const { calls, handler } = manual()
  const { user } = setup({ onCardMove: handler })
  act(() => card('a').focus())
  await user.keyboard('{ArrowUp} {ArrowRight} ')
  const done = screen.getByRole('region', { name: 'Done' })
  await user.click(within(done).getByRole('button', { name: /Add card/ }))
  await act(async () => calls[0]!.reject(new Error('offline')))
  await user.keyboard('New card{Enter}')
  const input = screen.getByRole('textbox', { name: 'New card in Done' })
  expect(input).toHaveFocus()
  await user.keyboard('{Escape}')
  expect(within(done).getByRole('button', { name: /Add card/ })).toHaveFocus()
})

test('the editor sends only what was edited and does not undo a change that came in meanwhile', async () => {
  const { user, onCardUpdate, rerender } = setup()
  act(() => card('a').focus())
  await user.keyboard('{Enter}')
  const title = screen.getByRole('textbox', { name: 'Title' })
  rerender({ cards: cards().map((each) => (each.id === 'a' ? { ...each, priority: 'urgent' } : each)) })
  await user.clear(title)
  await user.type(title, 'Card one')
  await user.click(screen.getByRole('button', { name: 'Save' }))
  expect(onCardUpdate).toHaveBeenCalledExactlyOnceWith('a', { title: 'Card one' })
  expect(card('a')).toHaveTextContent('Card one')
  expect(card('a')).toHaveTextContent('Urgent')
  expect(card('a')).toHaveFocus()
})

test('clearing a field is a change, saving without a change is not', async () => {
  const { user, onCardUpdate } = setup({ cards: cards().map((each) => ({ ...each, description: 'text', dueDate: '2030-01-02' })) })
  await user.click(card('a'))
  await user.click(screen.getByRole('button', { name: 'Save' }))
  expect(onCardUpdate).not.toHaveBeenCalled()
  await user.click(card('a'))
  await user.clear(screen.getByRole('textbox', { name: 'Description' }))
  await user.click(screen.getByRole('button', { name: 'Save' }))
  expect(onCardUpdate).toHaveBeenCalledExactlyOnceWith('a', { description: undefined })
})

test('values that the editor cannot show are left alone', async () => {
  const former = { id: 'eva', name: 'Eva' }
  const { user, onCardUpdate } = setup({
    people: [{ id: 'ana', name: 'Ana' }],
    cards: cards().map((each) => ({ ...each, assignee: former, dueDate: '31/05/2030', description: 'one\r\ntwo' })),
  })
  await user.click(card('a'))
  expect(screen.getByRole('combobox', { name: 'Assignee' })).toHaveDisplayValue('Eva')
  await user.type(screen.getByRole('textbox', { name: 'Title' }), '!')
  await user.click(screen.getByRole('button', { name: 'Save' }))
  expect(onCardUpdate).toHaveBeenCalledExactlyOnceWith('a', { title: 'Card a!' })
})

test('a choice stays when the card it came from disappears', async () => {
  const all = cards().map((each) => (each.id === 'b' ? { ...each, assignee: { id: 'ben', name: 'Ben' } } : each))
  const { user, onCardUpdate, rerender } = setup({ cards: all })
  await user.click(card('a'))
  await user.selectOptions(screen.getByRole('combobox', { name: 'Assignee' }), 'Ben')
  rerender({ cards: all.filter((each) => each.id !== 'b') })
  await user.click(screen.getByRole('button', { name: 'Save' }))
  expect(onCardUpdate).toHaveBeenCalledExactlyOnceWith('a', { assignee: { id: 'ben', name: 'Ben' }, assigneeId: 'ben' })
})

test('the form that filled a lane leaves the focus on the message in its place', async () => {
  const { user } = setup({ wipMode: 'enforce' })
  const doing = screen.getByRole('region', { name: 'Doing' })
  await user.click(within(doing).getByRole('button', { name: /Add card/ }))
  await user.keyboard('New card{Enter}')
  expect(within(doing).getByText('Doing is full (limit 2).')).toHaveFocus()
})

test('a card that was left with a click on the page does not get the focus back', async () => {
  const { user, rerender } = setup()
  act(() => card('a').focus())
  await user.click(document.body)
  rerender({ cards: cards().slice(0, 3) })
  expect(document.body).toHaveFocus()
})

test('labels and assignee are saved as chosen', async () => {
  const [red, blue] = [{ id: 'r', name: 'Red', color: 'red' }, { id: 'b', name: 'Blue', color: 'blue' }]
  const ana = { id: 'ana', name: 'Ana' }
  const { user, onCardUpdate } = setup({ people: [ana], labels: [blue], cards: cards().map((each) => ({ ...each, labels: [red] })) })
  await user.click(card('a'))
  await user.click(screen.getByRole('checkbox', { name: 'Blue' }))
  await user.selectOptions(screen.getByRole('combobox', { name: 'Assignee' }), 'Ana')
  await user.click(screen.getByRole('button', { name: 'Save' }))
  expect(onCardUpdate).toHaveBeenCalledExactlyOnceWith('a', { labels: [blue, red], assignee: ana, assigneeId: 'ana' })
})

test('deleting moves the focus to the next card', async () => {
  const { user, onCardDelete } = setup()
  await user.click(card('b'))
  await user.click(screen.getByRole('button', { name: 'Delete' }))
  expect(onCardDelete).toHaveBeenCalledExactlyOnceWith('b')
  expect(shown()).toEqual(['a c', 'd', ''])
  expect(card('c')).toHaveFocus()
})

test('a new card is locked until the backend has given it an id', async () => {
  const { calls, handler } = manual<Card>()
  const { user } = setup({ onCardCreate: handler })
  const done = screen.getByRole('region', { name: 'Done' })
  await user.click(within(done).getByRole('button', { name: /Add card/ }))
  await user.keyboard('New card{Enter}')
  const locked = within(done).getByRole('button', { name: /^New card/ })
  expect(locked).toHaveAttribute('aria-disabled', 'true')
  await user.click(locked)
  expect(screen.queryByRole('dialog')).toBeNull()
  act(() => locked.focus())
  await user.keyboard(' {ArrowLeft}')
  expect(within(done).getByRole('button', { name: /^New card/ })).toBe(locked)
  await act(async () => calls[0]!.resolve({ id: '9', laneId: 'done', title: 'New card', order: 0 }))
  expect(card('9')).not.toHaveAttribute('aria-disabled')
})

test('a parent that builds its arrays on every render does not undo a move', async () => {
  const { user, rerender } = setup()
  act(() => card('a').focus())
  await user.keyboard(' {ArrowRight} ')
  rerender({ cards: cards() })
  expect(shown()).toEqual(['b c', 'a d', ''])
  rerender({ cards: cards().slice(1) })
  expect(shown()).toEqual(['b c', 'd', ''])
})

test('the handlers of the latest render are used', async () => {
  const { user, rerender, onCardMove } = setup()
  const newer = vi.fn(async () => {})
  rerender({ onCardMove: newer })
  act(() => card('a').focus())
  await user.keyboard(' {ArrowRight} ')
  expect(newer).toHaveBeenCalledOnce()
  expect(onCardMove).not.toHaveBeenCalled()
})

test('without handlers the board is read-only', async () => {
  const { user } = setup({ onCardMove: undefined, onCardCreate: undefined, onCardUpdate: undefined, onCardDelete: undefined })
  expect(screen.queryByRole('button', { name: /Add card/ })).toBeNull()
  act(() => card('a').focus())
  await user.keyboard(' {ArrowRight}')
  expect(shown()).toEqual(['a b c', 'd', ''])
})

test('the number of cards is said in words', () => {
  setup({ lanes: lanes.map((lane) => ({ ...lane, wipLimit: lane.id === 'todo' ? 2 : null })) })
  expect(screen.getByRole('region', { name: 'To Do' })).toHaveTextContent('3 of at most 2, over the limit')
  expect(screen.getByRole('region', { name: 'Doing' })).toHaveTextContent(/1 card(?!s)/)
})

test('two boards on one page have separate state and separate ids', async () => {
  const Count = () => <output>{useBoardStore((board) => board.cards.length)}</output>
  render(
    <>
      <KanbanBoard lanes={lanes} cards={cards()}><Count /></KanbanBoard>
      <KanbanBoard lanes={lanes} cards={cards().slice(1)}><Count /></KanbanBoard>
    </>,
  )
  expect(screen.getAllByRole('status').map((output) => output.textContent)).toEqual(['4', '3'])
  const ids = [...document.querySelectorAll('[id]')].map((element) => element.id)
  expect(new Set(ids).size).toBe(ids.length)
})

test('the board renders on a server', () => {
  expect(renderToString(<KanbanBoard lanes={lanes} cards={cards()} />)).toContain('Card d')
})
