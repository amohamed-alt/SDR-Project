'use client'

import { ArrowUpRight } from 'lucide-react'

import { SDR_OWNERS, type SdrKey } from '@/lib/sdr-owners'

import s from './RepShortcuts.module.css'

export function RepShortcuts({ onOpen }: { onOpen: (owner: SdrKey) => void }) {
  return (
    <section className={s.people} aria-label="Open a team member’s worklist">
      {Object.values(SDR_OWNERS).map((rep) => (
        <button
          key={rep.key}
          type="button"
          aria-label={'Open ' + rep.shortName + '’s worklist'}
          onClick={() => onOpen(rep.key)}
        >
          <span style={{ backgroundColor: rep.color }}>{rep.initials}</span>
          <div>
            <strong>{rep.shortName}</strong>
            <small>{rep.brand} · Worklist</small>
          </div>
          <ArrowUpRight size={17} aria-hidden />
        </button>
      ))}
    </section>
  )
}
