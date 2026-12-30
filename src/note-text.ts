import type { Attachment } from './model'
import { attachmentUrl } from './api'
import { tr } from './language'

export { attachmentUrl }

export const isImage = (a: Attachment) => /^image\/(png|jpeg|gif|webp|avif|bmp)$/i.test(a.type)

export function attachmentText(a: Attachment) {
  const label = a.name.replace(/[\r\n]+/g, ' ').replace(/[\\[\]]/g, '\\$&')
  return (isImage(a) ? '!' : '') + '[' + label + '](' + attachmentUrl(a) + ')'
}

/** Put files at the end of the chosen line, preserving the text after it. */
export function insertAttachments(body: string, position: number, files: Attachment[]) {
  const end = body.indexOf('\n', position)
  const from = end < 0 ? body.length : end
  const prefix = from > 0 && body[from - 1] !== '\n' ? '\n\n' : ''
  const insert = prefix + files.map(attachmentText).join('\n\n') + '\n'
  return { from, insert, body: body.slice(0, from) + insert + body.slice(from) }
}

/** Wraps the selection, or unwraps it when it already has the mark. */
export function formatSelection(body: string, start: number, end: number, mark: '**' | '_' | '`' | 'link', url = 'https://') {
  const before = body.slice(0, start)
  const selected = body.slice(start, end)
  const after = body.slice(end)
  if (mark === 'link') {
    const label = selected || tr('link')
    const target = url.replaceAll('(', '%28').replaceAll(')', '%29')
    const at = before.length + label.length + 3
    return {
      body: `${before}[${label}](${target})${after}`,
      start: selected ? at : start + 1,
      end: selected ? at + target.length : start + 1 + label.length,
    }
  }
  if (before.endsWith(mark) && after.startsWith(mark)) {
    return {
      body: before.slice(0, -mark.length) + selected + after.slice(mark.length),
      start: start - mark.length,
      end: end - mark.length,
    }
  }
  return { body: before + mark + selected + mark + after, start: start + mark.length, end: end + mark.length }
}
