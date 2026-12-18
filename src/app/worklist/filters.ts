import type { WorkspaceTask } from '../../lib/workspace-task-types'
import { normalizeCountry } from '../../lib/country-normalization.ts'
import { employeeBand } from '../../lib/saudi-coverage-learning.ts'
import type { Task } from './queue'

const facets = ['country', 'industry', 'company', 'size', 'status', 'reason'] as const
export type FilterOptions = Record<(typeof facets)[number], string[]>
export type Filters = FilterOptions & {
  companySearch: string
  from: string
  to: string
  undated?: boolean
  min: string
  max: string
}
export const blankFilters: Filters = {
  country: [], industry: [], company: [], companySearch: '', from: '', to: '', undated: false,
  min: '', max: '', size: [], status: [], reason: [],
}
export const unknown = 'Unknown'
const label = (value?: string) => value?.trim() || unknown

// An employee band is useful for grouping, but never proves an exact count.
export function sizeLabel(raw: WorkspaceTask): string {
  return raw.companySize?.trim() || employeeBand(raw.employeeCount ?? 0)
}

const values = {
  country: (t: Task) => label(normalizeCountry(t.raw.country || '')),
  industry: (t: Task) => label(t.raw.industry),
  company: (t: Task) => label(t.raw.company),
  size: (t: Task) => sizeLabel(t.raw),
  status: (t: Task) => label(t.leadLabel),
  reason: (t: Task) => label(t.reason),
}
const collator = new Intl.Collator('en', { numeric: true, sensitivity: 'base' })
function sortLabels(a: string, b: string) {
  return Number(a === unknown) - Number(b === unknown) || collator.compare(a, b)
}
function sortSizes(a: string, b: string) {
  return Number(b === 'Below 200') - Number(a === 'Below 200') || sortLabels(a, b)
}

export function filterOptions(tasks: readonly Task[]): FilterOptions {
  const options: FilterOptions = { country: [], industry: [], company: [], size: [], status: [], reason: [] }
  for (const field of facets) {
    options[field] = [...new Set(tasks.map(values[field]))].sort(field === 'size' ? sortSizes : sortLabels)
  }
  return options
}

function validDay(day: string) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(day)) return false
  const date = new Date(day + 'T00:00:00Z')
  return Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === day
}
export function filterError(f: Filters): string {
  if (!f.undated) {
    if ((f.from && !validDay(f.from)) || (f.to && !validDay(f.to))) return 'Enter a valid date.'
    if (f.from && f.to && f.from > f.to) return 'Start date must be on or before the end date.'
  }
  for (const n of [f.min, f.max]) {
    if (n && (!/^\d+$/.test(n) || !Number.isSafeInteger(Number(n))))
      return 'Enter a whole number of employees, zero or higher.'
  }
  return f.min && f.max && Number(f.min) > Number(f.max)
    ? 'Minimum employees cannot exceed the maximum.'
    : ''
}

export function filterCount(f: Filters) {
  const active = facets.filter((field) => f[field].length || (field === 'company' && f.companySearch.trim()))
  return active.length + Number(!!(f.from || f.to || f.undated)) + Number(!!(f.min || f.max))
}

// Selections within one field are alternatives. All active fields must match.
// Task.day is the Riyadh calendar date, so both ends of the range are inclusive.
export function matchesFilters(t: Task, f: Filters): boolean {
  if (f.undated) {
    if (t.day) return false
  } else if ((f.from || f.to) && (!t.day || (f.from && t.day < f.from) || (f.to && t.day > f.to))) {
    return false
  }
  if (f.min || f.max) {
    const n = t.raw.employeeCount
    if (n === undefined || !Number.isSafeInteger(n) || n < 0 ||
        (f.min && n < Number(f.min)) || (f.max && n > Number(f.max))) return false
  }
  const term = f.companySearch.trim()
  if (term && !t.raw.company.toLowerCase().includes(term.toLowerCase())) return false
  for (const field of facets) {
    if (f[field].length && !f[field].includes(values[field](t))) return false
  }
  return true
}
