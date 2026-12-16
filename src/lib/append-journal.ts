import {randomUUID} from "node:crypto";
import {link,mkdir,unlink,writeFile} from "node:fs/promises";
import path from "node:path";

// Only publish a fully written journal entry. A concurrent loser can read
// the winner immediately, without seeing a partially written JSON record.
export async function appendJournal(file: string, data: object) {
  await mkdir(path.dirname(file), {recursive: true, mode: 0o700});
  const temp=path.join(path.dirname(file),randomUUID()+".tmp");
  await writeFile(temp, JSON.stringify(data), {flag:"wx",mode:0o600,flush:true});
  try {
    await link(temp,file);
    return true;
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code !== "EEXIST") throw e;
    return false;
  } finally {await unlink(temp).catch(()=>{})}
}
