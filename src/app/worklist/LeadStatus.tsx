import { useState, useEffect, useRef, type ReactNode } from 'react'
import { X, ArrowRight, Check, LoaderCircle, ShieldCheck, TriangleAlert } from 'lucide-react'
import type { WorkSession } from './Gate'
import { Modal, Face } from './ui'
import type { Task, Person } from './queue'
type Option = { value: string; label: string }
const sampleOptions: Option[] = [
  { value: 'NEW', label: 'New / Non contacted' },
  { value: 'IN_PROGRESS', label: 'In Progress' },
  { value: 'ATTEMPTED_TO_CONTACT', label: 'Attempted to Contact / No Reply' },
  { value: 'OPEN_DEAL', label: 'Open Deal' },
  { value: 'BAD_TIMING', label: 'Bad Timing' },
  { value: 'Existing Client', label: 'Existing Client' },
  { value: 'UNQUALIFIED', label: 'Unqualified' },
]
const endpoint = '/api/workspace/worklist/status'
// The worklist overlay is inert behind a native outreach dialog. Keep the
// same status form and give it its own native focus scope when opened there.
function StatusFrame({ nested, close, children }: {
  nested: boolean; close: () => void; children: ReactNode
}) {
  const ref = useRef<HTMLDialogElement>(null)
  useEffect(() => {
    const node = ref.current
    if (!node) return
    node.showModal()
    return () => node.close()
  }, [])
  const title = 'Contact lead status'
  if (!nested) return <Modal title={title} close={close} cls="status-modal">{children}</Modal>
  return (
    <dialog ref={ref} aria-label={title} className="modal status-modal"
      onCancel={(event) => { event.preventDefault(); event.stopPropagation(); close() }}>
      <header><h2>{title}</h2><button type="button" className="icon" aria-label="Close lead status" onClick={close}><X size={18} /></button></header>
      {children}
    </dialog>
  )
}

export default function LeadStatus({
  nested = false,
  task,
  person,
  session,
  close,
  save,
  busy,
  error,
}: {
  nested?: boolean
  task: Task
  person?: Person
  session: WorkSession
  close: () => void
  save: (value: string) => void
  busy: boolean
  error: string
}) {
  const demo = session.actor === 'demo',
    preview = session.preview && !demo
  const [choices, load] = useState<Option[] | null>(demo ? sampleOptions : null)
  const [problem, warn] = useState('')
  const [selected, select] = useState('')
  const current = task.raw.leadStatus ?? ''
  useEffect(() => {
    if (demo) return
    const ctl = new AbortController()
    async function read() {
      try {
        const res = await fetch(endpoint + '?' + new URLSearchParams({ taskId: task.id }), {
          headers: session.headers,
          cache: 'no-store',
          signal: AbortSignal.any([ctl.signal, AbortSignal.timeout(30000)]),
        })
        const data = await res.json()
        if (ctl.signal.aborted) return
        if (!res.ok || !Array.isArray(data.options) || !data.options.length) {
          warn(
            typeof data.error === 'string'
              ? data.error
              : 'Could not verify available statuses. Check HubSpot.',
          )
          return
        }
        if (data.status !== current) {
          warn('The contact status changed. Refresh the queue before editing.')
          return
        }
        load(data.options)
      } catch {
        if (!ctl.signal.aborted) warn('Could not verify lead status. Try again after refreshing.')
      }
    }
    void read()
    return () => ctl.abort()
  }, [task.id, current, session, demo])
  const old = choices?.find((x) => x.value === current)?.label || task.leadLabel || 'Not set'
  return (
    <StatusFrame nested={nested} close={close}>
      <div className="hperson">
        <Face id={person?.name || 'Contact'} size={42} />
        <div>
          <h3>{person?.name}</h3>
          <p>{task.raw.company}</p>
        </div>
      </div>
      <p className="status-current">
        Current status <strong>{current ? old : 'Not set'}</strong>
      </p>
      {preview && <p className="info-note">Read only. Open the live worklist to save changes.</p>}
      {problem ? (
        <p role="alert" className="problem">
          {problem}
        </p>
      ) : choices ? (
        <div className="lead-options" role="group" aria-label="Choose a lead status">
          {choices.map(({ value, label }) => (
            <button
              key={value}
              disabled={busy || preview || value === current}
              aria-pressed={(selected || current) === value}
              onClick={() => select(value)}
            >
              <i data-stage={value} />
              {label}
              {value === current && <small>Current</small>}
              {(selected || current) === value && <Check size={15} />}
            </button>
          ))}
        </div>
      ) : (
        <p role="status" className="info-note">
          <LoaderCircle className="turning" size={15} />
          Checking HubSpot…
        </p>
      )}
      {selected === 'UNQUALIFIED' ? (
        <p className="warn-status">
          <TriangleAlert size={17} />
          This hides all open tasks for this contact from Worklist. Their HubSpot history and tasks will
          be kept.
        </p>
      ) : (
        selected && (
          <p className="info-note">
            <ShieldCheck size={16} />
            Only this contact’s lead status will change.
          </p>
        )
      )}
      {error && (
        <p role="alert" className="problem">
          {error}
        </p>
      )}
      <div className="actions">
        <button className="btn" onClick={close} disabled={busy}>
          {preview ? 'Close' : 'Cancel'}
        </button>
        {!preview && (
          <button
            className="btn primary"
            disabled={!selected || busy || !!error || !!problem}
            onClick={() => save(selected)}
          >
            {busy ? 'Verifying…' : demo ? 'Update sample' : 'Save to HubSpot'}
            <ArrowRight size={15} />
          </button>
        )}
      </div>
    </StatusFrame>
  )
}
export async function saveLeadStatus(session: WorkSession, t: Task, status: string) {
  if (session.actor === 'demo') return
  if (session.preview) throw Error('Read-only preview.')
  const res = await fetch(endpoint, {
    method: 'POST',
    headers: { ...session.headers, 'Content-Type': 'application/json' },
    body: JSON.stringify({
      taskId: t.id,
      contactId: t.raw.contactId,
      expectedStatus: t.raw.leadStatus ?? '',
      status,
      confirm: true,
    }),
    signal: AbortSignal.timeout(60000),
  })
  const data = await res.json().catch(() => null)
  if (!res.ok || !data?.verified || data.contactId !== t.raw.contactId || data.status !== status)
    throw Error(
      typeof data?.error === 'string'
        ? data.error
        : 'Change unconfirmed. Check HubSpot before trying again.',
    )
}
