import { StateEffect, StateField, type EditorState, type Range } from '@codemirror/state'
import { Decoration, EditorView, WidgetType, type DecorationSet } from '@codemirror/view'
import { syntaxTree } from '@codemirror/language'
import { markdown } from '@codemirror/lang-markdown'
import { GFM, type MarkdownConfig } from '@lezer/markdown'
import type { SyntaxNode } from '@lezer/common'
import type { Attachment } from './model'
import { tr } from './language'
import { attachmentUrl, isImage as imageAttachment } from './note-text'

// Decorations leave the Markdown source untouched. Nothing from a note is
// inserted as HTML, and images only resolve against the current task's files.
const math: MarkdownConfig = {
  defineNodes: ['Formula'],
  parseInline: [{
    name: 'Formula',
    parse(cx, next, pos) {
      if (next !== 36 || cx.char(pos - 1) === 36) return -1
      const double = cx.char(pos + 1) === 36
      const size = double ? 2 : 1
      if (!double && /\s/.test(cx.slice(pos + 1,pos + 2))) return -1
      for (let i = pos + size; i < cx.end; i++) {
        if (cx.char(i) === 92) { i++; continue }
        if (!double && cx.char(i) === 10) return -1
        if (cx.char(i) !== 36 || (double && cx.char(i+1) !== 36)) continue
        if (i === pos + size || (!double && /\s/.test(cx.slice(i-1,i)))) return -1
        return cx.addElement(cx.elt('Formula',pos,i+size))
      }
      return -1
    }
  }]
}
// Indenting a line never turns it into code, and --- is always a divider.
const plain: MarkdownConfig = { remove: ['IndentedCode', 'SetextHeading'] }
export const noteLanguage = markdown({extensions: [GFM,math,plain], addKeymap:true})

class Rendered extends WidgetType {
  constructor(readonly key:string, readonly render:(view:EditorView)=>HTMLElement) { super() }
  eq(other: Rendered) { return this.key === other.key }
  toDOM(view: EditorView) { return this.render(view) }
}

function editableWidget(view: EditorView, el:HTMLElement) {
  el.title = tr('Click to edit Markdown')
  el.addEventListener('mousedown', e => {
    e.preventDefault()
    const anchor = view.posAtDOM(el)
    view.dispatch({selection:{anchor}})
    view.focus()
  })
  return el
}

// Fetched when nothing else is going on, so the first formula doesn't show its source before it turns into one.
let katex: typeof import('katex').default | undefined
const ready = new Promise<void>(done => requestIdleCallback(() => done(), {timeout:1000}))
  .then(() => import('katex')).then(m => { katex = m.default })

function formula(view:EditorView, raw:string) {
  const el = document.createElement('span')
  const displayMode = raw.startsWith('$$')
  el.className = displayMode ? 'md-math block' : 'md-math'
  const size = displayMode ? 2 : 1
  const draw = () => {
    try {
      katex!.render(raw.slice(size,-size), el, { displayMode, throwOnError:true, trust:false, maxExpand:1000, maxSize:24 })
    } catch { el.textContent = raw }
  }
  if (katex) draw()
  else {
    el.textContent = raw
    void ready.then(() => { draw(); view.requestMeasure() })
  }
  return editableWidget(view,el)
}

function table(view:EditorView, rows:string[][]) {
  const el = document.createElement('span')
  el.className = 'md-table'
  const table = el.appendChild(document.createElement('table'))
  rows.forEach((row,i) => {
    const tr = table.insertRow()
    for (const value of row) {
      tr.appendChild(document.createElement(i === 0 ? 'th' : 'td')).textContent = value
    }
  })
  return editableWidget(view,el)
}

function noteCheck(view:EditorView, checked:boolean) {
  const marker = document.createElement('span')
  marker.className = 'md-marker'
  const input = marker.appendChild(document.createElement('input'))
  input.type = 'checkbox'
  input.checked = checked
  input.setAttribute('aria-label',tr('Note checklist item'))
  input.addEventListener('change', () => {
    const start = view.posAtDOM(marker)
    const from = start + view.state.sliceDoc(start,start+40).indexOf('[') + 1
    view.dispatch({changes:{from,to:from+1,insert:input.checked?'x':' '},userEvent:'input'})
  })
  return marker
}

// How big each picture is, so its place is there before it has loaded.
let sizes: Record<string,[number,number]> = {}
try { sizes = JSON.parse(localStorage.getItem('fold-images')!) ?? {} } catch { /* It fills up again. */ }

