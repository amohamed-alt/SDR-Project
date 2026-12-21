import { createHash } from "node:crypto";
import { mkdir, rmdir } from "node:fs/promises";
import { join } from "node:path";

export class OwnershipBusy extends Error {}

// Same exclusion boundary as a full account transfer. Never remove a lock
// left behind by a transfer with an unconfirmed write.
export async function withOwnershipLock<T>(scope:string|{contactId:string}, run:()=>Promise<T>, directory="/app/data/workspace-tasks"):Promise<T> {
  const id=typeof scope==="string" ? scope : scope.contactId;
  if(!/^[1-9]\d{0,19}$/.test(id)) throw new OwnershipBusy();
  const key=typeof scope==="string" ? "company:"+id : "contact:"+id;
  const lock=join(directory,createHash("sha256").update(key).digest("hex")+".lock");
  await mkdir(/* turbopackIgnore: true */ directory,{recursive:true,mode:0o700});
  try { await mkdir(/* turbopackIgnore: true */ lock,{mode:0o700}); }
  catch { throw new OwnershipBusy(); }
  try { return await run(); }
  finally { await rmdir(/* turbopackIgnore: true */ lock); }
}
