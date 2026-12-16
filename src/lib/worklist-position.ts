// Navigation counts cards opened in the loaded, filtered list. Opening a
// card or moving past it says nothing about completion or CRM activity.
type Row = { id:string; due:string };
export const byTaskDue=(a:Row,b:Row)=>{
 const time=(row:Row)=>{
   const ms=Date.parse(row.due);
   return Number.isFinite(ms)?ms:Number.MAX_SAFE_INTEGER;
 };
 // HubSpot IDs are decimal and can exceed Number.MAX_SAFE_INTEGER.
 return time(a)-time(b)||a.id.length-b.id.length||(a.id<b.id?-1:a.id>b.id?1:0);
};

export function worklistPosition<T extends Pick<Row,"id">>(
 rows:readonly T[],selected:string,opened:ReadonlySet<string>,scan:"loading"|"ready"|"error",
){
 const index=selected?rows.findIndex(t=>t.id===selected):-1;
 let above=0,unopened=0;
 let earlier:T|undefined;
 for(const [i,t] of rows.entries()){
   if(index===i||opened.has(t.id))continue;
   unopened++;
   if(i<index){above++;earlier??=t}
 }
 const adjacent=index>=0?rows[index+1]:undefined;
 const restart=index>0&&scan==="ready"?rows[0]:undefined;
 const next=adjacent??earlier??restart;
 const label=adjacent?"Next task":earlier?"Open earlier task":restart?"Back to first":"Next task";
 return {position:index+1,unopened,above,next,label};
}
