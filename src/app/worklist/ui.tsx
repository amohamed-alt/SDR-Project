import { useState, useRef, useEffect, useLayoutEffect, useId, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { motion, AnimatePresence, useReducedMotion, useMotionValue, useSpring } from 'motion/react'
import { CalendarDays, Mail, Phone, Play, Check, X, CheckCheck } from 'lucide-react'
import { type Kind, type Person } from './queue'
import knot from './helix.webp'
import { Building2, MessageCircle } from 'lucide-react'
import Link from 'next/link'
import Image from 'next/image'
export const spring = { type: 'spring' as const, stiffness: 460, damping: 34 }
export function Face({ id, size = 36, picture }: { id: string; size?: number; picture?: string }) {
  const [broken, setBroken] = useState('')
  const initials = id
    .trim()
    .split(/\s+/)
    .slice(0, 2)
    .map((t) => t[0])
    .join('')
    .toUpperCase()
  let hue = 0
  for (const c of id) hue = (hue * 19 + c.charCodeAt(0)) % 360
  if (picture && picture !== broken)
    return (
      <Image
        unoptimized
        src={picture}
        alt=""
        className="face"
        width={size}
        height={size}
        referrerPolicy="no-referrer"
        onError={() => setBroken(picture)}
      />
    )
  return (
    <span
      aria-hidden="true"
      className="face avatar-letter"
      style={{
        display: 'inline-grid',
        placeItems: 'center',
        width: size,
        height: size,
        backgroundColor: 'hsl(' + hue + ' 48% 92%)',
        color: 'hsl(' + hue + ' 52% 29%)',
        fontSize: size * 0.36,
        fontWeight: 720,
      }}
    >
      {initials || '?'}
    </span>
  )
}
export function Logo() {
  return (
    <Link href="/" title="Open SDR Command Center" className="tlogo">
      <Image unoptimized src="/talentera-logo-light.svg" width={144} height={40} alt="Talentera" />
    </Link>
  )
}
export function Company({ p }: { p: Person }) {
  return (
    <span className="company" title={p.company}>
      <Building2 size={15} />
      <span>{p.company || '—'}</span>
    </span>
  )
}
export function Linked({ size = 16 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="currentColor">
      <path d="M20.45 1.8H3.55A1.75 1.75 0 0 0 1.8 3.55v16.9a1.75 1.75 0 0 0 1.75 1.75h16.9a1.75 1.75 0 0 0 1.75-1.75V3.55a1.75 1.75 0 0 0-1.75-1.75ZM8 19H5V9.5h3ZM6.5 8.2a1.75 1.75 0 1 1 0-3.5 1.75 1.75 0 0 1 0 3.5ZM19 19h-3v-4.7c0-3.2-3.6-3.2-3.6 0V19h-3V9.5h2.9v1.3c1.6-2.5 6.7-2.6 6.7 2.7Z" />
    </svg>
  )
}
export const typeIcon = { Call: Phone, Email: Mail, LinkedIn: Linked, WhatsApp: MessageCircle }
export function Badge({ type }: { type: Kind }) {
  const I = typeIcon[type]
  return (
    <span className={'badge ' + type}>
      <I size={14} />
      {type}
    </span>
  )
}
export function Pop({
  label,
  trigger,
  children,
  className = '',
  width = 204,
  align = 'end',
}: {
  label: string
  trigger: ReactNode
  children: (close: () => void) => ReactNode
  className?: string
  width?: number
  align?: string
}) {
  const [open, set] = useState(false),
    r = useRef<HTMLButtonElement>(null),
    box = useRef<HTMLDivElement>(null)
  const id = useId()
  useLayoutEffect(() => {
    if (!open) return
    const position = () => {
      if (!r.current || !box.current) return
      const el = box.current,
        at = r.current.getBoundingClientRect(),
        gap = 7
      const l = align === 'start' ? at.left : at.right - el.offsetWidth
      el.style.left = Math.max(10, Math.min(l, window.innerWidth - el.offsetWidth - 10)) + 'px'
      const above =
        at.bottom + el.offsetHeight + gap > window.innerHeight - 8 && at.top > el.offsetHeight + 12
      el.style.top =
        Math.max(
          8,
          Math.min(
            above ? at.top - el.offsetHeight - gap : at.bottom + gap,
            innerHeight - el.offsetHeight - 8,
          ),
        ) + 'px'
      el.style.transformOrigin = (align === 'start' ? 'left ' : 'right ') + (above ? 'bottom' : 'top')
    }
    position()
    const outside = (e: Event) => {
      if (!r.current?.contains(e.target as Node) && !box.current?.contains(e.target as Node)) set(false)
    }
    const esc = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation()
        set(false)
        r.current?.focus()
      }
    }
    document.addEventListener('pointerdown', outside)
    document.addEventListener('keydown', esc, true)
    window.addEventListener('resize', position)
    window.addEventListener('scroll', position, true)
    box.current?.querySelector('button')?.focus({ preventScroll: true })
    return () => {
      document.removeEventListener('pointerdown', outside)
      document.removeEventListener('keydown', esc, true)
      window.removeEventListener('resize', position)
      window.removeEventListener('scroll', position, true)
    }
  }, [open, align])
  return (
    <>
      <button
        ref={r}
        aria-label={label}
        title={label}
        className={className + (open ? ' on' : '')}
        aria-expanded={open}
        aria-controls={open ? id : undefined}
        onClick={(e) => {
          e.stopPropagation()
          set(!open)
        }}
      >
        {trigger}
      </button>
      {createPortal(
        <AnimatePresence>
          {open && (
            <motion.div
              className="pop"
              ref={box}
              id={id}
              style={{ width }}
              onClick={(e) => e.stopPropagation()}
              initial={{ opacity: 0, scale: 0.93, y: -4 }}
              animate={{ opacity: 1, scale: 1, y: 0 }}
              exit={{ opacity: 0, scale: 0.96, y: -3 }}
              transition={{ duration: 0.15 }}
            >
              {children(() => set(false))}
            </motion.div>
          )}
        </AnimatePresence>,
        document.getElementById('tw-portal') || document.body,
      )}
    </>
  )
}
export function Modal({
  title,
  close,
  children,
  cls = '',
}: {
  title: string
  close: () => void
  children: ReactNode
  cls?: string
}) {
  const ref = useRef<HTMLDivElement>(null)
  useEffect(() => {
    const prev = document.activeElement as HTMLElement
    const old = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    const content = ref.current!
    ;(content.querySelector<HTMLElement>('[data-focus]') || content).focus()
    const keys = (e: KeyboardEvent) => {
      if (e.key !== 'Tab' || document.querySelector('.pop')) return
      const items = [
        ...content.querySelectorAll<HTMLElement>('button:not(:disabled),input,textarea,[tabindex="0"]'),
      ].filter((e) => e.offsetWidth)
      if (e.shiftKey && (document.activeElement === items[0] || document.activeElement === content)) {
        e.preventDefault()
        items.at(-1)?.focus()
      } else if (!e.shiftKey && document.activeElement === items.at(-1)) {
        e.preventDefault()
        items[0]?.focus()
      }
    }
    document.addEventListener('keydown', keys)
    return () => {
      document.removeEventListener('keydown', keys)
      document.body.style.overflow = old
      prev?.focus?.({ preventScroll: true })
    }
  }, [])
  return (
    <motion.div
      className="scrim"
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      exit={{ opacity: 0 }}
      transition={{ duration: 0.18 }}
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) close()
      }}
    >
      <motion.div
        className={'modal ' + cls}
        role="dialog"
        tabIndex={-1}
        ref={ref}
        aria-modal="true"
        aria-label={title}
        initial={{ y: 16, scale: 0.96 }}
        animate={{ y: 0, scale: 1 }}
        exit={{ y: 10, scale: 0.98 }}
        transition={spring}
      >
        <header>
          <h2>{title}</h2>
          <button className="icon" aria-label="Close dialog" onClick={close}>
            <X size={19} />
          </button>
        </header>
        {children}
      </motion.div>
    </motion.div>
  )
}
export function Shine() {
  return (
    <svg width="32" height="32" viewBox="0 0 32 32" fill="currentColor" aria-hidden>
      <path d="M13 5Q14.5 16 25 17Q14.5 18 13 29Q11 18 1 17Q11 16 13 5Z" />
      <path d="M24 0Q25 6 31 7Q25 8 24 14Q23 8 17 7Q23 6 24 0Z" />
    </svg>
  )
}
export function Hero({
  name,
  pending,
  partial,
  done,
  total,
  overdue,
  start,
}: {
  name: string
  pending: boolean
  partial: boolean
  done: number
  total: number
  overdue: number
  start: () => void
}) {
  const pct = total ? Math.round((done / total) * 100) : 0
  const last = useRef(done),
    [burst, setBurst] = useState(0)
  useEffect(() => {
    if (done === last.current + 1) setBurst((b) => b + 1)
    last.current = done
  }, [done])
  const hour = new Date().getHours(),
    greet = hour < 12 ? 'morning' : hour < 17 ? 'afternoon' : 'evening'
  const reduce = useReducedMotion(),
    mx = useMotionValue(0),
    my = useMotionValue(0)
  const config = { stiffness: 90, damping: 14 },
    x = useSpring(mx, config),
    y = useSpring(my, config)
  return (
    <section
      className="hero"
      onPointerMove={(e) => {
        if (reduce || e.pointerType !== 'mouse') return
        const b = e.currentTarget.getBoundingClientRect()
        mx.set(23 * ((e.clientX - b.left) / b.width - 0.5))
        my.set(13 * ((e.clientY - b.top) / b.height - 0.5))
      }}
      onPointerLeave={() => {
        mx.set(0)
        my.set(0)
      }}
    >
      <div className="orbitLines">
        <i />
        <i />
        <i />
        <i />
      </div>
      <motion.div
        className="art"
        style={{ x, y }}
        initial={{ opacity: 0, scale: 0.8, rotate: -15 }}
        animate={{ opacity: 1, scale: 1, rotate: 0 }}
        transition={{ ...spring, stiffness: 100, damping: 14 }}
      >
        <Image unoptimized priority src={knot} alt="" draggable="false" />
      </motion.div>
      <div className="greeting">
        <div className="date">
          <CalendarDays size={15} />
          {new Date().toLocaleDateString('en-US', {
            timeZone: 'Asia/Riyadh',
            weekday: 'long',
            month: 'long',
            day: 'numeric',
          })}
        </div>
        <h1>
          Good {greet}, {name.split(' ')[0]}
          <Shine />
        </h1>
        <p>
          {total > done ? (
            <>
              {partial ? 'Loaded' : 'You have'}{' '}
              <strong>
                {total - done} {total - done === 1 ? 'task' : 'tasks'}
              </strong>{' '}
              left today
              {overdue ? (
                <>
                  , including <b>{overdue} overdue</b>.
                </>
              ) : (
                '.'
              )}
            </>
          ) : partial ? (
            'Checking your queue…'
          ) : (
            'You’re all caught up for today.'
          )}
        </p>
      </div>
      <div className="daily">
        <div className="meter">
          <svg viewBox="0 0 100 100">
            <circle cx="50" cy="50" r="43" stroke="#d8ede0" />
            <motion.circle
              cx="50"
              cy="50"
              r="43"
              stroke="url(#meter)"
              strokeLinecap="round"
              initial={{ pathLength: 0 }}
              animate={{ pathLength: pending || partial ? 0 : pct / 100 }}
              transition={{ duration: 0.86, ease: [0.22, 0.85, 0.35, 1] }}
            />
            <defs>
              <linearGradient id="meter">
                <stop stopColor="#33bd80" />
                <stop offset="1" stopColor="#00834e" />
              </linearGradient>
            </defs>
          </svg>
          <strong key={pct}>{pending || partial ? '—' : pct + '%'}</strong>
          {burst > 0 && !reduce && (
            <span aria-hidden className="burst" key={'p' + burst}>
              {Array.from({ length: 16 }, (_, i) => {
                const a = i * 0.393 * 1.0,
                  dist = 46 + ((i * 17) % 28)
                return (
                  <motion.i
                    key={i}
                    style={{ backgroundColor: ['#23ac76', '#ed90ec', '#56c7bf', '#ffb057'][i % 4] }}
                    initial={{ opacity: 0, scale: 0 }}
                    animate={{
                      opacity: [0, 1, 1, 0],
                      scale: [0, 1, 1, 0.55],
                      x: [Math.cos(a) * 18, Math.cos(a) * dist, Math.cos(a) * (dist + 12)],
                      y: [Math.sin(a) * 18, Math.sin(a) * dist, Math.sin(a) * (dist + 6) + 14],
                      rotate: [0, i * 20],
                    }}
                    transition={{ duration: 0.86, delay: (i % 4) * 0.035, ease: 'easeOut' }}
                  />
                )
              })}
            </span>
          )}
        </div>
        <div>
          <h3>Daily progress</h3>
          <p>
            {pending
              ? 'Progress unavailable'
              : partial
                ? done + ' completed today'
                : done + ' of ' + total + ' tasks completed'}
          </p>
          <button className="btn ink" onClick={start} disabled={total === done}>
            {total === done ? (
              <>
                <CheckCheck size={15} />
                {partial ? 'Checking' : 'All done'}
              </>
            ) : (
              <>
                <Play size={13} fill="currentColor" />
                Start focus
              </>
            )}
          </button>
        </div>
      </div>
    </section>
  )
}
export function CheckBox({
  done,
  onClick,
  label,
}: {
  done: boolean
  onClick: () => void
  label: string
}) {
  return (
    <button
      role="checkbox"
      aria-label={label}
      aria-checked={done}
      title={label}
      className={'check ' + (done ? 'checked' : '')}
      onClick={(e) => {
        e.stopPropagation()
        onClick()
      }}
    >
      <span>
        <Check size={13} strokeWidth={2.8} />
      </span>
    </button>
  )
}
