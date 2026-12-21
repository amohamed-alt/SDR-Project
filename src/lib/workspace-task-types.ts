import type { SdrKey } from "./sdr-owners";
import type { TaskKind } from "./workspace-task-kind";
import type { WorkspaceAtsInfo } from "./workspace-ats-fields";

export interface WorkspaceCandidate {
  contactId: string;
  contactUrl: string;
  companyId: string;
  company: string;
  domain: string;
  firstName: string;
  lastName: string;
  title: string;
  country: string;
  phone: string;
  email: string;
  linkedin: string;
  emailOptOut: boolean;
  doNotContact: boolean;
  whatsappOptIn: boolean;
  whatsappDeclined?: boolean;
  workspaceChannels?: import("./channel-preferences").ChannelStops;
}

export type WorkspaceScope = "today" | "overdue" | "all";
export type WorkspaceSector = "sports" | "airline" | "hospitality" | "retail" | "healthcare" | "education" |
  "banking" | "logistics" | "technology" | "unknown";
export interface WorkspaceTask extends WorkspaceCandidate {
  hiringReview?: import("./hiring-review-types").HiringReview;
  ats?: WorkspaceAtsInfo;
  recruiting?: import("./recruiting-evidence").RecruitingEvidence;
  hiring?: import("./task-hiring").TaskHiring;
  inboundCreatedAt?: string;
  firstEngagementMs?: number;
  leadStatus?: string;
  companyLeadStatus?: string;
  inProgressReason?: string;
  phoneDetails?: { label: "Mobile" | "Phone" | "Additional"; number: string }[];
  countrySource?: "contact.country" | "company.country" | "company.gtm_country";
  industry?: string;
  industrySource?: "industry" | "industry__tl_" | "gtm_industry";
  employeeCount?: number;
  companySize?: string;
  onlineSource?: boolean;
  /** Empty means HubSpot confirmed no contact date. Omitted means unknown. */
  lastContacted?: string;
  id: string;
  subject: string;
  kind: TaskKind;
  sector?: WorkspaceSector;
  due: string;
  priority: string;
  type: string;
  status: string;
  owner: SdrKey;
  taskUrl: string;
  context: string;
  assignedByAbdullah: boolean;
  managedNew?: boolean;
  insights?:boolean;
  /** An owned task with one verified contact but no authoritative company link. */
  contactOnly?: true;
  recentInbound?:boolean;
  form?:import("./inbound-evidence").FormEvidence;
  verifiedSignal?:boolean;
  workspaceStop?: {key:string;crmBlocked:boolean};
  manualDue?: boolean;
  /** A rep-set time has arrived. Surface it without changing the task's lane. */
  repScheduled?: boolean;
  trials?: import("./trial-sequence").Trials;
  ownershipConflict?: boolean;
  ownershipReason?: string;
  mailReceipt?:"uncertain"|"retry"|"review"|"logged";
}

export interface WorkspaceTasksResponse {
  tasks: WorkspaceTask[];
  after: string | null;
  total: number;
  owner: SdrKey;
}
export interface WorkspaceOnlineLead extends WorkspaceCandidate {
  form?:import("./inbound-evidence").FormEvidence;
  attention?:import("./inbound-evidence").Attention[];
  priorAttempts?:number;
  source: string;
  createdAt: string;
  leadStatus: string;
  taskId?: string;
}
export interface WorkspaceOnlineLeadsResponse {
  owner: SdrKey;
  items: WorkspaceOnlineLead[];
  after: string | null;
  scanned: number;
  unverified: number;
}
export interface WorkspaceCandidatesResponse {
  items: WorkspaceCandidate[];
  after: string | null;
  total: number;
  scanned: number;
}
export interface WorkspaceAssignment {
  contactId: string;
  status: "eligible" | "created" | "blocked" | "failed";
  reason?: string;
  taskId?: string;
  reused?: boolean;
}