function picture(view:EditorView, name:string, file:Attachment) {
  const img = document.createElement('img')
  const [w,h] = sizes[file.id] ?? []
  if (w && h) img.style.cssText = `width:${Math.min(w,460*w/h)}px;aspect-ratio:${w}/${h}`
  img.alt = name || file.name
  img.src = attachmentUrl(file)
  if (img.complete) return img
  img.className = 'loading'
  img.onload = img.onerror = () => {
    img.className = ''
    view.requestMeasure()
    if (w || !img.naturalWidth) return
    sizes[file.id] = [img.naturalWidth,img.naturalHeight]
    localStorage.setItem('fold-images',JSON.stringify(sizes))
  }
  return img
}

function link(view:EditorView, name:string, url:string, image:boolean, file:Attachment|undefined, open:(file:Attachment)=>void) {
  if (file) {
    const button = document.createElement('button')
    button.type = 'button'
    button.title = tr('Open {file}', { file: file.name })
    button.className = 'note-file'
    if (image && imageAttachment(file)) {
      button.className = 'note-image'
      button.append(picture(view,name,file))
    } else button.textContent = name || file.name
    button.onclick = () => open(file)
    return button
  }
  if (/^(?:https?:\/\/|mailto:)/i.test(url)) {
    const a = document.createElement('a')
    a.href = url
    a.rel = 'noopener noreferrer'
    a.target = '_blank'
    a.textContent = (name || url) + (image ? ' ↗' : '')
    a.title = url
    return a
  }
  const el = document.createElement('span')
  el.textContent = name || url
  return editableWidget(view,el)
}

const focused = StateEffect.define<boolean>()
export const filesChanged = StateEffect.define<Attachment[]>()

