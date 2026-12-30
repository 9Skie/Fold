import { useState } from 'react'
import { createPortal } from 'react-dom'
import { ChevronLeft, ChevronRight, Ellipsis } from 'lucide-react'
import { useApi } from './api'
import { previousPage } from './cardNavigation'
import { tr } from './language'
import { Popover } from './ui'

/** Back retraces one five-level view. The names jump to an exact ancestor. */
export function CardPath({ path, go }: { path: string[]; go: (id: string, focus?: string) => void }) {
  const { taskById } = useApi()
  const [menu, setMenu] = useState<HTMLButtonElement | null>(null)
  const parents = path.slice(0, -1)
  const back = previousPage(path)
  const title = (id: string) => taskById.get(id)!.title || tr('Untitled')
  const crumb = (id: string) => (
    <button className="crumb" title={title(id)} onClick={() => go(id)}>{title(id)}</button>
  )
  return (
    <nav className="card-path" aria-label={tr('Parent tasks')} onClick={(e) => e.stopPropagation()}>
      <button className="path-back" title={tr('Back to {title}', { title: title(back) })} aria-label={tr('Back to {title}', { title: title(back) })}
        onClick={() => go(back, path.at(-1))}><ChevronLeft size={16} /></button>
      {crumb(parents[0])}
      {parents.length > 2 && <>
        <ChevronRight size={11} />
        {parents.length === 3 ? crumb(parents[1]) : (
          <button className="path-more" aria-label={tr('Show hidden parents')} aria-haspopup="dialog" aria-expanded={!!menu}
            title={tr('Show hidden parents')} onClick={(e) => setMenu(menu ? null : e.currentTarget)}>
            <Ellipsis size={15} />
          </button>
        )}
      </>}
      {parents.length > 1 && <><ChevronRight size={11} />{crumb(parents.at(-1)!)}</>}
      {menu && createPortal(
        <Popover anchor={menu} close={() => { setMenu(null); menu.focus({ preventScroll: true }) }}
          label={tr('Hidden parents')} className="menu path-menu">
          {parents.slice(1, -1).map((id) => (
            <button key={id} className="menu-item" title={title(id)} onClick={() => go(id)}>
              <span>{title(id)}</span>
            </button>
          ))}
        </Popover>, document.body,
      )}
    </nav>
  )
}
