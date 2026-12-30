import { actionFor } from './shortcuts'
import { useEffect, useImperativeHandle, useLayoutEffect, useRef, useSyncExternalStore, type Ref } from 'react'
import { EditorState, Prec, Transaction } from '@codemirror/state'
import { EditorView, drawSelection, keymap, placeholder } from '@codemirror/view'
import { defaultKeymap, history, historyKeymap, indentLess, indentMore, redo, undo } from '@codemirror/commands'
import { indentUnit, syntaxTree } from '@codemirror/language'
import type { Task } from './model'
import { useApi } from './api'
import { explain, locale, tr } from './language'
import { filesChanged, liveMarkdown, noteLanguage } from './live-markdown'
import { attachmentUrl, formatSelection } from './note-text'
import { attachFiles } from './note-files'
import 'katex/dist/katex.min.css'
import './note.css'

export interface NoteHandle {
  attach: (files: File[], at?: { x: number; y: number }) => Promise<void>
}

function format(view: EditorView, mark: '**' | '_' | '`' | 'link', url?: string) {
  const { from, to } = view.state.selection.main
  const next = formatSelection(view.state.doc.toString(), from, to, mark, url)
  view.dispatch({
    changes: { from: 0, to: view.state.doc.length, insert: next.body },
    selection: { anchor: next.start, head: next.end },
    userEvent: 'input',
  })
  return true
}

/** Tab nests a list item. Anywhere else it's just a little space. */
function tab(view: EditorView) {
  for (let n = syntaxTree(view.state).resolveInner(view.state.selection.main.head, -1); n.parent; n = n.parent) {
    if (n.name === 'ListItem' || n.name === 'FencedCode') return indentMore(view)
  }
  view.dispatch(view.state.replaceSelection('  '))
  return true
}

/** Undo from the menu bar, while the cursor is in a note. Anywhere else it belongs to the whole app. */
export function noteHistory(back: boolean) {
  const note = document.activeElement?.closest<HTMLElement>('.cm-content')
  const view = note && EditorView.findFromDOM(note)
  if (view) (back ? undo : redo)(view)
  return !!view
}

/**
 * A new width wraps the text anew. Call this before the change, and what it
 * returns right after: the first line in sight is still the first line in sight.
 */
export function holdPlace(panel: HTMLElement) {
  const note = [...panel.querySelectorAll<HTMLElement>('.cm-content')].at(-1)
  const view = note && EditorView.findFromDOM(note)
  const page = note?.closest('.panel-scroll')
  const top = page?.getBoundingClientRect().top ?? 0
  const seen = view ? top - view.documentTop : 0
  if (!view || !page || seen <= 0) return () => {}
  const line = view.lineBlockAtHeight(seen)
  const part = (seen - line.top) / line.height
  return () => {
    // The editor only guesses the height of lines it hasn't drawn. Going there draws them, so it takes a few looks.
    for (let i = 0; i < 3; i++) {
      view.requestMeasure()
      view.coordsAtPos(line.from)
      const now = view.lineBlockAt(line.from)
      page.scrollTop += view.documentTop + now.top + part * now.height - top
    }
  }
}