function decorate(state:EditorState, editing:boolean, attachments:Attachment[], open:(file:Attachment)=>void) {
  const ranges:Range<Decoration>[] = []
  const local = new Map(attachments.map(a=>[attachmentUrl(a),a]))
  const selection = state.selection.main
  const touches = (node:SyntaxNode) => editing && selection.to >= node.from && selection.from <= node.to
  const value = (n:SyntaxNode) => state.sliceDoc(n.from,n.to)
  const hide = (from:number, to:number) => {
    if (to > from) ranges.push(Decoration.replace({}).range(from,to))
  }
  const mark = (from:number,to:number,cls:string,tagName?:string) => {
    if (to > from) ranges.push(Decoration.mark({class:cls,tagName}).range(from,to))
  }
  const line = (from:number,cls:string) => ranges.push(Decoration.line({class:cls}).range(state.doc.lineAt(from).from))
  const show = (node:SyntaxNode, render:(view:EditorView)=>HTMLElement, suffix='') => {
    const widget = new Rendered(node.name + ':' + value(node) + suffix,render)
    ranges.push(Decoration.replace({widget}).range(node.from,node.to))
  }
  syntaxTree(state).iterate({enter(ref) {
    const {name, from, to, node:n} = ref
    const parent = n.parent
    if (/^ATXHeading[1-6]$/.test(name)) {
      line(from,'md-heading md-h' + name.at(-1))
    } else if (name === 'HeaderMark' && parent) {
      if (touches(parent)) mark(from,to,'md-punctuation')
      else hide(from, to + (state.sliceDoc(to,to+1) === ' ' ? 1 : 0))
    } else if (name === 'StrongEmphasis' || name === 'Emphasis' || name === 'Strikethrough' || name === 'InlineCode') {
      const tag = name === 'StrongEmphasis' ? 'strong' : name === 'Emphasis' ? 'em' : name === 'InlineCode' ? 'code' : 's'
      mark(n.firstChild?.to ?? from, n.lastChild?.from ?? to, 'md-'+tag, tag)
    } else if (['EmphasisMark','StrikethroughMark','CodeMark'].includes(name) && parent) {
      if (touches(parent)) mark(from,to,'md-punctuation')
      else hide(from,to)
    } else if (name === 'QuoteMark') {
      line(from,'md-quote')
      const row = state.doc.lineAt(from)
      if (editing && selection.from >= from && selection.from <= row.to) mark(from,to,'md-punctuation')
      else hide(from, to + (state.sliceDoc(to,to+1) === ' ' ? 1 : 0))
    } else if (name === 'ListMark') {
      // Wrapped lines hang under the text, not under the bullet.
      const row = state.doc.lineAt(from)
      let depth = 0
      for (let p = parent; p; p = p.parent) if (p.name === 'ListItem') depth++
      ranges.push(Decoration.line({class:'md-item',attributes:{style:'--level:' + depth}}).range(row.from))
      if (!state.sliceDoc(row.from,from).trim()) hide(row.from,from)
      const task = n.nextSibling?.name === 'Task' ? n.nextSibling.getChild('TaskMarker') : null
      const last = task?.to ?? to
      const end = last + (state.sliceDoc(last,last+1) === ' ' ? 1 : 0)
      const inside = editing && selection.to >= from && selection.from < end
      const numbered = parent?.parent?.name === 'OrderedList'
      if (inside || (numbered && !task)) mark(from,end,'md-marker md-punctuation')
      else {
        const checked = !!task && /x/i.test(value(task))
        const widget = new Rendered('marker' + (task ? String(checked) : ''), view => {
          if (task) return noteCheck(view,checked)
          const bullet = document.createElement('span')
          bullet.className = 'md-marker md-bullet'
          bullet.textContent = '•'
          return editableWidget(view,bullet)
        })
        ranges.push(Decoration.replace({widget}).range(from,end))
      }
      if (task && /x/i.test(value(task))) mark(end,n.nextSibling!.to,'md-checked')
    } else if (name === 'HorizontalRule' && !touches(n)) {
      show(n,view => editableWidget(view,document.createElement('hr')))
    } else if (name === 'FencedCode') {
      const first = state.doc.lineAt(from).number, last = state.doc.lineAt(to).number
      for(let i=first; i<=last; i++) {
        const edge = !touches(n) && last > first && (i === first || i === last)
        line(state.doc.line(i).from, edge ? 'md-fence md-edge' : 'md-fence')
      }
      for(let c=n.firstChild;c;c=c.nextSibling) {
        if (c.name !== 'CodeMark' && c.name !== 'CodeInfo') continue
        if (touches(n)) mark(c.from,c.to,'md-punctuation')
        else hide(c.from,c.to)
      }
      return false
    } else if (name === 'Table') {
      if (!touches(n)) {
        const rows: string[][] = []
        for(let c=n.firstChild;c;c=c.nextSibling) {
          if (c.name === 'TableHeader' || c.name === 'TableRow') rows.push(c.getChildren('TableCell').map(value))
        }
        show(n,view => table(view,rows))
      } else mark(from,to,'md-table-source')
      return false
    } else if (name === 'Formula') {
      if (touches(n)) mark(from,to,'md-formula-source')
      else {
        const raw = value(n)
        show(n,view => formula(view,raw))
      }
      return false
    } else if (name === 'Link' || name === 'Image' || name === 'URL' || name === 'Autolink') {
      const target = name === 'URL' ? n : n.getChild('URL')
      if (!target) return
      const url = value(target)
      const marks = n.getChildren('LinkMark')
      const label = marks.length >= 2 ? state.sliceDoc(marks[0].to, marks[1].from).replace(/\\([\\\[\]])/g,'$1') : url
      const file = local.get(url)
      const draw = (view:EditorView) => link(view,label,url,name==='Image',file,open)
      if (!touches(n)) show(n,draw,file?.id)
      else {
        mark(from,to,'md-link-source')
        // The picture stays, under its source. Otherwise everything below would jump by its height.
        if (name === 'Image' && file && imageAttachment(file)) {
          const widget = new Rendered('under:' + file.id + label, view => {
            const box = document.createElement('div')
            box.className = 'note-under'
            box.append(draw(view))
            return box
          })
          ranges.push(Decoration.widget({widget,block:true,side:1}).range(state.doc.lineAt(to).to))
        }
      }
      return false
    }
  }})
  return Decoration.set(ranges,true)
}

type Presentation = {editing:boolean; attachments:Attachment[]; decorations:DecorationSet}

export function liveMarkdown(files:Attachment[], open:(file:Attachment)=>void) {
  const field = StateField.define<Presentation>({
    create(state) {
      return { editing:false, attachments:files, decorations:decorate(state,false,files,open) }
    },
    update(prev,tr) {
      let {editing,attachments} = prev
      for(const effect of tr.effects) {
        if(effect.is(focused)) editing = effect.value
        if(effect.is(filesChanged)) attachments = effect.value
      }
      if (!tr.docChanged && !tr.selection && editing === prev.editing && attachments === prev.attachments &&
        syntaxTree(tr.state) === syntaxTree(tr.startState)) return prev
      return {editing, attachments, decorations:decorate(tr.state,editing,attachments,open)}
    },
    provide: f => EditorView.decorations.from(f, state => state.decorations),
  })
  return [EditorView.focusChangeEffect.of((_,focus) => focused.of(focus)),field]
}

