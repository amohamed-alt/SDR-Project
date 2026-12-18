'use client'

import { useEffect, useRef, useState } from 'react'
import { repHeaders, type ManagerMode } from '@/lib/rep-view'
import type { WorkspaceTask } from '@/lib/workspace-task-types'
import ui from './WorkspaceTools.module.css'
import s from './WorkspaceLog.module.css'

// Keep the draft with this task, above both the channel switch and the
// Maqsam status poller. A dial receipt must never clear a rep's in-progress text.
export function useCallComment() {
  const [text, edit] = useState('')
  const [activityId, match] = useState<string>()
  const [saved, setSaved] = useState(false)
  const dirty = Boolean(text.trim())
  useEffect(() => {
    if (!dirty) return
    function warn(e: BeforeUnloadEvent) {
      e.preventDefault()
      e.returnValue = true
    }
    window.addEventListener('beforeunload', warn)
    return () => window.removeEventListener('beforeunload', warn)
  }, [dirty])
  return {
    text, edit, dirty, saved, activityId,
    matched(id?: string) {
      match(typeof id === 'string' && /^[1-9]\d{0,19}$/.test(id) ? id : '')
    },
    finish() {
      setSaved(dirty)
      edit('')
      match(undefined)
    },
    newAttempt() {
      setSaved(false)
      match(undefined)
    },
  }
}

export type CommentState = ReturnType<typeof useCallComment>

export function CommentField({ value, onChange, disabled, synced = false, practice = false }: {
  value: string
  onChange: (text: string) => void
  disabled: boolean
  synced?: boolean
  practice?: boolean
}) {
  return (
    <label className={s.comment}>
      <span>Call comment <small>Optional</small></span>
      <textarea
        aria-label="Call comment"
        value={value}
        dir="auto"
        rows={3}
        maxLength={2000}
        placeholder="What did they say? When should you call back?"
        onChange={(e) => onChange(e.target.value)}
        disabled={disabled}
      />
      <small>
        {practice ? 'Practice only. No comment will be saved.' : synced
          ? 'Adds to this call in HubSpot. Schedule any follow-up separately.'
          : 'Log the call to save this comment in HubSpot. Schedule any follow-up separately.'}
        {value.length >= 1800 && ' · ' + value.length + '/2000'}
      </small>
    </label>
  )
}

// Once the provider has logged the call, a second activity must never be
// submitted. The server independently verifies the matching CRM call.
export function SyncedComment({ task, comment, mode, disabled, lock, onSaved }: {
  task: WorkspaceTask
  comment: CommentState
  mode?: ManagerMode
  disabled: boolean
  lock: (busy: boolean) => void
  onSaved?: () => void
}) {
  const pending = useRef(false)
  const [error, report] = useState('')
  if (mode === 'simulate') return null
  if (comment.saved) return <small role="status">Call comment saved in HubSpot.</small>
  if (comment.activityId === undefined || (!comment.activityId && !comment.dirty)) return null
  async function save() {
    if (pending.current || disabled || !comment.dirty || !comment.activityId) return
    pending.current = true
    lock(true)
    report('')
    try {
      const r = await fetch('/api/workspace/call/comment', {
        method: 'POST', cache: 'no-store', redirect: 'error', signal: AbortSignal.timeout(45000),
        headers: { 'Content-Type': 'application/json', ...repHeaders(task.owner, mode) },
        body: JSON.stringify({
          taskId: task.id, contactId: task.contactId, companyId: task.companyId,
          activityId: comment.activityId, comment: comment.text.trim(), confirm: true,
        }),
      })
      const data = await r.json()
      if (r.ok && data.saved === true) {
        comment.finish()
        onSaved?.()
      } else report(data.error || 'Could not confirm the comment. Check the call in HubSpot.')
    } catch {
      report('Save unconfirmed. Check this call in HubSpot before retrying.')
    } finally {
      lock(false)
      pending.current = false
    }
  }
  return (
    <div className={s.box}>
      <CommentField value={comment.text} onChange={comment.edit} disabled={disabled} synced />
      {comment.activityId ? (
        <button type="button" className={ui.primary} disabled={disabled || !comment.dirty} onClick={save}>
          Save call comment
        </button>
      ) : <small role="alert">Call ID unavailable. Copy your comment to the call in HubSpot.</small>}
      {error && <small role="alert" className={ui.warning}>{error}</small>}
    </div>
  )
}
