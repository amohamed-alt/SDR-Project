export const MAQSAM_CALLS_API: string;
export const MAQSAM_AGENT_DEFAULTS: Readonly<{ marita: string; daniel: string }>;
export function maqsamAuthorization(basic?: string, key?: string, secret?: string): string;
export type MaqsamAgentKey = "marita" | "daniel" | "unknown";
export function maqsamAgentKey(agent: { email?: string; name?: string; agentEmail?: string; agentName?: string }, identities?: { maritaEmail?: string; danielEmail?: string }): MaqsamAgentKey;
export function isCompletedMaqsamCall(record: { state?: string }): boolean;
