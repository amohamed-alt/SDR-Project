import type { WorkspaceTask } from '@/lib/workspace-task-types'
import { dateFrom, mapQueue, type Kind } from './queue'
import type { SdrSummary } from '@/lib/sdr-comparison'
// Synthetic data only, for loopback QA and time-limited guest simulations.
export function sample() {
  const rows: [string, string, string, Kind, number, string][] = [
    ['Maya Hassan', 'Head of People', 'Acme Labs', 'Call', -1, '10:00'],
    ['Daniel Brooks', 'Talent Director', 'Northline', 'Email', -1, '13:30'],
    ['Sophie Chen', 'HR Director', 'Solace', 'LinkedIn', 0, '20:00'],
    ['Omar Mansour', 'People Operations', 'Atlas Labs', 'WhatsApp', 0, '20:30'],
    ['Marcus Reed', 'Director of HR', 'Lumen', 'Call', 0, '21:00'],
    ['Emily Grant', 'Head of Talent', 'Cascade', 'Email', 0, '21:20'],
    ['Ava Wilson', 'Chief People Officer', 'Mosaic', 'Call', 0, '22:00'],
    ['Ken Tan', 'Head of Talent', 'Horizon', 'LinkedIn', 0, '22:30'],
    ['Sarah Malik', 'HR Director', 'Pioneer', 'WhatsApp', 1, '10:00'],
    ['James Parker', 'Recruitment Manager', 'Arbor', 'Call', 2, '12:00'],
  ]
  const tasks: WorkspaceTask[] = rows.map(([name, title, company, channel, day, time], i) => ({
    owner: 'marita',
    insights: true,
    leadStatus: [
      'IN_PROGRESS',
      'ATTEMPTED_TO_CONTACT',
      'NEW',
      'IN_PROGRESS',
      'NEW',
      'NEW',
      'NEW',
      'BAD_TIMING',
      'NEW',
      'NEW',
    ][i],
    industry: [
      'Technology',
      'Banking',
      'Healthcare',
      'Technology',
      'Education',
      'Hospitality',
      'Retail',
      'Banking',
      'Healthcare',
      'Education',
    ][i],
    employeeCount: [420, 1200, 49, 230, 850, 2200, 160, 100, 2300, 45][i],
    inProgressReason: i === 0 ? 'Follow up: Prospect Interested' : undefined,
    onlineSource: i === 6 || i === 8,
    lastContacted: i === 0 || i === 1 || i === 3 ? dateFrom(-2) + 'T10:30:00+03:00' : '',
    id: String(200 + i),
    contactId: String(300 + i),
    companyId: String(400 + i),
    country: 'United Arab Emirates',
    contactUrl: '',
    taskUrl: '',
    firstName: name.split(' ')[0],
    lastName: name.split(' ')[1],
    company,
    title,
    domain: 'example.test',
    phone: '+1 202 555 010' + i,
    email: name.split(' ')[0].toLowerCase() + '@example.test',
    linkedin: '',
    emailOptOut: false,
    whatsappOptIn: true,
    doNotContact: false,
    assignedByAbdullah: false,
    status: i === 0 || i === 3 ? 'IN_PROGRESS' : 'NOT_STARTED',
    priority: [0, 2, 3, 6].includes(i) ? 'HIGH' : 'MEDIUM',
    subject: channel + ' · ' + name,
    kind: [0, 1, 3].includes(i) ? 'followup' : 'new',
    trials: i === 0 || i === 4 ? {
      attempts:i === 0 ? 1 : 2, lastAttempt: Date.now()-86400000, connected:false, replied:false,
      wrong:false, exhausted:false, email:true, whatsapp:false, linkedin:false,
    } : undefined,
    type: channel === 'Call' ? 'CALL' : channel === 'Email' ? 'EMAIL' : 'TODO',
    due: dateFrom(day) + 'T' + time + ':00+03:00',
    context:
      i === 0
        ? 'Ask Maya about the hiring timeline for the new Dubai team.'
        : 'Discuss the hiring plan for ' + company + '.',
  }))
  // Training fixtures only. Real feeds come from the authenticated task route.
  const checkedAt = new Date().toISOString()
  for (const [i, t] of tasks.entries()) {
    if (i > 5) continue
    const email = i === 0 || i === 2
    const vendor = i === 0 || i === 4
    t.ats = {
      linked: true,
      vendor: vendor ? 'Greenhouse' : '',
      status: vendor ? 'detected' : i === 2 ? 'not_detected' : 'unclear',
      careerUrl: 'https://example.org/careers',
      evidenceUrl: vendor ? 'https://example.org/application' : '',
      careerNotFound: false,
    }
    t.recruiting = {
      posting: i < 3 ? ['linkedin'] : ['company_careers'],
      methods: email
        ? ['recruitment_email']
        : vendor
          ? ['ats_portal']
          : i === 1
            ? ['linkedin_apply']
            : ['direct_cv_form'],
      observed: dateFrom(-2),
      confidence: vendor ? 'high' : undefined,
      assessed: dateFrom(-2),
      links: [
        {
          channel: i < 3 ? 'linkedin' : 'company_careers',
          url: i < 3 ? 'https://www.linkedin.com/company/example/jobs/' : 'https://example.org/careers',
        },
        {
          channel: email
            ? 'recruitment_email'
            : i === 1
              ? 'linkedin_apply'
              : vendor
                ? 'ats_portal'
                : 'direct_cv_form',
          url: 'https://example.org/careers',
        },
      ],
    }
    if (i === 0 || i === 4)
      t.hiring = {
        status: 'verified',
        activeJobs: 1,
        newJobs7d: 1,
        checkedAt,
        sourceUrl: 'https://example.org/careers',
        jobs: [
          {
            title: i === 0 ? 'Customer Success Manager' : 'Math Teacher',
            excerpt:
              i === 0
                ? 'Handle customer complaints, resolve issues and review customer feedback.'
                : 'Teach math classes and prepare lesson plans.',
            postedAt: dateFrom(-2),
            location: 'Dubai',
            url: 'https://example.org/jobs/opening',
          },
        ],
      }
  }
  if (tasks[4]?.hiring) {
    const h = tasks[4].hiring
    h.jobs[0].title = 'Graduate Development Program'
    h.jobs[0].excerpt = 'Review invoices and coordinate customer service requests.'
    h.graduate = {
      kind: 'graduate',
      title: h.jobs[0].title,
      url: h.jobs[0].url,
      postedAt: h.jobs[0].postedAt,
    }
    h.applyVia = 'form'
    h.applyUrl = h.sourceUrl
    h.changes = [
      {
        kind: 'application',
        before: 'HR email',
        after: 'CV form',
        previousAt: dateFrom(-4) + 'T10:00:00+03:00',
        previousUrl: h.sourceUrl,
        url: h.sourceUrl,
      },
    ]
  }
  tasks.push({
    ...tasks[0],
    id: '4555',
    due: dateFrom(2) + 'T11:00:00+03:00',
    type: 'EMAIL',
    status: 'NOT_STARTED',
    priority: 'MEDIUM',
    kind: 'followup',
    subject: 'Follow-up · Email · Maya Hassan',
    context: 'Send a short hiring timeline for the Dubai team.',
  })
  tasks.push({
    ...tasks[2],
    id: '4556',
    contactId: '4557',
    firstName: 'Hidden',
    lastName: 'Sample',
    leadStatus: 'UNQUALIFIED',
  })
  const dailyActivities = [3, 7, 2, 6, 9, 5, 4].map((n, i) => ({
    date: dateFrom(i - 6),
    tasksCompleted: n,
    calls: n + 2,
    connected: n - 1,
    emailsSent: n,
    whatsAppMessages: n % 3,
    linkedinMessages: n % 4,
    meetingsBooked: n % 2,
    tasksDue: 12,
  }))
  return {
    data: { ...mapQueue(tasks), partial: false },
    report: {
      meta: {
        ownerName: 'Local preview',
        from: dateFrom(-6),
        to: dateFrom(),
        generatedAt: new Date().toISOString(),
        isDemo: true,
        warnings: [],
      },
      kpis: { completedTasks: 36 },
      dailyActivities,
    } as unknown as SdrSummary,
  }
}
