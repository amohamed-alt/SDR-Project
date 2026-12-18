import type { Metadata } from 'next'
import localFont from 'next/font/local'
import Worklist from './Worklist'
import './worklist.css'
import './talentera.css'
import './queue-detail.css'
const montserrat = localFont({src:'../fonts/montserrat-latin.woff2', weight:'100 900', display:'swap', variable:'--font-sdr'})
export const metadata: Metadata = {
  title: 'Worklist · Talentera SDR',
  robots: { index: false, follow: false },
}
export default function Page() {
  return (
    <div data-sdr-workspace="daily" className={montserrat.variable} lang="en" dir="ltr" translate="no">
      <Worklist />
    </div>
  )
}
