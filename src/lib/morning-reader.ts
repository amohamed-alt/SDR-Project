import {createHash,timingSafeEqual} from "node:crypto";
import {readFile} from "node:fs/promises";
import {join} from "node:path";

// Read-only capability for the manager's private shortage monitor. The server
// has only a digest. This token is never accepted for sign-in or CRM changes.
export async function morningReader(header:string|null) {
  const match=header?.match(/^Bearer ([a-f0-9]{64})$/);
  if(!match)return false;
  try{
    const file=join(process.env.SDR_WORKSPACE_DIR||"/app/data/workspace","morning","reader.sha256");
    const expected=(await readFile(/* turbopackIgnore: true */ file,"utf8")).trim();
    return /^[a-f0-9]{64}$/.test(expected) &&
      timingSafeEqual(Buffer.from(expected,"hex"),createHash("sha256").update(match[1]).digest());
  }catch{return false;}
}
