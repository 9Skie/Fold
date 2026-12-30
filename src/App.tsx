import { useRef, useState, type CSSProperties } from 'react'
import { PanelLeft, Search as SearchIcon } from 'lucide-react'
import { INBOX, type Data } from './model'
import { ApiContext, defaults } from './api'
import { pullEdge } from './drag'
import { arrive, capture, linger } from './motion'
import { useWorkspace } from './useWorkspace'
import { Rename, Share, Toast } from './ui'
import { Sidebar } from './Sidebar'
import { Board, SimpleList } from './Board'
import { Completed, Today, Trash } from './Pages'
import { Panel } from './Panel'
import { PanelTrack } from './PanelTrack'
import { Backups } from './Backups'
import { ShortcutSettings } from './ShortcutSettings'
import { SelectionBar } from './SelectionBar'
import { useCommands } from './useCommands'
import { displayKey } from './shortcuts'
import { explain, tr } from './language'
import { ViewSwitch, views } from './ViewSwitch'
import { Gantt } from './Gantt'
import { Radial } from './Radial'
import { Calendar } from './Calendar'
import { QuickAdd, Search } from './Search'
import { Settings } from './Settings'
import { Walkthrough } from './Walkthrough'

type Overlay = 'search' | 'add' | 'settings' | 'shortcuts' | 'walkthrough' | 'backups' | null

