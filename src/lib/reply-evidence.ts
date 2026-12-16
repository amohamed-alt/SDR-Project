import { createHash } from "node:crypto";
import { mkdir, readFile, readdir, writeFile } from "node:fs/promises";
import path from "node:path";
import { replyKinds, type ReplyEvidence, type ReplyKind } from "./reply-options.ts";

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

async function append(file: string, data: object) {
  await mkdir(path.dirname(file), {recursive: true, mode: 0o700});
  try {
    await writeFile(file, JSON.stringify(data), {flag: "wx", mode: 0o600});
    return true;
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code !== "EEXIST") throw e;
    return false;
  }
}

// Freeze the receipt at report time. A correction must never look up a newer send.
export async function bindReplyEvidence(t: Subject, at: number, link: Link, root?: string) {
  if (!t.contactId || !t.companyId || !validKey.test(link.k) || !Number.isSafeInteger(at) || at <= 0) return;
  await append(linkFor(t, at, root), {k: link.k, channel: link.channel, ...metadata(link.pack)});
}

export async function readLabel(k: string, root?: string): Promise<Pick<ReplyEvidence, "value" | "revision">> {
  if (!validKey.test(k)) throw new Error("Invalid receipt");
  const dir = labels(k, root);
  const files = await readdir(dir).catch(e => {
    if (e.code !== "ENOENT") throw e;
    return [] as string[];
  });
  const name = files.filter(s => /^[0-9]{6}$/.test(s)).sort().at(-1);
  if (!name) return {value: "unknown", revision: 0};
  const {value} = JSON.parse(await readFile(path.join(dir, name), "utf8"));
  if (!replyKinds.includes(value)) throw new Error("Invalid reply label");
  return {value, revision: Number(name)};
}

async function receipt(t: Subject, at: number, root?: string): Promise<Link | undefined> {
  const raw = await readFile(linkFor(t, at, root), "utf8").catch(e => {
    if (e.code !== "ENOENT") throw e;
    return "";
  });
  if (!raw) return;
  const {k, channel, pack} = JSON.parse(raw);
  if (validKey.test(k) && ["email", "whatsapp", "linkedin"].includes(channel)) return {k, channel, ...metadata(pack)};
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
  if (!link || (await readLabel(link.k, root)).revision !== revision) return false;
  return append(path.join(labels(link.k, root), String(revision + 1).padStart(6, "0")), {value, actor, at: Date.now()});
}
