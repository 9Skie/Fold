import { displayKey } from './shortcuts'
import { useLayoutEffect, useRef, useState } from 'react'
import { CalendarDays, ChevronRight, Copy, Flag, Link2, Maximize2, Minimize2, Plus, Trash2, X } from 'lucide-react'
import type { TaskMap, Priority, Task } from './model'
import { Dependencies } from './TaskDependencies'
import { useApi } from './api'
import { tr, type Label } from './language'
import { GroupPanel } from './GroupPanel'
import { shortRange } from './dates'
import { Chip, Finished, Progress, Title } from './PanelFields'
import { DatePicker } from './DatePicker'
import { Note, holdPlace, type NoteHandle } from './Note'
import { Adder, Check, Popover } from './ui'
import './panel.css'

function ancestors(tasks: TaskMap, task: Task) {
  const path: Task[] = []
  let parent = task.parentId
  while (parent) {
    const ancestor = tasks.get(parent)!
    path.push(ancestor)
    parent = ancestor.parentId
  }
  return path.reverse()
}

type ChipName = 'date' | 'priority' | 'deps'
const levels: { value: Priority; label: Label }[] = [
  { value: 3, label: 'High' },
  { value: 2, label: 'Medium' },
  { value: 1, label: 'Low' },
  { value: 0, label: 'None' },
]

