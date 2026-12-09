export type HubSpotProperties = Record<string, string | null | undefined>;

export interface HubSpotRecord {
  id: string;
  properties: HubSpotProperties;
  createdAt?: string;
  updatedAt?: string;
  archived?: boolean;
}

export interface HubSpotOwner {
  id: string;
  userId?: string;
  name: string;
  email?: string;
}

export interface ChartDatum {
  name: string;
  value: number;
  secondary?: number;
  amount?: number;
}

export interface LabelOption {
  value: string;
  label: string;
}

export interface DailyActivityDatum {
  date: string;
  calls: number;
  connected: number;
  tasksCompleted: number;
  tasksDue: number;
  meetingsBooked: number;
  meetingsCreated?: number;
  meetingsBookedInHubSpot?: number;
  meetingsHeld?: number;
  emailsSent: number;
  outgoingEmailsLogged?: number;
  whatsAppMessages: number;
  linkedinMessages?: number;
}

export interface KpiMetric {
  value: number;
  previous?: number;
  rate?: number;
}

export interface DashboardKpis {
  portfolioContacts: number;
  newContacts: number;
  companies: number;
  calls: number;
  connectedCalls: number;
  connectionRate: number;
  bookedMeetings: number;
  completedMeetings: number;
  meetingCompletionRate: number;
  openTasks: number;
  overdueTasks: number;
  dueToday: number;
  dueTomorrow: number;
  highPriorityOpenTasks: number;
  completedTasks: number;
  emailsSent: number;
  emailReplies: number;
  emailReplyRate: number;
  dealsCreated: number;
  openDeals: number;
  pipelineValue: number;
  untouchedContacts: number;
  untouchedOver24h: number;
  noNextActivity: number;
  nextActivityCoverage: number;
  leadResponseCoverage: number;
  medianLeadResponseHours: number;
}

export interface QualityMetric {
  key: string;
  label: string;
  complete: number;
  total: number;
  rate: number;
}

export interface GtmIntelligenceSignals {
  staleDeals: { count: number; ids: string[] };
  dealsWithoutFutureActivity: { count: number; ids: string[] };
  dealsWithOverdueCloseDate: { count: number; ids: string[] };
  meetingsWithoutFollowUp: { count: number; ids: string[] };
  completedMeetingsWithoutProgression: { count: number; ids: string[] };
  noShowMeetings: { count: number; ids: string[] };
  highEngagementAccountsWithoutMeeting: { count: number; ids: string[] };
  contactsWithConnectedCallsWithoutMeeting: { count: number; ids: string[] };
  meetingToDealConversion: { numerator: number; denominator: number; rate: number };
  connectedCallToMeetingConversion: { numerator: number; denominator: number; rate: number };
  accountEngagement: Array<{
    companyId: string;
    score: number;
    connectedCalls: number;
    emailReplies: number;
    emailClicks: number;
    emailOpens: number;
    hasMeeting: boolean;
  }>;
  leadResponseSla: {
    eligible: number;
    met: number;
    missing: number;
    rate: number;
    overdueIds: string[];
  };
  missingContactInfo: {
    missingPhone: { count: number; ids: string[] };
    missingEmail: { count: number; ids: string[] };
    missingLinkedIn: { count: number; ids: string[] };
    missingAny: { count: number; ids: string[] };
  };
}

export interface AlertItem {
  id: string;
  severity: "critical" | "warning" | "info";
  title: string;
  detail: string;
  count: number;
  action: string;
}

export interface ContactRow {
  id: string;
  name: string;
  email: string;
  phone: string;
  linkedinUrl: string;
  title: string;
  company: string;
  country: string;
  originalSource: string;
  originalSourceDetail: string;
  latestSource: string;
  latestSourceDetail: string;
  recordSource: string;
  recordSourceDetail: string;
  leadSource: string;
  contactSource: string;
  leadStatus: string;
  lifecycleStage: string;
  tier: string;
  contactPriority: string;
  persona: string;
  emailStatus: string;
  phoneStatus: string;
  createdAt: string;
  lastContacted: string;
  nextActivity: string;
  leadResponseTimeHours: number | null;
  hasConnectedCall: boolean;
  hasMeeting: boolean;
  hasDeal: boolean;
  hasOpenDeal: boolean;
  qualityIssues: string[];
  priorityScore: number;
  url: string;
  companyUrl?: string;
}

