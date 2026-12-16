import type { SdrKey } from './sdr-owners.ts'

export const corrections = {
  closed: 'Opening is closed',
  wrongCompany: 'Different employer',
  noEmail: 'CVs no longer accepted by email',
  email: 'CVs accepted by HR email',
  portal: 'Applications now use a portal',
  linkedin: 'Applications now use LinkedIn',
  changedAts: 'ATS changed or incorrectly identified',
  unknown: 'Hiring information needs verification',
  verified: 'Current information rechecked',
} as const
export const evidenceSources = {
  buyer: 'Confirmed directly by the employer',
  website: 'Checked the employer’s public posting',
  record: 'Verified the updated company record',
} as const
export type Correction = keyof typeof corrections
export type Provenance = keyof typeof evidenceSources
export type HiringReview =
  | {
      status: 'held' | 'released'
      revision: number
      at: string
      owner: SdrKey
      reviewer: SdrKey | 'manager'
      correction: Correction
      source: Provenance
    }
  | { status: 'unavailable' }
