import { useMemo, useState } from 'react'
import {
  CalendarDays,
  Building2,
  Check,
  Layers3,
  Search,
  Users,
  BadgeCheck,
  Factory,
  Globe2,
  X,
  ListFilter,
  ArrowRight,
} from 'lucide-react'
import { motion } from 'motion/react'
import {
  filterError,
  filterOptions,
  blankFilters,
  matchesFilters,
  type Filters,
  type FilterOptions,
} from './filters'
import { dateFrom, type Task } from './queue'
import { normalizeCountry } from '@/lib/country-normalization'
import { Modal } from './ui'

const facets = [
  ['country', 'Country', Globe2],
  ['reason', 'Task type', Layers3],
  ['status', 'Lead status', BadgeCheck],
  ['industry', 'Industry', Factory],
  ['company', 'Account', Building2],
  ['date', 'Due date', CalendarDays],
  ['size', 'Company size', Users],
  ['employees', 'Employee count', ListFilter],
] as const
export type Facet = (typeof facets)[number][0]
function selection(f: Filters, k: Facet) {
  if (k === 'date')
    return f.undated
      ? 'No date'
      : f.from && f.to && f.from === f.to
        ? f.from
        : f.from || f.to
          ? (f.from || 'Any') + ' – ' + (f.to || 'Any')
          : ''
  if (k === 'employees') return f.min || f.max ? (f.min || '0') + ' – ' + (f.max || '∞') : ''
  const items = f[k]
  return items.length
    ? items[0] + (items.length > 1 ? ' +' + (items.length - 1) : '')
    : k === 'company'
      ? f.companySearch.trim()
      : ''
}
export function ActiveFilters({
  value,
  edit,
  set,
}: {
  value: Filters
  edit: (f: Facet) => void
  set: (v: Filters) => void
}) {
  return (
    <>
      {facets.map(([k, label]) => {
        const v = selection(value, k)
        if (!v) return null
        const clear = () =>
          set({
            ...value,
            ...(k === 'date'
              ? { from: '', to: '', undated: false }
              : k === 'employees'
                ? { min: '', max: '' }
                : k === 'company'
                  ? { company: [], companySearch: '' }
                  : { [k]: [] }),
          })
        return (
          <span className="facet-tag" key={k}>
            <button onClick={() => edit(k)} title={label + ' · ' + v}>
              {label} · {v}
            </button>
            <button onClick={clear} aria-label={'Remove ' + label}>
              <X size={13} />
            </button>
          </span>
        )
      })}
    </>
  )
}
type Props = {
  initial: Facet
  value: Filters
  apply: (next: Filters) => void
  close: () => void
  tasks: Task[]
  scope: string
  partial: boolean
  byToday: boolean
}
export function QueueFilters({ initial, value, apply, close, tasks, scope, partial, byToday }: Props) {
  const [active, select] = useState<Facet>(initial)
  const [draft, update] = useState(value)
  const [query, search] = useState('')
  const [max, limit] = useState(60)
  const [, , Icon] = facets.find((f) => f[0] === active)!
  const scoped = byToday && !draft.from && !draft.to && !draft.undated
  const available = useMemo(
    () => (scoped ? tasks.filter((t) => !t.day || t.day <= dateFrom()) : tasks),
    [tasks, scoped],
  )
  const options = useMemo(() => filterOptions(available), [available])
  const error = filterError(draft)
  const total = error ? 0 : available.filter((t) => matchesFilters(t, draft)).length
  const change = (patch: Partial<Filters>) => update((old) => ({ ...old, ...patch }))
  function toggle(k: keyof FilterOptions, v: string) {
    const items = draft[k]
    change({ [k]: items.includes(v) ? items.filter((x) => x !== v) : [...items, v] })
  }
  const dateRange = (from: string, to: string, undated = false) => change({ from, to, undated })
  const days = [
    ['Any day', '', ''],
    ['Yesterday', dateFrom(-1), dateFrom(-1)],
    ['Today', dateFrom(), dateFrom()],
    ['Tomorrow', dateFrom(1), dateFrom(1)],
    ['Last 7 days', dateFrom(-6), dateFrom()],
    ['Next 7 days', dateFrom(1), dateFrom(7)],
  ]
  function optionsList(k: keyof FilterOptions) {
    const term = query.trim().toLowerCase()
    const values = Array.from(new Set([...options[k], ...draft[k]])).filter((v) =>
      v.toLowerCase().includes(term) || (k === 'country' && v === normalizeCountry(term)),
    )
    return (
      <>
        {(k === 'company' || k === 'country' || k === 'industry' || options[k].length > 10) && (
          <label className="refine-search">
            <Search size={16} />
            <input
              placeholder={k === 'company' ? 'Find an account…' : 'Search values…'}
              aria-label="Search filter options"
              value={query}
              onChange={(e) => {
                search(e.target.value)
                limit(60)
              }}
            />
            {query && (
              <button aria-label="Clear search" onClick={() => search('')}>
                <X size={14} />
              </button>
            )}
          </label>
        )}
        {k === 'company' && query.trim() && (
          <button
            className="contains"
            onClick={() => {
              change({ companySearch: query.trim(), company: [] })
              search('')
            }}
          >
            Name contains “{query.trim()}” <ArrowRight size={14} />
          </button>
        )}
        {k === 'company' && draft.companySearch && (
          <button className="contains" onClick={() => change({ companySearch: '' })}>
            Contains “{draft.companySearch}” <X size={13} />
          </button>
        )}
        <div className="facet-choices">
          {values.slice(0, max).map((v) => (
            <button
              key={v}
              aria-pressed={draft[k].includes(v)}
              onClick={() => {
                if (k === 'company' && draft.companySearch) change({ companySearch: '' })
                toggle(k, v)
              }}
            >
              <span>{draft[k].includes(v) && <Check size={13} />}</span>
              <bdi>{v}</bdi>
            </button>
          ))}
          {!values.length && <p>No matching values in this queue.</p>}
          {values.length > max && (
            <button onClick={() => limit((n) => n + 60)}>Show more accounts or values</button>
          )}
        </div>
      </>
    )
  }
  return (
    <Modal title="Filter tasks" close={close} cls="refine-modal">
      <div className="refine-body">
        <nav aria-label="Filter fields">
          {facets.map(([k, label, I]) => (
            <button
              key={k}
              aria-pressed={k === active}
              onClick={() => {
                select(k)
                search('')
                limit(60)
              }}
            >
              <I size={16} />
              {label}
              {selection(draft, k) && <i />}
            </button>
          ))}
        </nav>
        <motion.div
          className="refine-fields"
          key={active}
          initial={{ opacity: 0, x: 6 }}
          animate={{ opacity: 1, x: 0 }}
          transition={{ duration: 0.16 }}
        >
          <div className="facet-head">
            <Icon size={17} />
            <h3>{facets.find((f) => f[0] === active)?.[1]}</h3>
            {selection(draft, active) && (
              <button
                onClick={() =>
                  active === 'date'
                    ? dateRange('', '')
                    : active === 'employees'
                      ? change({ min: '', max: '' })
                      : active === 'company'
                        ? change({ companySearch: '', company: [] })
                        : change({ [active]: [] })
                }
              >
                Clear
              </button>
            )}
          </div>
          {active === 'date' ? (
            <>
              <p>Task deadlines use Riyadh time. Both dates are included.</p>
              <div className="range-presets">
                {days.map(([name, start, end]) => (
                  <button
                    key={name}
                    aria-pressed={!draft.undated && draft.from === start && draft.to === end}
                    onClick={() => dateRange(start, end)}
                  >
                    {name}
                  </button>
                ))}
                <button aria-pressed={!!draft.undated} onClick={() => dateRange('', '', true)}>
                  No date
                </button>
              </div>
              <div className="range-inputs">
                <label>
                  From
                  <input
                    type="date"
                    value={draft.from}
                    onChange={(e) => dateRange(e.target.value, draft.to)}
                  />
                </label>
                <label>
                  Through
                  <input
                    type="date"
                    value={draft.to}
                    onChange={(e) => dateRange(draft.from, e.target.value)}
                  />
                </label>
              </div>
            </>
          ) : active === 'employees' ? (
            <>
              <p>Use either limit or both. This filter needs an exact headcount in HubSpot.</p>
              <div className="range-inputs">
                <label>
                  Minimum
                  <input
                    type="number"
                    min="0"
                    placeholder="0"
                    value={draft.min}
                    onChange={(e) => change({ min: e.target.value })}
                  />
                </label>
                <label>
                  Maximum
                  <input
                    type="number"
                    min="0"
                    placeholder="Any"
                    value={draft.max}
                    onChange={(e) => change({ max: e.target.value })}
                  />
                </label>
              </div>
              <div className="range-presets">
                {[
                  ['1', '50'],
                  ['51', '200'],
                  ['201', '500'],
                  ['501', '1000'],
                  ['1001', ''],
                ].map(([min, max]) => (
                  <button
                    key={min}
                    aria-pressed={min === draft.min && max === draft.max}
                    onClick={() => change({ min, max })}
                  >
                    {min + (max ? '–' + max : '+')}
                  </button>
                ))}
              </div>
            </>
          ) : (
            <>
              {active === 'size' && (
                <p>Company ranges use the CRM value or a band based on the recorded headcount.</p>
              )}
              {optionsList(active)}
            </>
          )}
        </motion.div>
      </div>
      {error && (
        <p role="alert" className="refine-error">
          {error}
        </p>
      )}
      <footer>
        <button
          className="refine-reset"
          onClick={() => {
            update(blankFilters)
            search('')
          }}
        >
          Reset all
        </button>
        <small>
          {scoped ? 'Due by today' : scope}
          {partial ? ' · Loading' : ''}
        </small>
        <button className="btn primary" disabled={!!error} onClick={() => apply(draft)}>
          Show {total.toLocaleString('en')} {total === 1 ? 'task' : 'tasks'} <ArrowRight size={14} />
        </button>
      </footer>
    </Modal>
  )
}
