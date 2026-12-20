export type QueueRep = "marita" | "daniel";
export type OwnershipCounts = { open:number; affected:number; repaired:number; outstanding:number; linkGaps?:number };
export type OwnershipIssue = {
  id:string; rep:QueueRep; company:string; reason:string; target?:QueueRep;
  result:"repaired" | "review" | "pending" | "failed";
};
export type OwnershipReport = {
  at:string; mode:"scan" | "automatic"; byRep:Record<QueueRep,OwnershipCounts>;
  total:OwnershipCounts; issues:OwnershipIssue[]; lastRepair?:{at:string; count:number};
};