/** One writing surface. Markdown renders as you type and shows its marks only where the cursor is. */
export function Note({ task, flip, ref }: { task: Task; flip: string; ref: Ref<NoteHandle> }) {
  const api = useApi()
  const host = useRef<HTMLDivElement>(null)
  const editor = useRef<EditorView | null>(null)
  const latest = useRef(api)
  const syncing = useRef(false)
  const { id } = task
  const { body, attachments } = useSyncExternalStore(api.live.subscribe, () => api.live.task(id)) ?? task
  const renderedFiles = useRef(attachments)
  useLayoutEffect(() => { latest.current = api })

  useLayoutEffect(() => {
    const view = new EditorView({
      parent: host.current!,
      state: EditorState.create({
        doc: body,
        extensions: [
          EditorView.contentAttributes.of({ 'aria-label': tr('Notes'), spellcheck: 'true' }),
          EditorView.lineWrapping,
          drawSelection({ cursorBlinkRate: 1100 }),
          placeholder(tr('Write here. Markdown works, and you can drop in images and files.')),
          history(),
          indentUnit.of('    '),
          noteLanguage,
          liveMarkdown(attachments, (file) => {
            window.fold?.openFile(file.id).catch((e: Error) => latest.current.say(explain(e)))
          }),
          // The editor has its own use for some of these keys, like deleting the line.
          Prec.highest(EditorView.domEventHandlers({
            keydown(e, v) {
              if (e.isComposing) return false
              const action = actionFor(latest.current.keys, e, 'Notes')
              if (action === 'bold') return format(v, '**')
              if (action === 'italic') return format(v, '_')
              if (action === 'code') return format(v, '`')
              if (action === 'link') return format(v, 'link')
              return false
            },
          })),
          keymap.of([
            {
              key: 'Escape',
              run: (v) => {
                v.contentDOM.blur()
                return true
              },
              stopPropagation: true,
            },
            { key: 'Tab', run: tab, shift: indentLess },
            ...historyKeymap,
            ...defaultKeymap,
          ]),
          EditorView.domEventHandlers({
            // Pasting a link over selected words turns the words into the link.
            paste(e, v) {
              const text = e.clipboardData?.getData('text/plain').trim() ?? ''
              if (v.state.selection.main.empty || !/^https?:\/\/\S+$/i.test(text)) return false
              e.preventDefault()
              return format(v, 'link', text)
            },
          }),
          EditorView.updateListener.of((u) => {
            if (u.docChanged && !syncing.current) latest.current.update(id, { body: u.state.doc.toString() })
          }),
        ],
      }),
    })
    renderedFiles.current = attachments
    editor.current = view
    return () => {
      editor.current = null
      view.destroy()
    }
  }, [id, locale()])

  // Undo from outside the editor, or a new file, arrives as a changed task.
  useLayoutEffect(() => {
    const view = editor.current!
    const changed = view.state.doc.toString() !== body
    if (!changed && renderedFiles.current === attachments) return
    syncing.current = true
    try {
      view.dispatch({
        changes: changed ? { from: 0, to: view.state.doc.length, insert: body } : undefined,
        effects: filesChanged.of(attachments),
        annotations: Transaction.addToHistory.of(false),
      })
      renderedFiles.current = attachments
    } finally {
      syncing.current = false
    }
  }, [body, attachments])

  const epoch = api.live.epoch
  // Forget files whose link was deleted from the note. Undo still brings both back.
  useEffect(() => () => {
    const { live, edit } = latest.current
    if (live.epoch !== epoch) return
    const now = live.task(id)
    if (!now || now.deletedAt || now.attachments.every((a) => now.body.includes(attachmentUrl(a)))) return
    edit((d) => {
      const t = d.tasks.find((t) => t.id === id)!
      t.attachments = t.attachments.filter((a) => t.body.includes(attachmentUrl(a)))
    }, id + 'body')
  }, [id, epoch])

  useImperativeHandle(ref, () => ({
    async attach(list, at) {
      const view = editor.current
      if (!view) return
      const focused = document.activeElement
      let pos = view.hasFocus ? view.state.selection.main.head : view.state.doc.length
      if (at) pos = view.posAtCoords(at) ?? pos
      try {
        await attachFiles(api, id, body, pos, list, ({ from, insert, text }) => {
          if (editor.current !== view || view.state.doc.toString() !== text) return
          // Keep CodeMirror's local undo and caret without stealing another panel's focus.
          const active = !view.dom.closest('[inert]') && latest.current.selected === id &&
            (view.hasFocus || focused === document.activeElement)
          const files = api.live.task(id)!.attachments
          syncing.current = true
          try {
            view.dispatch({
              changes: { from, insert },
              selection: { anchor: from + insert.length },
              effects: filesChanged.of(files),
              scrollIntoView: active,
              userEvent: 'input.drop',
            })
            renderedFiles.current = files
          } finally {
            syncing.current = false
          }
          if (active) view.focus()
        })
      } catch (e) {
        api.say(explain(e))
      }
    },
  }))

  return (
    <div
      className="note"
      data-flip={flip}
      ref={host}
      onMouseDown={(e) => {
        // The empty space under the text is part of the page.
        const view = editor.current!
        if (view.contentDOM.contains(e.target as Node)) return
        e.preventDefault()
        view.dispatch({ selection: { anchor: view.state.doc.length } })
        view.focus()
      }}
    />
  )
}