export interface ActivityRow {
  bookedInPeriod?: boolean;
  heldInPeriod?: boolean;
  id: string;
  type: "Call" | "Meeting" | "Task" | "Email" | "WhatsApp" | "LinkedIn";
  subject: string;
  status: string;
  detail: string;
  assignedTo: string;
  occurredAt: string;
  metricAt: string;
  dueAt: string;
  dueBucket: string;
  isOpen: boolean;
  isHighPriority: boolean;
  opened: boolean;
  clicked: boolean;
  replied: boolean;
  relatedContactId?: string;
  relatedContactName?: string;
  relatedContactUrl?: string;
  relatedContactHasPhone?: boolean;
  relatedContactLinkedinUrl?: string;
  url: string;
}

export interface CompanyRow {
  id: string;
  name: string;
  domain: string;
  country: string;
  industry: string;
  employees: string;
  tier: string;
  ats: string;
  atsCategory: string;
  atsConfidence: string;
  associatedContacts: number;
  url: string;
}

export interface DealRow {
  id: string;
  name: string;
  stage: string;
  owner: string;
  amount: number;
  createdAt: string;
  closeDate: string;
  isOpen: boolean;
  url: string;
}

export interface FilterOptions {
  countries: LabelOption[];
  originalSources: LabelOption[];
  latestSources: LabelOption[];
  tiers: LabelOption[];
  personas: LabelOption[];
  owners: HubSpotOwner[];
}

export interface DashboardData {
  workspaceSummary?: { onlineLeads: number; untouchedOnlineLeads: number; meetingsToday: number; upcomingMeetings: number };
  hubspotMeetingEvidence?: ActivityRow[];
  hubspotMeetingCreatedEvidence?: ActivityRow[];
  meetingSheet?: import("./meeting-sheet-data.ts").SheetSnapshot & { scope?: string };
  meetingPerformance?: import("./meeting-performance.ts").MeetingPerformance;
  meta: {
    generatedAt: string;
    from: string;
    to: string;
    timezone: string;
    ownerId: string;
    ownerName: string;
    portalId: string;
    isDemo: boolean;
    warnings: string[];
    hubspotUrls: {
      contacts: string;
      companies: string;
      calls: string;
      meetings: string;
      tasks: string;
      emails: string;
      communications: string;
      deals: string;
    };
  };
  kpis: DashboardKpis;
  dailyActivities: DailyActivityDatum[];
  funnel: ChartDatum[];
  originalSources: ChartDatum[];
  latestSources: ChartDatum[];
  recordSources: ChartDatum[];
  integrationSources: ChartDatum[];
  sourceAudit: {
    integrationRecords: number;
    extensiveLighterRecords: number;
    formRecords: number;
    apiShare: number;
  };
  leadStatuses: ChartDatum[];
  lifecycleStages: ChartDatum[];
  callOutcomes: ChartDatum[];
  meetingOutcomes: ChartDatum[];
  meetingOwners: ChartDatum[];
  meetingSources: ChartDatum[];
  taskStatuses: ChartDatum[];
  taskDueBuckets: ChartDatum[];
  emailPerformance: ChartDatum[];
  countries: ChartDatum[];
  industries: ChartDatum[];
  atsPlatforms: ChartDatum[];
  dealStages: ChartDatum[];
  quality: QualityMetric[];
  intelligence: GtmIntelligenceSignals;
  alerts: AlertItem[];
  priorityContacts: ContactRow[];
  recentActivities: ActivityRow[];
  companies: CompanyRow[];
  deals: DealRow[];
  filterOptions: FilterOptions;
}

export interface DashboardFilters {
  from: string;
  to: string;
  ownerId: string;
  country?: string;
  originalSource?: string;
  latestSource?: string;
  tier?: string;
  persona?: string;
}
