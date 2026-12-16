import type { WorkspaceTask } from '@/lib/workspace-task-types'
import { dateFrom, mapQueue, type Kind } from './queue'
import type { SdrSummary } from '@/lib/sdr-comparison'
// Local visual QA only. Gate only enters this branch on an explicitly enabled loopback preview.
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
    priority: [0, 3, 6].includes(i) ? 'HIGH' : 'MEDIUM',
    subject: channel + ' · ' + name,
    kind: i % 3 === 0 ? 'followup' : 'new',
    type: channel === 'Call' ? 'CALL' : channel === 'Email' ? 'EMAIL' : 'TODO',
    due: dateFrom(day) + 'T' + time + ':00+03:00',
    context:
      i === 0
        ? 'Ask Maya about the hiring timeline for the new Dubai team.'
        : 'Discuss the hiring plan for ' + company + '.',
  }))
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
