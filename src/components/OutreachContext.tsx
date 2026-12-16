import { Factory, MapPin } from 'lucide-react'
import { outreachExample } from '@/lib/outreach-personal'
import type { WorkspaceTask } from '@/lib/workspace-task-types'
import s from './OutreachContext.module.css'

const countries = {
  'contact.country': 'HubSpot contact',
  'company.country': 'HubSpot company',
  'company.gtm_country': 'HubSpot company (GTM)',
}
const industries = {
  industry: 'HubSpot company',
  industry__tl_: 'HubSpot company (TL)',
  gtm_industry: 'HubSpot company (GTM)',
}

export function OutreachContext({ task }: { task: WorkspaceTask }) {
  const { country, countrySource, industry, industrySource, sector } = task
  // A suggested job based on the name or domain is never a CRM industry.
  const mapped = sector && sector !== 'unknown'
  const suggestion = !mapped && outreachExample(task, 'en').job
  return (
    <div className={s.context} role="group" aria-label="Country and industry">
      <dl>
        <div title={countrySource}>
          <dt>
            <MapPin size={13} aria-hidden />
            Country
            {country && countrySource && <span>· {countries[countrySource]}</span>}
          </dt>
          <dd><bdi>{country || 'Unknown'}</bdi></dd>
        </div>
        <div title={industrySource && 'company.' + industrySource}>
          <dt>
            <Factory size={13} aria-hidden />
            Industry
            {industry && industrySource && <span>· {industries[industrySource]}</span>}
          </dt>
          <dd><bdi>{industry || 'Unknown'}</bdi></dd>
        </div>
      </dl>
      {suggestion && (
        <div className={s.hint}>
          Suggested example from the company name or domain · {suggestion}. Verify before use.
        </div>
      )}
      {mapped && !industry && <div>Example based on company sector · {sector}</div>}
    </div>
  )
}
