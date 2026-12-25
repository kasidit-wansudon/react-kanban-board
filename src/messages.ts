/** Every text the board shows or announces. Pass a partial object as `messages` to translate it. */
export const defaultMessages = {
  instructions:
    'Press Enter to open the card. Press Space to pick it up, the arrow keys to move it, Space to drop it and Escape to cancel. While nothing is picked up, the arrow keys go from card to card.',
  lifted: (card: string, lane: string, position: number, total: number) =>
    `Picked up ${card}. ${lane}, position ${position} of ${total}.`,
  over: (card: string, lane: string, position: number, total: number, blocked: boolean) =>
    `${card}: ${lane}, position ${position} of ${total}.${blocked ? ' This lane is full, the card cannot be dropped here.' : ''}`,
  dropped: (card: string, lane: string, position: number) => `Dropped ${card} in ${lane}, position ${position}.`,
  cancelled: (card: string) => `Cancelled. ${card} is back where it was.`,
  laneFull: (lane: string, limit: number) => `${lane} is full (limit ${limit}).`,
  failed: { move: 'was not moved', create: 'was not added', update: 'was not changed', delete: 'was not deleted' },
  cardFailed: (card: string, what: string, reason: string) => `"${card}" ${what}: ${reason}`,
  retry: 'Try again',
  dismiss: 'Dismiss',
  saving: 'Saving',
  collapse: (lane: string) => `Collapse ${lane}`,
  expand: (lane: string) => `Expand ${lane}`,
  cardCount: (count: number, limit: number | null) =>
    limit === null ? `${count} ${count === 1 ? 'card' : 'cards'}` : `${count} of at most ${limit}`,
  overLimit: 'over the limit',
  emptyLane: 'No cards',
  addCard: 'Add card',
  addCardTo: (lane: string) => `New card in ${lane}`,
  editCard: 'Edit card',
  title: 'Title',
  description: 'Description',
  assignee: 'Assignee',
  label: 'Label',
  labels: 'Labels',
  due: 'Due',
  priority: 'Priority',
  priorities: { low: 'Low', medium: 'Medium', high: 'High', urgent: 'Urgent' },
  none: 'None',
  any: 'Any',
  overdue: 'Overdue',
  dueWeek: 'Next 7 days',
  noDueDate: 'No due date',
  filter: 'Filter',
  clearFilter: 'Clear filter',
  save: 'Save',
  cancel: 'Cancel',
  delete: 'Delete',
}

export type Messages = typeof defaultMessages
