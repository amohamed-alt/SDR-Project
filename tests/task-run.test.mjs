import { test } from 'node:test'
import assert from 'node:assert/strict'
import { afterTask, resolveRun } from '../src/app/worklist/task-run.ts'

const row = n => ({ id: String(n), pid: 'person' + n,
  raw: { owner: 'marita', contactId: String(100 + n), companyId: String(200 + n) } })
const index = tasks => new Map(tasks.map(t => [t.id, t]))

test('a run crosses pages, wraps once and only visits still-owned associations', () => {
  const rows = Array.from({ length: 10 }, (_, i) => row(i))
  const first = rows.slice(0, 8)
  const cursor = { rest: afterTask(first, rows[1]), known: new Set(first.map(t => t.id)), focus: false }
  const current = index(rows)
  current.delete('3')
  for (const [i, prop] of [[4, 'owner'], [5, 'companyId'], [6, 'contactId']]) {
    const original = rows[i]
    current.set(original.id, { ...original, raw: { ...original.raw, [prop]: 'changed' } })
  }
  const rest = resolveRun(cursor, current, rows, () => false)
  assert.deepEqual(rest.map(t => t.id), ['2','7','0','8','9'])
  assert.deepEqual(resolveRun({ ...cursor, focus: true }, current, rows, t => t.id === '7'), [rows[7]])
})

test('1200 consecutive confirmations from the middle of a filtered queue cannot repeat a task', () => {
  const tasks = Array.from({ length: 1200 }, (_, i) => row(i))
  const current = index(tasks)
  const start = 741
  let t = tasks[start]
  let rest = afterTask(tasks, t)
  const seen = new Set()
  for (let n = 0; n < tasks.length; n++) {
    assert.equal(t.id, tasks[(n + start) % tasks.length].id)
    assert.ok(!seen.has(t.id))
    seen.add(t.id)
    current.delete(t.id)
    const remaining = resolveRun({ rest, focus: false }, current, [], () => true)
    t = remaining[0]
    rest = remaining.slice(1)
  }
  assert.equal(t, undefined)
  assert.equal(current.size, 0)
  assert.equal(seen.size, tasks.length)
})
