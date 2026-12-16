import {randomUUID} from "node:crypto";
import {link,mkdir,readFile,readdir,unlink,writeFile} from "node:fs/promises";
import {join} from "node:path";
import {z} from "zod";
import {allowedConcern,flags,grades,points,type CallScope,type ReviewEntry,type ReviewState} from "./quality-rubric.ts";

const hash=z.string().regex(/^[A-Za-z0-9_-]{43}$/);
const grade=z.enum(grades);
const markSet=z.strictObject({reason:grade,listening:grade,next:grade,record:grade});
const review=z.discriminatedUnion("kind",[
 z.strictObject({kind:z.literal("sync")}),
 z.strictObject({kind:z.literal("insufficient")}),
 z.strictObject({kind:z.literal("observed"),source:z.enum(["recording","transcript"]),position:z.number().int().min(0).max(86400),
   marks:markSet,flag:z.enum(flags),heard:z.literal(true).optional(),checkedRecord:z.boolean()}),
]).refine(r=>r.kind!=="observed"||!!points(r)&&
  (r.checkedRecord||r.marks.record==="unclear"||r.marks.record==="na")&&
  (r.source==="recording"?r.heard===true:r.heard===undefined&&r.flag==="none")&&allowedConcern(r.flag,r.marks));
export const reviewInput=z.strictObject({
 id:hash,basis:hash,days:z.union([z.literal(1),z.literal(7)]),confirm:z.literal(true),
 revision:z.number().int().min(0).max(999998),review,
});
const stored=z.strictObject({id:hash,basis:hash,revision:z.number().int().positive().max(999999),
  at:z.number().int().positive(),review});
const folder=(id:string,root?:string)=>join(root??process.env.SDR_WORKSPACE_DIR??"/app/data/workspace","manager-quality",hash.parse(id));
const filename=(revision:number)=>String(revision).padStart(6,"0")+".json";

async function latest(id:string,root?:string){
 const dir=folder(id,root);
 let names:string[];
 try{names=await readdir(dir)}
 catch(e){if((e as NodeJS.ErrnoException).code==="ENOENT")return;throw e}
 const last=names.filter(n=>/^\d{6}\.json$/.test(n)).sort().at(-1);
 if(!last)return;
 const item=stored.parse(JSON.parse(await readFile(join(dir,last),"utf8")));
 if(item.id!==id||filename(item.revision)!==last)throw Error("Review does not match call");
 return item;
}

// Only load the latest revision for the in-range Maqsam calls the manager may
// already view. A changed transcript, duration or identity invalidates the mark.
export async function loadReviews(rows:readonly Pick<CallScope,"id"|"basis">[],root?:string){
 const result=new Map<string,ReviewState>();
 let index=0;
 async function next(){
  while(index<rows.length){
   const {id,basis}=rows[index++];
   try{
    const data=await latest(id,root);
    if(data){
     const {review,at,revision}=data;
     result.set(id,data.basis===basis?{review,at,revision}:{revision,changed:true});
    }
   }catch{result.set(id,{unavailable:true})}
  }
 }
 await Promise.all(Array.from({length:Math.min(8,rows.length)},next));
 return result;
}

type SaveResult={status:"saved";entry:ReviewEntry}|{status:"changed"|"invalid"};
export async function saveReview(scope:CallScope,body:unknown,root?:string,now=Date.now()):Promise<SaveResult>{
 const parsed=reviewInput.safeParse(body);
 if(!parsed.success)return {status:"invalid"};
 const {id,basis,revision,review}=parsed.data;
 if(id!==scope.id||basis!==scope.basis)return {status:"changed"};
 if(review.kind==="observed"&&(!scope.answered||(review.source==="transcript"?
   review.position<1||review.position>scope.lines:review.position>=scope.duration)))return {status:"invalid"};
 const dir=folder(id,root);
 const prior=await latest(id,root);
 const repeat=(v:typeof prior):SaveResult=>v&&v.basis===basis&&v.revision===revision+1&&
  JSON.stringify(v.review)===JSON.stringify(review)?
   {status:"saved",entry:{review,at:v.at,revision:v.revision}}:{status:"changed"};
 if((prior?.revision??0)!==revision)return repeat(prior);
 const entry={at:now,revision:revision+1,review};
 const data=stored.parse({...entry,id,basis});
 await mkdir(dir,{recursive:true,mode:0o700});
 const temp=join(dir,randomUUID()+".tmp");
 await writeFile(temp,JSON.stringify(data),{flag:"wx",mode:0o600,flush:true});
 // A hard link publishes a complete revision exactly once even when two
 // manager tabs save concurrently. Do not overwrite a conflicting decision.
 try{await link(temp,join(dir,filename(entry.revision)))}
 catch(e){
   if((e as NodeJS.ErrnoException).code!=="EEXIST")throw e;
   return repeat(await latest(id,root));
 }finally{await unlink(temp).catch(()=>{})}
 return {status:"saved",entry};
}
