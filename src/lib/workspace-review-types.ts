export const reviewOwners=["marita","daniel"] as const;
export type ReviewOwner=typeof reviewOwners[number];
export type ReviewSeed={
  id:string;owner:ReviewOwner;kind:"new"|"followup"|"unknown";managed:boolean;
};
export type CallEvidence="clear"|"attempt"|"connected"|"unknown";
export const reviewLabels={
  connected:"Connected call", attempted:"Attempted · no connection", activity:"Prior activity", notes:"Notes only",
  followup:"Protected follow-up", conflict:"Another SDR", protected:"Protected account",
  untouched:"No prior outreach", unknown:"Incomplete evidence",
};
export type Verdict=keyof typeof reviewLabels;
export type ReviewRow={
  companyId:string; name:string; tasks:ReviewSeed[]; verdict:Verdict;
  companyCalls:CallEvidence; contactCalls:CallEvidence; maqsam:CallEvidence;
  noConnected:boolean; strict:boolean; eligible:boolean; protected:boolean; conflict:boolean;
  notes:boolean; activity:boolean; followup:boolean; reasons:string[];
};
export function summarizeReview(rows:ReviewRow[],owner?:ReviewOwner){
  const result={
    tasks:0,unclassified:0,followups:0,newTasks:0,companies:0,missingLinks:0,
    noConnected:0,strict:0,eligible:0,connected:0,attempted:0,notesOnly:0,conflicts:0,
    incompleteCalls:0,hubspotNoConnected:0,maqsamUnknown:0,
    unclassifiedByResult:Object.fromEntries(Object.keys(reviewLabels).map(key=>[key,0])) as Record<Verdict,number>,
  };
  for(const row of rows){
    const seeds=owner?row.tasks.filter(t=>t.owner===owner):row.tasks;
    if(!seeds.length)continue;
    for(const seed of seeds){
      result.tasks++;
      if(seed.kind==="followup")result.followups++;
      else if(seed.kind==="new")result.newTasks++;
      else{
        result.unclassified++;
        result.unclassifiedByResult[row.verdict]++;
      }
    }
    if(!row.companyId){result.missingLinks+=seeds.length;continue}
    result.companies++;
    if(row.conflict)result.conflicts++;
    if(row.strict)result.strict++;
    if(row.eligible)result.eligible++;
    if(row.noConnected)result.noConnected++;
    else if(row.verdict==="connected")result.connected++;
    else result.incompleteCalls++;
    if(row.verdict==="attempted")result.attempted++;
    if(row.verdict==="notes")result.notesOnly++;
    if(row.maqsam==="unknown")result.maqsamUnknown++;
    if([row.companyCalls,row.contactCalls].every(x=>x==="clear"||x==="attempt"))result.hubspotNoConnected++;
  }
  return result;
}
export type ReviewCounts=ReturnType<typeof summarizeReview>;
export type ReviewReport={
  outdated?:boolean;
  startedAt:string;finishedAt:string;rows:ReviewRow[];team:ReviewCounts;
  byOwner:Record<ReviewOwner,ReviewCounts>;changed:number;
};
export type ReviewView={
  progress:null|{
    startedAt:string;stage:ReviewOwner|"companies";scanned:number;unclassified:number;companies:number;checked:number;
    total:Partial<Record<ReviewOwner,number>>;verifying?:number;refreshing?:boolean;mismatch?:boolean;
  };
  latest:ReviewReport|null;
};
