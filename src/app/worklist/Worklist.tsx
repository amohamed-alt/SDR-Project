'use client'
import dynamic from 'next/dynamic'
import Gate from './Gate'
const Desk = dynamic(() => import('./Desk'), {
  ssr: false,
  loading: () => <p style={{ textAlign: 'center', marginTop: 80 }}>Opening your worklist…</p>,
})
export default function Worklist() {
  return (
    <Gate>
      {(session) => (
        <Desk key={[session.actor, session.owner, session.preview].join('/')} session={session} />
      )}
    </Gate>
  )
}
