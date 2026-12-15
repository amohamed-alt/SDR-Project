import { createHash, randomUUID } from "node:crypto";
import { mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import path from "node:path";
import { openAIChat, openAIConfig } from "./openai-provider.ts";
import { contactName } from "./outreach-copy.ts";
import { TASK_OUTREACH_SYSTEM, parseOutreachDraft, type OutreachEvidence, type OutreachDraft } from "./task-outreach.ts";

type Result = { draft: OutreachDraft; model: string; cached: boolean };
type Entry = { at: number; value: unknown };
type Ledger = { day: string; draft: number; news: number; cache: Record<string, Entry> };
const pending = new Map<string, Promise<unknown>>();
const dayMs = 86_400_000;
const localDay = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Riyadh" });

// These export names keep the existing report and task routes compatible.
export function commandCodeConfig() {
  const limit = Number(process.env.OPENAI_DAILY_LIMIT?.trim() || 100);
  const dir = process.env.SDR_WORKSPACE_DIR || "/app/data/workspace";
  return {
    ...openAIConfig(),
    statePath: process.env.OPENAI_STATE_PATH || path.join(dir, "openai-usage.json"),
    dailyLimit: Number.isFinite(limit) ? Math.max(0, Math.min(100, Math.floor(limit))) : 0,
  };
}

export function outreachUsage() {
  const {statePath,dailyLimit}=commandCodeConfig();
  const {day,draft,news}=readState(statePath);
  return {day,draft,news,dailyLimit,newsLimit:15,research:!!process.env.TAVILY_API_KEY?.trim()};
}

function readState(file: string): Ledger {
  const day = localDay.format(new Date());
  try {
    const state: Ledger = JSON.parse(readFileSync(/* turbopackIgnore: true */ file, "utf8"));
    if (!state.cache || typeof state.cache !== "object" || Array.isArray(state.cache) ||
        !Number.isSafeInteger(state.draft) || state.draft < 0 ||
        !Number.isSafeInteger(state.news) || state.news < 0 || typeof state.day !== "string") {
      throw new Error("Invalid usage file");
    }
    return state.day === day ? state : { day, draft: 0, news: 0, cache: state.cache };
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return { day, draft: 0, news: 0, cache: {} };
    throw new Error("OpenAI usage storage is unavailable.");
  }
}

function writeState(file: string, state: Ledger) {
  const dir = path.dirname(file);
  mkdirSync(/* turbopackIgnore: true */ dir, { recursive: true, mode: 0o700 });
  const temp = file + "." + randomUUID();
  writeFileSync(/* turbopackIgnore: true */ temp, JSON.stringify(state), { mode: 0o600 });
  renameSync(/* turbopackIgnore: true */ temp, /* turbopackIgnore: true */ file);
}

const memoKey = (kind:"draft"|"news",input:unknown) =>
  createHash("sha256").update(JSON.stringify([kind,input])).digest("hex");
function fresh(kind:"draft"|"news",entry?:Entry):entry is Entry {
  if(!entry)return false;
  const ttl=kind==="news"?(entry.value==null?dayMs/4:7*dayMs):dayMs;
  return Date.now()-entry.at<ttl;
}

// The normal draft path can reuse a previous verified trigger without a
// search. A cache miss here must never reserve a credit or call a provider.
export function readNewsMemo(input:unknown):unknown {
  const entry=readState(commandCodeConfig().statePath).cache[memoKey("news",input)];
  return fresh("news",entry)?entry.value:undefined;
}

// The app runs in a single Node process. Reserve synchronously before contacting
// either provider. LinkedIn and multichannel drafts share one daily allowance.
export async function outreachMemo<T>(
  kind: "draft" | "news", input: unknown, make: () => Promise<T>
): Promise<{ value: T; cached: boolean }> {
  const { statePath, dailyLimit } = commandCodeConfig();
  const key = memoKey(kind,input);
  const id = statePath + "|" + key;
  const current = pending.get(id);
  if (current) return { value: await current as T, cached: true };
  const state = readState(statePath);
  const prior = state.cache[key];
  if (fresh(kind,prior)) {
    return { value: prior.value as T, cached: true };
  }
  if (state[kind] >= (kind === "news" ? 15 : dailyLimit)) {
    throw new Error(kind === "news" ? "Daily news limit reached." : "OpenAI daily message limit reached.");
  }
  state[kind]++;
  writeState(statePath, state);
  const work = Promise.resolve().then(make).then(value => {
    const latest = readState(statePath);
    latest.cache[key] = { at: Date.now(), value };
    latest.cache = Object.fromEntries(Object.entries(latest.cache)
      .filter(([, e]) => Date.now() - e.at < dayMs * 7).slice(-500));
    writeState(statePath, latest);
    return value;
  }).finally(() => pending.delete(id));
  pending.set(id, work);
  return { value: await work, cached: false };
}

// Keep CRM identifiers, free-text notes, job titles and contact details local.
export function outreachProfile(company: string, title: string) {
  const clean = /@|https?:|www\.|\d(?:[ .()-]*\d){5}/i.test(company)
    ? "" : company.replace(/[^\p{L}\p{N} .&-]/gu, " ").replace(/\s+/g, " ").trim().slice(0, 85);
  const role = /recruit|talent|توظيف|مواهب|استقطاب/i.test(title) ? "recruitment"
    : /human resources|\bhr\b|الموارد البشرية/i.test(title) ? "HR" : "business";
  return { company: clean, role };
}

export async function commandCodeOutreach(evidence: OutreachEvidence): Promise<Result> {
  const cfg = commandCodeConfig();
  if (!cfg.apiKey || !cfg.model) throw new Error("OpenAI requires OPENAI_API_KEY on the server.");
  const system = TASK_OUTREACH_SYSTEM + "\nDo not name the recipient. Their greeting is personalized locally. Use Arabic script only, including the brand تالنتيرا or إيفاليوفاي.";
  const user = JSON.stringify({ ...outreachProfile(evidence.company, evidence.title), brand: evidence.brand });
  const { value, cached } = await outreachMemo("draft", [cfg.model, system, user], async () => {
    const reply = await openAIChat({ model: cfg.model, system, user, json: true, maxOutputTokens: 1200, timeoutMs: 20_000 });
    const draft = parseOutreachDraft(reply.content, evidence.brand);
    const other = evidence.brand === "Talentera" ? /إيفاليوفاي|ايفاليوفاي/ : /تالنتيرا/;
    if (Object.values(draft).some(s => other.test(s) || /[a-z@]|\d{6}/i.test(s))) {
      throw new Error("AI output did not pass message quality checks. Please retry.");
    }
    return draft;
  });
  const draft = { ...value };
  const name = contactName(evidence.firstName || "", "ar");
  if (name) {
    const note = draft.connection.replace(/^(السلام عليكم|حياك الله)/, "$1 " + name);
    if (note.length <= 200) draft.connection = note;
  }
  return { draft, model: cfg.model, cached };
}