export function App({ initial }: { initial: Data | null }) {
  const [overlay, setOverlay] = useState<Overlay>(null)
  const [newList, setNewList] = useState(false)
  const app = useRef<HTMLDivElement>(null)
  const close = () => setOverlay(null)
  const {
    api, store, error, prefs, pref, setKeys, setToday, finish, location, header, panel,
    toast, canUndo, undo, exportCopy, restore, addList, empty,
  } = useWorkspace(initial, close)
  const { keys, selection, data, selected } = api
  const { here, list, view, sections, tasks, go, show, custom } = location
  const { bar, title, retitling, setRetitling } = header
  const { wide, setWide } = panel

  useCommands(store, keys, setToday, finish, (name) => {
    if (overlay) return
    if (name === 'escape') {
      if (wide) setWide(false)
      else api.open(null)
      return
    }
    if (name === 'undo' || name === 'redo') return undo(name === 'redo')
    if (name === 'duplicate') return void selection.duplicate()
    if (name === 'selectAll') return selection.selectAll()
    if (name === 'export') return void exportCopy()
    if (name === 'backups') setOverlay('backups')
    if (name === 'sidebar') pref({ sidebar: !prefs.sidebar })
    if (name === 'search') setOverlay('search')
    if (name === 'settings') setOverlay('settings')
    if (name === 'new') setOverlay('add')
    if (name === 'newList') {
      pref({ sidebar: true })
      setNewList(true)
    }
    const view = views.find((v) => v.id === name)
    if (view && custom) show(view.id)
  })

  const notice = toast && (
    <Toast>
      <span key={toast.key}>{toast.text}</span>
      {canUndo && (
        <button className="btn" onClick={() => {
          if (store.snapshot().revision === toast.undo) undo()
        }}>{tr('Undo')}</button>
      )}
    </Toast>
  )
  return (
    <ApiContext value={api}>
      <div className="app" ref={app} data-sidebar={prefs.sidebar ? 'open' : 'closed'} style={{ '--side-w': prefs.side + 'px' } as CSSProperties}>
        <div className="side-track" inert={!prefs.sidebar}>
          <Sidebar
            page={here}
            go={go}
            prefs={prefs}
            naming={newList}
            setNaming={setNewList}
            settings={() => setOverlay((now) => (now === 'settings' ? null : 'settings'))}
            createList={addList}
          />
        </div>
        <div className="workspace">
          <header className="topbar">
            {/* First on the page, so its buttons are still in place when they start to fade. */}
            <div className="slot" ref={bar} style={{ order: here === 'calendar' ? 0 : 2 }} />
            {here !== 'calendar' && (retitling && custom ? (
              <Rename value={title} label={tr('List name')} save={(name) => api.retitle(here, name)} close={() => setRetitling(false)} />
            ) : (
              <h1 title={custom ? tr('Double-click to rename') : undefined} onDoubleClick={custom ? () => setRetitling(true) : undefined}>{title}</h1>
            ))}
            {custom && <Share percent={api.groups.get(here)?.percent} />}
            <div className="space" style={{ order: 1 }} />
            {view && (
              <div style={{ order: 3 }}>
                <ViewSwitch value={view} change={show} />
              </div>
            )}
          </header>
          {error && (
            <div className="alert" role="alert">
              <span>{tr('Couldn’t save. {why}', { why: explain(error) })}</span>
              <button className="btn" onClick={store.flush}>{tr('Try again')}</button>
              <button className="btn" onClick={exportCopy}>{tr('Export a copy')}</button>
            </div>
          )}
          <div className="stage" ref={linger}>
            <main
              {...selection.gestures}
              onContextMenu={location.showInList}
              className="view"
              key={store.epoch + ':' + here + ':' + (view ?? '')}
              ref={arrive}
            >
              {view === 'kanban' && <Board listId={here} sections={sections} tasks={tasks} reveal={location.reveal} />}
              {view === 'gantt' && <Gantt listId={here} sections={sections} tasks={tasks} prefs={prefs} pref={pref} />}
              {view === 'radial' && <Radial list={list!} sections={sections} tasks={tasks} />}
              {here === INBOX && <SimpleList section={sections[0]} tasks={tasks} />}
              {here === 'today' && <Today />}
              {here === 'calendar' && <Calendar />}
              {here === 'completed' && <Completed />}
              {here === 'trash' && <Trash empty={empty} />}
            </main>
            <PanelTrack key={store.epoch} id={selected} wide={wide} width={prefs.panel} resize={(panel) => pref({ panel })}>
              {(id) => <Panel key={id} id={id} wide={wide} setWide={setWide} />}
            </PanelTrack>
          </div>
        </div>
        {/* These two come after the top bar on purpose. The bar moves the window, and where areas overlap the last one wins. */}
        <div
          className="side-edge"
          title={tr('Drag to resize')}
          onPointerDown={(e) => pullEdge(e, {
            from: app.current!.querySelector<HTMLElement>('.side-track')!.offsetWidth,
            min: 180,
            max: Math.min(400, innerWidth - 620),
            apply: (width) => app.current!.style.setProperty('--side-w', width + 'px'),
            keep: (side) => pref({ side }),
          })}
          onDoubleClick={() => pref({ side: defaults.side })}
        />
        <div className="window-tools">
          <button
            className="icon"
            title={tr('Sidebar') + '  ' + displayKey(keys.sidebar)}
            aria-label={tr(prefs.sidebar ? 'Hide sidebar' : 'Show sidebar')}
            aria-expanded={prefs.sidebar}
            onClick={() => pref({ sidebar: !prefs.sidebar })}
          >
            <PanelLeft size={17} strokeWidth={1.75} />
          </button>
          <button className="icon" title={tr('Search') + '  ' + displayKey(keys.search)} aria-label={tr('Search')} onClick={() => setOverlay('search')}>
            <SearchIcon size={16} strokeWidth={1.9} />
          </button>
        </div>
        {selection.ids.size > 0 && <SelectionBar />}
        {notice}
        {overlay === 'search' && (
          <Search
            close={close}
            pick={(id) => {
              const t = api.taskById.get(id)
              if (!t) return go(id)
              go(t.doneAt ? 'completed' : api.place(t.sectionId).list.id)
              api.open(id)
            }}
          />
        )}
        {overlay === 'add' && (
          <QuickAdd section={custom && sections[0] ? sections[0] : data.sections.find((s) => s.id === INBOX)!} close={close} />
        )}
        {overlay === 'shortcuts' && <ShortcutSettings keys={keys} change={setKeys} close={close} />}
        {overlay === 'walkthrough' && <Walkthrough close={close} />}
        {overlay === 'backups' && <Backups close={close} restore={restore} />}
        {overlay === 'settings' && (
          <Settings
            shortcuts={() => setOverlay('shortcuts')}
            walkthrough={() => setOverlay('walkthrough')}
            backups={() => setOverlay('backups')}
            exportCopy={() => { setOverlay(null); void exportCopy() }}
            anchor={document.querySelector(prefs.sidebar ? '#settings' : '.window-tools')!}
            prefs={prefs}
            pref={(patch) => {
              // Another language changes the whole window at once.
              if (!patch.language) capture()
              pref(patch)
            }}
            close={close}
          />
        )}
      </div>
    </ApiContext>
  )
}
