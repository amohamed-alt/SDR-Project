import type { Task } from './queue'

export function sameTask(a: Task | undefined, b: Task) {
  return !!a && a.id === b.id && a.pid === b.pid && a.raw.owner === b.raw.owner &&
    a.raw.contactId === b.raw.contactId && a.raw.companyId === b.raw.companyId
}

// Start where the rep clicked. Visit the prefix once after the end of the list.
export function afterTask(rows: Task[], selected: Task) {
  const i = rows.findIndex(t => t.id === selected.id)
  return i < 0 ? rows : rows.slice(i + 1).concat(rows.slice(0, i))
}

export type Cursor = { rest: Task[]; position: number; focus: boolean; known?: Set<string> }

export function resolveRun(cursor: Cursor, current: Map<string, Task>, visible: Task[],
  eligible: (t: Task) => boolean) {
  // Only append rows that were still loading at the start of a manual run.
  const pending = cursor.known
    ? cursor.rest.concat(visible.filter(t => !cursor.known!.has(t.id)))
    : cursor.rest
  const rest: Task[] = []
  for (const old of pending) {
    const row = current.get(old.id)
    if (row && sameTask(row, old) && (!cursor.focus || eligible(row))) rest.push(row)
  }
  return rest
}