function TaskPanel({ task, wide, setWide }: { task: Task; wide: boolean; setWide: (wide: boolean) => void }) {
  const api = useApi()
  const [open, setOpen] = useState<{ chip: ChipName; anchor: HTMLElement } | null>(null)
  const [dropping, setDropping] = useState(false)
  const note = useRef<NoteHandle>(null)
  const panel = useRef<HTMLElement>(null)
  const kids = api.data.tasks.filter((t) => t.parentId === task.id)
  const active = kids.filter((t) => !t.doneAt && !t.deletedAt)
  const deps = task.dependsOn.filter((id) => !api.taskById.get(id)?.deletedAt).length
  const close = () => setOpen(null)
  // The same task can be on the board, so everything in here moves under its own name.
  const flip = (name: string) => `panel-${task.id}-${name}`
  const release = useRef<() => void>(null)
  useLayoutEffect(() => {
    release.current?.()
    // Runs before the panel around it gets its new width.
    return () => { release.current = holdPlace(panel.current!) }
  }, [wide])
  const chip = (name: ChipName) => ({
    'aria-expanded': open?.chip === name,
    onClick: (e: React.MouseEvent<HTMLElement>) => setOpen(open?.chip === name ? null : { chip: name, anchor: e.currentTarget }),
  })
  return (
    <aside
      ref={panel}
      className={'panel' + (dropping ? ' dropping' : '')}
      data-drop={tr('Drop to add to the note')}
      aria-label={tr('Task')}
      onDragOver={(e) => {
        if (!e.dataTransfer.types.includes('Files')) return
        e.preventDefault()
        e.dataTransfer.dropEffect = 'copy'
        setDropping(true)
      }}
      onDragLeave={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setDropping(false)
      }}
      onDropCapture={(e) => {
        setDropping(false)
        if (!e.dataTransfer.files.length) return
        e.preventDefault()
        e.stopPropagation()
        void note.current?.attach([...e.dataTransfer.files], { x: e.clientX, y: e.clientY })
      }}
      onPasteCapture={(e) => {
        if (!e.clipboardData.files.length) return
        e.preventDefault()
        e.stopPropagation()
        void note.current?.attach([...e.clipboardData.files])
      }}
    >
      <header className="panel-bar">
        <nav className="crumbs" aria-label={tr('Where this task is')}>
          <span className="location">{api.place(task.sectionId).name}</span>
          {ancestors(api.taskById, task).map((p) => (
            <span key={p.id}>
              <ChevronRight size={12} />
              <button title={p.title} onClick={() => api.open(p.id)}>{p.title}</button>
            </span>
          ))}
        </nav>
        <button className="icon" title={tr(wide ? 'Shrink' : 'Expand')} aria-label={tr(wide ? 'Shrink' : 'Expand')} onClick={() => setWide(!wide)}>
          {wide ? <Minimize2 size={15} /> : <Maximize2 size={15} />}
        </button>
        <button className="icon" title={tr('Duplicate') + '  ' + displayKey(api.keys.duplicate)} aria-label={tr('Duplicate task')}
          disabled={api.selection.copying} onClick={() => void api.selection.duplicate(task.id)}>
          <Copy size={15} />
        </button>
        <button className="icon" title={tr('Delete')} aria-label={tr('Delete task')} onClick={() => api.trash(task.id)}>
          <Trash2 size={15} />
        </button>
        <button className="icon" title={tr('Close') + '  Esc'} aria-label={tr('Close')} onClick={() => api.open(null)}>
          <X size={17} />
        </button>
      </header>
      <div className="panel-scroll">
        <div className="panel-doc">
          <div className="panel-title">
            <Check on={!!task.doneAt !== api.leaving.has(task.id)} priority={task.priority} label={task.title} toggle={() => api.toggle(task.id)} />
            <Title id={task.id} value={task.title} change={(title) => api.update(task.id, { title })} />
          </div>
          <Progress
            value={task.progress}
            change={active.length || task.doneAt ? undefined : (progress) => api.update(task.id, { progress })}
          />
          <div className="chips">
            <Chip
              id={flip('date')}
              set={!!task.date}
              icon={<CalendarDays size={14} />}
              label={shortRange(task, api.today) || tr('Date')}
              {...chip('date')}
            />
            <Chip
              id={flip('priority')}
              set={!!task.priority}
              icon={
                <Flag
                  size={14}
                  fill={task.priority ? 'currentColor' : 'none'}
                  style={{ color: task.priority ? `var(--p${task.priority})` : undefined }}
                />
              }
              label={tr(task.priority ? levels.find((l) => l.value === task.priority)!.label : 'Priority')}
              {...chip('priority')}
            />
            <Chip
              id={flip('deps')}
              set={!!deps}
              icon={<Link2 size={14} />}
              label={deps ? tr(deps === 1 ? '1 dependency' : '{n} dependencies', { n: deps }) : tr('Dependencies')}
              {...chip('deps')}
            />
          </div>
          <div className="subs">
            {active.map((t) => (
              <div key={t.id} className="sub" data-flip={'panel-' + t.id}>
                <Check on={api.leaving.has(t.id)} priority={t.priority} label={t.title} toggle={() => api.toggle(t.id)} />
                <button className="name" onClick={() => api.open(t.id)}>{t.title}</button>
              </div>
            ))}
            {!task.doneAt && (
              <div data-flip={flip('add')}>
                <Adder
                  className="sub add"
                  icon={<Plus size={16} strokeWidth={1.8} />}
                  placeholder={tr('Add subtask')}
                  add={(text) => api.addTask(task.sectionId, text, { parentId: task.id })}
                />
              </div>
            )}
            <Finished id={task.id} tasks={kids} retired={task.retired} />
          </div>
          <Note ref={note} task={task} flip={flip('note')} />
        </div>
      </div>
      {open?.chip === 'date' && (
        <Popover anchor={open.anchor} close={close} label={tr('Date')}><DatePicker task={task} /></Popover>
      )}
      {open?.chip === 'priority' && (
        <Popover anchor={open.anchor} close={close} label={tr('Priority')} className="menu narrow">
          {levels.map((l) => (
            <button
              key={l.value}
              className="menu-item"
              onClick={() => {
                api.update(task.id, { priority: l.value })
                close()
              }}
            >
              <Flag size={14} fill={l.value ? 'currentColor' : 'none'} style={{ color: l.value ? `var(--p${l.value})` : undefined }} />
              {tr(l.label)}
              {task.priority === l.value && <span className="end">✓</span>}
            </button>
          ))}
        </Popover>
      )}
      {open?.chip === 'deps' && (
        <Popover anchor={open.anchor} close={close} label={tr('Dependencies')}><Dependencies task={task} /></Popover>
      )}
    </aside>
  )
}

export function Panel({ id, wide, setWide }: { id: string; wide: boolean; setWide: (wide: boolean) => void }) {
  const task = useApi().taskById.get(id)
  return task ? <TaskPanel task={task} wide={wide} setWide={setWide} /> : <GroupPanel id={id} />
}
