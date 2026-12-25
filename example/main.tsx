import { StrictMode, useEffect, useMemo, useRef, useState } from 'react'
import { createRoot } from 'react-dom/client'
import { FilterBar, KanbanBoard, restHandlers, useBoardStore, type Card, type Lane } from '../src/index.ts'
import '../src/styles.css'

function App() {
  const [board, setBoard] = useState<{ lanes: Lane[]; cards: Card[] }>()
  const [enforce, setEnforce] = useState(true)
  const [broken, setBroken] = useState(false)
  const header = useRef<Record<string, string>>({})
  header.current = broken ? { 'x-fail': '1' } : {}
  const handlers = useMemo(() => restHandlers('/api', { headers: () => header.current }), [])

  useEffect(() => {
    void fetch('/api/board').then(async (response) => setBoard(await response.json()))
  }, [])

  if (!board) return <p>Loading</p>
  return (
    <>
      <h1>Shop renovation</h1>
      <KanbanBoard {...board} {...handlers} wipMode={enforce ? 'enforce' : 'warn'}>
        <div className="controls">
          <label>
            <input type="checkbox" checked={enforce} onChange={(event) => setEnforce(event.target.checked)} />
            Enforce the limits
          </label>
          <label>
            <input type="checkbox" checked={broken} onChange={(event) => setBroken(event.target.checked)} />
            Let the server refuse every change
          </label>
          <SaveState />
        </div>
        <FilterBar />
      </KanbanBoard>
    </>
  )
}

function SaveState() {
  const waiting = useBoardStore((board) => board.saving.size)
  return <output>{waiting ? `Saving ${waiting}` : 'All changes saved'}</output>
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
)
