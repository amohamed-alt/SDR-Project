import { createHash } from "node:crypto";
import { readFile, readdir } from "node:fs/promises";
import path from "node:path";
import {appendJournal} from "./append-journal.ts";
import { replyKinds,reviewHold, type ReplyEvidence, type ReplyKind } from "./reply-options.ts";

import { caseIds } from "./conversation-examples.ts";

type Subject = {owner: string; contactId: string; companyId: string};
type Link = {k: string; channel: ReplyEvidence["channel"]} & Pick<ReplyEvidence, "pack">;
function metadata(pack: Link["pack"]) {
  if (pack && caseIds.includes(pack.example) && (pack.language === "ar" || pack.language === "en")) {
    return {pack: {example: pack.example, language: pack.language}};
  }
  return {};
}
const validKey = /^[a-f0-9]{64}$/;
const base = (root?: string) => path.join(root ?? process.env.SDR_WORKSPACE_DIR ?? "/app/data/workspace", "hooks-v1", "reply-signals");
const linkFor = (t: Subject, at: number, root?: string) => path.join(base(root), "links",
  createHash("sha256").update(JSON.stringify([t.owner, t.contactId, t.companyId, at])).digest("hex"));
const labels = (k: string, root?: string) => path.join(base(root), "labels", k);

// Freeze the receipt at report time. A correction must never look up a newer send.
export async function bindReplyEvidence(t: Subject, at: number, link: Link, root?: string) {
  if (!t.contactId || !t.companyId || !validKey.test(link.k) || !Number.isSafeInteger(at) || at <= 0) return;
  await appendJournal(linkFor(t, at, root), {k: link.k, channel: link.channel, ...metadata(link.pack)});
}

type Decision=Pick<ReplyEvidence, "value" | "revision">&{resumeAt?:number};
async function lastDecision(k: string, root?: string): Promise<Decision> {
  if (!validKey.test(k)) throw new Error("Invalid receipt");
  const dir = labels(k, root);
  const files = await readdir(dir).catch(e => {
    if (e.code !== "ENOENT") throw e;
    return [] as string[];
  });
  const name = files.filter(s => /^[0-9]{6}$/.test(s)).sort().at(-1);
  if (!name) return {value: "unknown", revision: 0};
  const {value,resumeAt} = JSON.parse(await readFile(path.join(dir, name), "utf8"));
  if (!replyKinds.includes(value)) throw new Error("Invalid reply label");
  if(resumeAt!==undefined&&(!Number.isSafeInteger(resumeAt)||resumeAt<=0))throw Error("Invalid reply marker");
  return {value, revision:Number(name),resumeAt};
}
export async function readLabel(k:string,root?:string):Promise<Pick<ReplyEvidence,"value"|"revision">>{
  const {value,revision}=await lastDecision(k,root);
  return {value,revision};
}

async function receipt(t: Subject, at: number, root?: string): Promise<Link | undefined> {
  const raw = await readFile(linkFor(t, at, root), "utf8").catch(e => {
    if (e.code !== "ENOENT") throw e;
    return undefined;
  });
  if (raw===undefined) return;
  const {k, channel, pack} = JSON.parse(raw);
  if (validKey.test(k) && ["email", "whatsapp", "linkedin"].includes(channel)) return {k, channel, ...metadata(pack)};
  throw Error("Invalid reply receipt");
}

export async function evidenceFor(t: Subject, at: number, root?: string): Promise<ReplyEvidence | undefined> {
  const link = await receipt(t, at, root);
  if (link) return {channel: link.channel, ...metadata(link.pack), ...await readLabel(link.k, root)};
}

// Only called after the route has checked the current task and the pause was re-read.
export async function appendLabel(t: Subject, at: number, value: ReplyKind, revision: number, actor: "rep" | "manager", root?: string) {
  if (!replyKinds.includes(value) || !Number.isInteger(revision) || revision < 0 || revision >= 999999 ||
      (actor !== "rep" && actor !== "manager")) return false;
  const link = await receipt(t, at, root);
  if(!link)return false;
  const last=await lastDecision(link.k,root);
  if(last.revision!==revision||last.resumeAt===at)return false;
  return appendJournal(path.join(labels(link.k, root), String(revision + 1).padStart(6, "0")), {value, actor, at: Date.now()});
}


// Share one immutable revision number with label edits. A concurrent label
// and a resume cannot both take the same slot, even on separate processes.
// If the pause journal failed after reservation, retry the same resume.
export async function reserveResume(t:Subject,at:number,revision:number|undefined,actor:"rep"|"manager",root?:string){
  const ref=await receipt(t,at,root);
  if(!ref)return revision===undefined;
  const current=await lastDecision(ref.k,root);
  if(reviewHold(current.value))return false;
  if(current.resumeAt===at)return current.revision===revision||current.revision-1===revision;
  if(current.revision!==revision||current.revision>=999999)return false;
  return appendJournal(path.join(labels(ref.k,root),String(current.revision+1).padStart(6,"0")),
    {value:current.value,actor,at:Date.now(),resumeAt:at});
}
