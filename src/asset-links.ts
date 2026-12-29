import type { Attachment } from './model'

export const attachmentUrl = (a: Attachment) => 'fold-asset://local/' + a.id

/** Match complete IDs. A file called "abc" must never rewrite a link to "abc2". */
export function rewriteAttachmentLinks(text: string, targets: ReadonlyMap<string, string>) {
  if (!targets.size) return text
  return text.replace(/fold-asset:\/\/local\/([a-zA-Z0-9_-]+)/g, (url, id: string) => targets.get(id) ?? url)
}
