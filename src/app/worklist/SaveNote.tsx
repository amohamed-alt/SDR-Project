import { useRef, useState } from 'react'
import { LoaderCircle, Plus } from 'lucide-react'
import type { WorkspaceTask } from '@/lib/workspace-task-types'
import type { WorkSession } from './Gate'

type Props = { task: WorkspaceTask; session: WorkSession; saved: (text: string) => void }

export function SaveNote({ task, session, saved }: Props) {
  const [text, setText] = useState('')
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')
  const [receipt, setReceipt] = useState('')
  const pending = useRef(false)
  const practice = session.preview || session.guest || session.actor === 'demo'
  const { contactId, companyId, id: taskId } = task
  if (
    !practice &&
    (!contactId || !companyId || !task.insights || task.ownershipConflict || task.owner !== session.owner)
  ) {
    return <p className="noticeText">Verify the task owner, contact and company before adding a note.</p>
  }

  async function submit() {
    const body = text.trim()
    if (!body || pending.current) return
    if (practice) {
      saved(body)
      setText('')
      return
    }
    pending.current = true
    setSaving(true)
    setError('')
    setReceipt('')
    try {
      const res = await fetch('/api/workspace/worklist/note', {
        method: 'POST',
        headers: { ...session.headers, 'Content-Type': 'application/json' },
        body: JSON.stringify({ taskId, contactId, companyId, body, confirm: true }),
        signal: AbortSignal.timeout(60000),
      })
      const data = await res.json()
      if (!res.ok || data?.verified !== true || !/^[1-9]\d{0,19}$/.test(String(data.noteId ?? ''))) {
        setError(
          typeof data?.error === 'string' ? data.error : 'Note not confirmed. Check HubSpot before retrying.',
        )
        return
      }
      setReceipt(data.reused ? 'Already saved in HubSpot.' : 'Saved in HubSpot.')
      saved(body)
      setText('')
    } catch {
      setError('Note not confirmed. Check HubSpot before retrying.')
    } finally {
      pending.current = false
      setSaving(false)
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
          setText(e.target.value)
          setReceipt('')
          setError('')
        }}
      />
      <button className="btn" type="button" disabled={saving || !text.trim()} onClick={submit}>
        {saving ? <LoaderCircle className="turning" size={15} /> : <Plus size={15} />}
        {practice ? 'Add session note' : saving ? 'Saving…' : 'Save to HubSpot'}
      </button>
      <p className="noticeText" role="status">
        {practice
          ? 'Practice only. Notes stay in this tab.'
          : receipt || 'Visible to your team on the contact and company.'}
      </p>
      {error && (
        <p className="problem" role="alert">
          {error}
        </p>
      )}
    </>
  )
}
