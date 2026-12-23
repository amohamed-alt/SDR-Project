'use client'

import { useState } from 'react'
import { History, RefreshCw } from 'lucide-react'
import { useHistory } from '@/components/ContactHistory'
import type { WorkspaceTask } from '@/lib/workspace-task-types'
import type { WorkSession } from './Gate'
import s from './WhatsAppHistory.module.css'

const stamp = new Intl.DateTimeFormat('en-GB', {
  day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit', timeZone: 'Asia/Riyadh',
})
const channels: Record<string, string> = { WHATS_APP: 'WhatsApp', LINKEDIN_MESSAGE: 'LinkedIn' }
type Props = { task: WorkspaceTask; session: WorkSession; logged: boolean }

export function WhatsAppHistory(props: Props) {
  const [revision, reload] = useState(0)
  return <div className={s.panel}>
    <Timeline key={revision + ':' + props.logged} {...props} />
    <button type="button" aria-label="Refresh contact history" className={s.reload} onClick={() => reload(n => n + 1)}>
      <RefreshCw size={14} />
    </button>
  </div>
}

function Timeline({ task, session }: Props) {
  const history = useHistory(task, session.actor === 'manager' ? 'live' : undefined)
  const [limit, more] = useState(12)
  const rows = history?.timeline ?? []
  const counts = history?.callsComplete
    ? history.count + (history.count === 1 ? ' call' : ' calls') + ' · ' + history.connectedCount + ' connected'
    : history === undefined ? 'Loading…' : history === null ? 'Unavailable' : 'Call count incomplete'
  return (
    <details>
      <summary><History size={15} /><strong>Contact history</strong><span>{counts}</span></summary>
      {history === null ? (
        <p role="status">Couldn’t load HubSpot history. Refresh to try again.</p>
      ) : history && (
        <div className={s.log} tabIndex={0} role="region" aria-label="HubSpot contact history">
          <small>HubSpot records · Newest first · Riyadh time</small>
          {history.incomplete && <p role="status">Some records could not be verified. This history is partial.</p>}
          {!rows.length && !history.incomplete && <p>No activity recorded for this contact yet.</p>}
          {rows.slice(0, limit).map((event, i) => (
            <article key={i}>
              <div>
                <b>{Object.hasOwn(channels, event.kind) ? channels[event.kind] : event.kind}
                  {'outcome' in event && typeof event.outcome === 'string' && ' · ' + event.outcome}
                </b>
                <time>{event.at ? stamp.format(event.at) : 'Date unavailable'}</time>
              </div>
              <p dir="auto">{event.text.replace(/^(WHATS_APP|LINKEDIN_MESSAGE) · /, '') || 'Text unavailable'}</p>
            </article>
          ))}
          {rows.length > limit && <button type="button" onClick={() => more(n => n + 12)}>Show older activity</button>}
        </div>
      )}
    </details>
  )
}
