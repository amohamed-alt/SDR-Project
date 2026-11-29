import {
  MEETING_CREATOR_MARITA_OWNER,
  MEETING_CREATOR_DANIEL_OWNER,
  type CreatorQueueRow,
} from "./meeting-creator-queue.ts";

export type CreatorSdrPlan = {
  ownerId: string;
  name: "Marita" | "Daniel";
  target: number;
  newTarget: number;
  followUpTarget: number;
  newShortfall: number;
  followUpShortfall: number;
  maxReactivation: number;
  newAccounts: number;
  reactivationAccounts: number;
  total: number;
  shortfall: number;
  candidates: CreatorQueueRow[];
};

export function planCreatorDay(
  queue: readonly CreatorQueueRow[],
  options: { targetPerSdr?: number; maxReactivationFraction?: number } = {},
): CreatorSdrPlan[] {
  const target = Math.min(100, Math.max(1, Math.round(options.targetPerSdr ?? 100)));
  const newTarget = Math.min(75, Math.round(target * 0.75));
  const followUpTarget = target - newTarget;
  // This legacy source finds alternate people at previously attempted accounts.
  // It cannot establish a genuine follow-up with the same person. Those accounts
  // remain a separate research source; the operating plan reads real CRM history.
  const maxReactivation = 0;
  const assigned = new Set<string>();
  return ([
    { ownerId: MEETING_CREATOR_MARITA_OWNER, name: "Marita" as const },
    { ownerId: MEETING_CREATOR_DANIEL_OWNER, name: "Daniel" as const },
  ]).map((owner) => {
    const eligible = queue.filter((row) => row.status === "call_ready" && row.sdrId === owner.ownerId)
      .sort((a,b)=>b.priority-a.priority || a.key.localeCompare(b.key));
    const netNew = eligible.filter((row)=>row.motion === "new_contact");
    const selected: CreatorQueueRow[] = [];
    for(const row of netNew) {
      if(selected.length >= newTarget)break;
      if(assigned.has(row.domain))continue;
      selected.push(row);assigned.add(row.domain);
    }
    return {
      ownerId:owner.ownerId,name:owner.name,target,newTarget,followUpTarget,maxReactivation,
      newShortfall:Math.max(0,newTarget-selected.length),followUpShortfall:followUpTarget,
      newAccounts:selected.filter((x)=>x.motion === "new_contact").length,
      reactivationAccounts:selected.filter((x)=>x.motion === "reactivation").length,
      total:selected.length,shortfall:Math.max(0,target-selected.length),candidates:selected,
    };
  });
}
