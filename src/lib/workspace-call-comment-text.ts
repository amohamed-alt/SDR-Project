import { z } from 'zod'

// Only text explicitly entered by the rep belongs on a call. Never use an
// opener, AI brief, contact note or previous call as a default.
export const callComment = z.string().trim().min(1).max(2000)
  .refine((value) => !Array.from(value).some((c) => c.charCodeAt(0) < 32 && !'\r\n\t'.includes(c)))

export function callCommentBody(comment: string) {
  return callComment.parse(comment)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/\r\n?|\n/g, '<br>')
}
