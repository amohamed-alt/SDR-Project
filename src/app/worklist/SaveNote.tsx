import { useSyncExternalStore } from 'react'
import { LoaderCircle, Plus } from 'lucide-react'
import type { WorkspaceTask } from '@/lib/workspace-task-types'
import { hasWorkContact } from '@/lib/work-contact'
import type { WorkSession } from './Gate'

const empty = { text: '', saving: false, error: '', receipt: '' }

// One per signed-in Desk. Keep edits and pending saves across profile unmounts
// without rerendering the whole queue on each keystroke.
export function createNoteDrafts() {
  const drafts = new Map<string, typeof empty>()
  const listeners = new Set<() => void>()
  return {
    read: (key: string) => drafts.get(key) ?? empty,
    write(key: string, draft: typeof empty) {
      drafts.set(key, draft)
      listeners.forEach((notify) => notify())
    },
    subscribe(notify: () => void) {
      listeners.add(notify)
      return () => { listeners.delete(notify) }
    },
  }
}

type Props = {
  task: WorkspaceTask
  session: WorkSession
  drafts: ReturnType<typeof createNoteDrafts>
  saved: (text: string) => void
}

export function SaveNote({ task, session, drafts, saved }: Props) {
  const practice = session.preview || session.guest || session.actor === 'demo'
  const { contactId, companyId, id: taskId } = task
  const key = JSON.stringify([taskId, contactId, companyId])
  const { text, saving, error, receipt } = useSyncExternalStore(
    drafts.subscribe, () => drafts.read(key), () => empty,
  )
  if (
    !practice &&
    (!hasWorkContact(task) || task.owner !== session.owner)
  ) {
    return <p className="noticeText">Verify the task owner, contact and company before adding a note.</p>
  }

  async function submit() {
    const draft = drafts.read(key)
    const body = draft.text.trim()
    if (!body || draft.saving) return
    if (practice) {
      saved(body)
      drafts.write(key, empty)
      return
    }
    drafts.write(key, { ...empty, text: draft.text, saving: true })
    const failed = (message = 'Note not confirmed. Check HubSpot before retrying.') =>
      drafts.write(key, { ...empty, text: draft.text, error: message })
    try {
      const res = await fetch('/api/workspace/worklist/note', {
        method: 'POST',
        headers: { ...session.headers, 'Content-Type': 'application/json' },
        body: JSON.stringify({ taskId, contactId, companyId, body, confirm: true }),
        signal: AbortSignal.timeout(60000),
      })
      const data = await res.json()
      if (!res.ok || data?.verified !== true || !/^[1-9]\d{0,19}$/.test(String(data.noteId ?? ''))) {
        failed(typeof data?.error === 'string' && data.error ? data.error : undefined)
        return
      }
      drafts.write(key, { ...empty, receipt: data.reused ? 'Already saved in HubSpot.' : 'Saved in HubSpot.' })
      saved(body)
    } catch {
      failed()
    }
  }

  return (
    <>
      <textarea
        aria-label={practice ? 'Session note' : 'HubSpot note'}
        className="text"
        placeholder={practice ? 'Practice note…' : 'Add a note for the team…'}
        dir="auto"
        maxLength={4000}
        value={text}
        disabled={saving}
        onChange={(e) => {
          if (!drafts.read(key).saving) drafts.write(key, { ...empty, text: e.target.value })
        }}
      />
      <button className="btn" type="button" disabled={saving || !text.trim()} onClick={submit}>
        {saving ? <LoaderCircle className="turning" size={15} /> : <Plus size={15} />}
        {practice ? 'Add session note' : saving ? 'Saving…' : 'Save to HubSpot'}
      </button>
      <p className="noticeText" role="status">
        {practice
          ? 'Practice only. Notes stay in this tab.'
          : receipt || (task.contactOnly ? 'Visible to your team on this contact.' : 'Visible to your team on the contact and company.')}
      </p>
      {error && (
        <p className="problem" role="alert">
          {error}
        </p>
      )}
    </>
  )
}
