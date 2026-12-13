import { randomUUID } from "node:crypto";
import { mkdir, readFile, rename, rmdir, writeFile } from "node:fs/promises";
import path from "node:path";
import { z } from "zod";
import { FollowupTaskError } from "./rm-task-journal.ts";
import { SDR_OWNERS, type SdrKey } from "./sdr-owners.ts";
import type { WorkspaceAssignment } from "./workspace-task-types.ts";
import type { PlanResult } from "./workspace-plan-types.ts";
import { canonicalCountry } from "./workspace-country.ts";

export const requestInput = z.object({
  count: z.number().int().min(1).max(500),
  note: z.string().trim().max(320).optional(),
  country: z.string().max(80).refine(c=>!c||canonicalCountry(c)===c).optional(),
}).strict();
const requestRecord = requestInput.extend({
  id: z.uuid(), owner: z.enum(ownerKeys()), taskIds: z.array(z.string().regex(/^\d+$/)).max(500),
  cancelled:z.boolean().optional(),
});
function ownerKeys() {
  return Object.keys(SDR_OWNERS) as SdrKey[];
}
type Entry = z.infer<typeof requestRecord>;
const summary = (r: Entry) => ({id:r.id,owner:r.owner,count:r.count,filled:r.taskIds.length,note:r.note || "",country:r.country});

export function createWorkspaceRequests(directory = path.join(process.env.SDR_WORKSPACE_DIR || "/app/data/workspace", "requests")) {
  const file = (owner: SdrKey) => path.join(directory, owner + ".json");
  async function load(owner: SdrKey) {
    try {
      const data = requestRecord.parse(JSON.parse(await readFile(/* turbopackIgnore: true */ file(owner),"utf8")));
      if (data.owner !== owner || new Set(data.taskIds).size !== data.taskIds.length || data.taskIds.length > data.count) throw new Error();
      return !data.cancelled && data.taskIds.length < data.count ? data : null;
    } catch(err) {
      if ((err as NodeJS.ErrnoException).code === "ENOENT") return null;
      throw new FollowupTaskError("Cannot verify the existing request. Check the task request store.",503);
    }
  }
  async function store(entry: Entry) {
    const dest=file(entry.owner), pending=dest+"."+randomUUID()+".next";
    await writeFile(/* turbopackIgnore: true */ pending, JSON.stringify(entry), {mode:0o600, flag:"wx"});
    await rename(/* turbopackIgnore: true */ pending, /* turbopackIgnore: true */ dest);
  }
  async function locked<T>(owner: SdrKey, operation:()=>Promise<T>) {
    await mkdir(/* turbopackIgnore: true */ directory,{recursive:true,mode:0o700});
    const lock=file(owner)+".lock";
    try { await mkdir(/* turbopackIgnore: true */ lock); }
    catch(err) {
      if ((err as NodeJS.ErrnoException).code === "EEXIST") throw new FollowupTaskError("This request is busy or interrupted. Review its current status.");
      throw err;
    }
    try { return await operation(); }
    finally { await rmdir(/* turbopackIgnore: true */ lock); }
  }
  async function list(actor: SdrKey | "manager") {
    const entries = await Promise.all((actor === "manager" ? ownerKeys() : [actor]).map(load));
    return {items: entries.flatMap(entry=>entry ? [summary(entry)] : [])};
  }
  async function request(owner: SdrKey, input:z.infer<typeof requestInput>) {
    const data=requestInput.parse(input);
    return locked(owner, async()=>{
      if(await load(owner))throw new FollowupTaskError("You already have a pending task request.");
      const entry:Entry={...data,id:randomUUID(),owner,taskIds:[]};
      await store(entry);
      return summary(entry);
    });
  }
  async function fulfill(owner:SdrKey, requestId:string, count:number, confirm:boolean, run:()=>Promise<{items:WorkspaceAssignment[]}>) {
    return locked(owner, async()=>{
      const entry=await load(owner);
      if(!entry || entry.id !== requestId)throw new FollowupTaskError("No matching open request for this SDR.");
      if(entry.country!==undefined)throw new FollowupTaskError("Fill this request from existing inventory only.");
      if(count > entry.count-entry.taskIds.length)throw new FollowupTaskError("Select no more than the remaining requested quantity.");
      const result=await run();
      if(confirm) {
        // Replaying a journaled creation must never count toward a different request.
        const created=result.items.flatMap(item=>item.status==="created" && !item.reused && item.taskId ? [item.taskId] : []);
        entry.taskIds=[...new Set([...entry.taskIds,...created])];
        if(entry.taskIds.length > entry.count) throw new FollowupTaskError("Review assignment count against HubSpot.",502);
        if(created.length)await store(entry);
      }
      return result;
    });
  }
  async function fulfillStock(owner:SdrKey, requestId:string, rows:{id:string;country?:string}[], run:()=>Promise<PlanResult>) {
    return locked(owner, async()=>{
      const entry=await load(owner);
      if(!entry || entry.id!==requestId || rows.some(r=>entry.country && entry.country!==r.country) ||
        rows.length>entry.count-entry.taskIds.length || rows.some(r=>entry.taskIds.includes(r.id))) {
        throw new FollowupTaskError("The request changed. Review the remaining inventory.");
      }
      const result=await run();
      const confirmed=result.results.filter(r=>r.status==="updated" && rows.some(x=>x.id===r.id));
      if(confirmed.length){
        entry.taskIds=[...new Set([...entry.taskIds,...confirmed.map(r=>r.id)])];
        await store(entry);
      }
      return result;
    });
  }
  async function cancel(owner:SdrKey, requestId:string){
    return locked(owner,async()=>{
      const entry=await load(owner);
      if(!entry||entry.id!==requestId)throw new FollowupTaskError("This request has changed.");
      await store({...entry,cancelled:true});
      return {cancelled:true};
    });
  }
  return {list,request,fulfill,fulfillStock,locked,cancel};
}
export const workspaceRequests = createWorkspaceRequests();
