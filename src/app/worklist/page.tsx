import type { Metadata } from 'next'
import Worklist from './Worklist'
import './worklist.css'
import './talentera.css'
import './queue-detail.css'
export const metadata: Metadata = {
  title: 'Worklist · Talentera SDR',
  robots: { index: false, follow: false },
}
export default function Page() {
  return (
    <div data-sdr-workspace="daily">
      <Worklist />
    </div>
  )
}
