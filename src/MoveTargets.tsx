import { useApi } from './api'
import { tr } from './language'
import { INBOX } from './model'

/** The selection bar can move tasks to a specific column. */
export function MoveTargets({ move }: { move: (sectionId: string) => void }) {
  const { lists, sections } = useApi().data
  return (
    <div className="places">
      {lists.filter((l) => !l.deletedAt).map((l) => {
        const columns = sections.filter((s) => s.listId === l.id && !s.deletedAt)
        if (!columns.length) return null
        return (
          <div key={l.id}>
            {l.id !== INBOX && <div className="places-list">{l.title}</div>}
            {columns.map((s) => (
              <button key={s.id} className="menu-item" onClick={() => move(s.id)}>
                {l.id === INBOX ? tr('Inbox') : s.title}
              </button>
            ))}
          </div>
        )
      })}
    </div>
  )
}
