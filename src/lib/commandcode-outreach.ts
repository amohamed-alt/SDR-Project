import { createHash, randomUUID } from "node:crypto";
import { mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import path from "node:path";
import { openAIChat, openAIConfig } from "./openai-provider.ts";
import { monthlySnapshot } from "./openai-monthly.ts";
import { contactName } from "./outreach-copy.ts";
import { TASK_OUTREACH_SYSTEM, parseOutreachDraft, type OutreachEvidence, type OutreachDraft } from "./task-outreach.ts";

type Result = { draft: OutreachDraft; model: string; cached: boolean };
type Entry = { at: number; value: unknown };
type WorkspaceStats = {
  workspaceCacheHits: number;
  workspacePromptTokens: number;
  workspaceCompletionTokens: number;
  workspaceMeasured: number;
  workspaceFailed: number;
};
type Usage = {prompt_tokens:number; completion_tokens:number};
type Ledger = { day: string; draft: number; news: number; workspace: number; cache: Record<string, Entry> };
const pending = new Map<string, Promise<unknown>>();
let paused: {key:string;until:number} | undefined;
const dayMs = 86_400_000;
const localDay = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Riyadh" });

// These export names keep the existing report and task routes compatible.
export function commandCodeConfig() {
  const limit = Number(process.env.OPENAI_DAILY_LIMIT?.trim() || 100);
  const dailyLimit = Number.isFinite(limit) ? Math.max(0, Math.min(100, Math.floor(limit))) : 0;
  // Keep the global kill switch. Only authorized task drafts have a separate
  // ceiling. The preview, ATS classification and legacy composer keep theirs.
  const ceiling = process.env.OPENAI_WORKSPACE_DAILY_LIMIT?.trim();
  const workspaceDailyLimit = !dailyLimit ? 0 : !ceiling ? 600 :
    /^\d+$/.test(ceiling) && Number.isSafeInteger(+ceiling) ? +ceiling : 0;
  const dir = process.env.SDR_WORKSPACE_DIR || "/app/data/workspace";
  return {
    ...openAIConfig(),
    statePath: process.env.OPENAI_STATE_PATH || path.join(dir, "openai-usage.json"),
    dailyLimit,workspaceDailyLimit,
  };
}

export function outreachUsage() {
  const {statePath,dailyLimit,workspaceDailyLimit}=commandCodeConfig();
  const {day,draft,news,workspace}=readState(statePath);
  const research=!!process.env.TAVILY_API_KEY?.trim()&&process.env.DEMO_MODE!=="true";
  return {day,draft,news,workspace,workspaceDailyLimit,dailyLimit,newsLimit:15,research,monthly:monthlySnapshot(),...usageStats(statePath,day),
    researchState:!research?"disabled":news>=15?"limit":"configured"};
}

const count = (n?:number) => n && Number.isSafeInteger(n) && n>0 ? n : 0;
function usageStats(file:string,day:string):WorkspaceStats {
  let stats:WorkspaceStats|undefined;
  try {
    const data=JSON.parse(readFileSync(/* turbopackIgnore: true */ file+".stats","utf8"));
    if(data?.day===day)stats=data;
  }catch{ /* Existing ledgers need no migration. */ }
  return {
    workspaceCacheHits:count(stats?.workspaceCacheHits),
    workspacePromptTokens:count(stats?.workspacePromptTokens),
    workspaceCompletionTokens:count(stats?.workspaceCompletionTokens),
    workspaceMeasured:count(stats?.workspaceMeasured),
    workspaceFailed:count(stats?.workspaceFailed),
  };
}

// Reservations enforce the ceiling. These extra measurements are best effort,
// contain no CRM data and must never invalidate a good draft or trigger a retry.
function recordStats(file:string, day:string, result:"hit"|"generated"|"failed", usage?:Usage) {
  try {
    if(localDay.format(new Date())!==day)return;
    const stats=usageStats(file,day);
    if(result==="hit")stats.workspaceCacheHits++;
    if(result==="failed")stats.workspaceFailed++;
    const input=count(usage?.prompt_tokens),output=count(usage?.completion_tokens);
    if(input||output){
      stats.workspaceMeasured++;
      stats.workspacePromptTokens+=input;
      stats.workspaceCompletionTokens+=output;
    }
    writeState(file+".stats",{day,...stats});
  } catch { /* A telemetry failure cannot authorize a new provider request. */ }
}

function readState(file: string): Ledger {
  const day = localDay.format(new Date());
  try {
    const state: Ledger = JSON.parse(readFileSync(/* turbopackIgnore: true */ file, "utf8"));
    if(state.workspace===undefined)state.workspace=0;
    if (!state.cache || typeof state.cache !== "object" || Array.isArray(state.cache) ||
        !Number.isSafeInteger(state.draft) || state.draft < 0 ||
        !Number.isSafeInteger(state.workspace) || state.workspace < 0 ||
        !Number.isSafeInteger(state.news) || state.news < 0 || typeof state.day !== "string") {
      throw new Error("Invalid usage file");
    }
    return state.day === day ? state : { day, draft: 0, news: 0, workspace: 0, cache: state.cache };
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return { day, draft: 0, news: 0, workspace: 0, cache: {} };
    throw new Error("OpenAI usage storage is unavailable.");
  }
}

function writeState(file: string, state: Ledger | Record<string,Entry> | (WorkspaceStats & {day:string})) {
  const dir = path.dirname(file);
  mkdirSync(/* turbopackIgnore: true */ dir, { recursive: true, mode: 0o700 });
  const temp = file + "." + randomUUID();
  writeFileSync(/* turbopackIgnore: true */ temp, JSON.stringify(state), { mode: 0o600 });
  renameSync(/* turbopackIgnore: true */ temp, /* turbopackIgnore: true */ file);
}

type Kind = "draft"|"news"|"workspace";
const memoKey = (kind:Kind,input:unknown) =>
  createHash("sha256").update(JSON.stringify([kind,input])).digest("hex");
function pausedProvider(key:string) {
  return paused?.key===key && paused.until>Date.now();
}

// A research-backed generation must not spend a separate search credit if a
// draft request is already blocked. The caller can still use existing evidence.
export function workspaceCanResearch() {
  const {statePath,workspaceDailyLimit,model,apiKey}=commandCodeConfig();
  if(!apiKey||!workspaceDailyLimit||pausedProvider(memoKey("workspace",[statePath,model,apiKey])))return false;
  try{return !monthlySnapshot(model).blocked && readState(statePath).workspace<workspaceDailyLimit}
  catch{return false}
}
function fresh(kind:Kind,entry?:Entry):entry is Entry {
  if(!entry)return false;
  const ttl=kind==="news"?(entry.value==null?dayMs/4:7*dayMs):kind==="workspace"?30*dayMs:dayMs;
  const age=Date.now()-entry.at;
  return age>=0&&age<ttl;
}

// The normal draft path can reuse a previous verified trigger without a
// search. A cache miss here must never reserve a credit or call a provider.
export function readNewsMemo(input:unknown):unknown {
  const entry=readState(commandCodeConfig().statePath).cache[memoKey("news",input)];
  return fresh("news",entry)?entry.value:undefined;
}

// A month of drafts is several thousand messages. Bound the amount of disk
// work for one contact to a single 64-entry bucket, separate from web credits.
function draftBucket(file:string):Record<string,Entry> {
  try {
    const entries=JSON.parse(readFileSync(/* turbopackIgnore: true */ file,"utf8"));
    if(!entries||typeof entries!=="object"||Array.isArray(entries))throw Error();
    return entries;
  } catch(error) {
    if((error as NodeJS.ErrnoException).code==="ENOENT")return {};
    throw Error("OpenAI draft cache is unavailable.");
  }
}

// Single Node process. Reserve synchronously before contacting either provider.
export async function outreachMemo<T>(
  kind: Kind, input: unknown, make: (measure:(usage:Usage)=>void) => Promise<T>
): Promise<{ value: T; cached: boolean }> {
  const { statePath, dailyLimit, workspaceDailyLimit, model, apiKey } = commandCodeConfig();
  const key = memoKey(kind,input);
  const id = statePath + "|" + key;
  const current = pending.get(id);
  if (current) {
    const value=await current as T;
    if(kind==="workspace")recordStats(statePath,localDay.format(new Date()),"hit");
    return { value, cached: true };
  }
  const state = readState(statePath);
  const bucket=kind==="workspace"?path.join(statePath+".drafts",key.slice(0,2)+".json"):"";
  const prior = bucket?draftBucket(bucket)[key]:state.cache[key];
  if (fresh(kind,prior)) {
    if(bucket)recordStats(statePath,state.day,"hit");
    return { value: prior.value as T, cached: true };
  }
  const limit=kind==="news"?15:kind==="workspace"?workspaceDailyLimit:dailyLimit;
  if (state[kind]>=limit) {
    throw new Error(kind === "news" ? "Daily news limit reached." : "OpenAI daily message limit reached.");
  }
  if (kind!=="news") {
    const budget=monthlySnapshot(model);
    if (budget.blocked) throw Error(budget.status==="limit" ? "OpenAI monthly limit reached." : "OpenAI monthly budget unavailable.");
  }
  // Cache hits remain available during a provider outage. A new model or
  // credential bypasses the pause. Never persist the key or an upstream body.
  const provider=bucket?memoKey(kind,[statePath,model,apiKey]):"";
  if(provider && pausedProvider(provider))throw Error("OpenAI temporarily unavailable.");
  state[kind]++;
  writeState(statePath, state);
  let usage:Usage|undefined;
  const work = Promise.resolve().then(()=>make(value=>{usage=value})).then(value => {
    if(bucket){
      const records=draftBucket(bucket);
      records[key]={at:Date.now(),value};
      writeState(bucket,Object.fromEntries(Object.entries(records)
        .filter(([,entry])=>fresh("workspace",entry)).sort((a,b)=>b[1].at-a[1].at).slice(0,64)));
      recordStats(statePath,state.day,"generated",usage);
      return value;
    }
    const latest = readState(statePath);
    latest.cache[key] = { at: Date.now(), value };
    latest.cache = Object.fromEntries(Object.entries(latest.cache)
      .filter(([, e]) => Date.now() - e.at < dayMs * 7).slice(-500));
    writeState(statePath, latest);
    return value;
  }).catch(error=>{
    if(provider){
      recordStats(statePath,state.day,"failed",usage);
      const reason=error instanceof Error?error.message:"";
      if(/^OpenAI unavailable \(HTTP (?:401|403|429|5\d\d)\)/.test(reason)){
        const delay=/insufficient_quota|billing_hard_limit_reached|invalid_api_key/.test(reason)?15*60_000:60_000;
        paused={key:provider,until:Date.now()+delay};
      }
    }
    throw error;
  }).finally(() => pending.delete(id));
  pending.set(id, work);
  return { value: await work, cached: false };
}

// Keep CRM identifiers, free-text notes, job titles and contact details local.
export function outreachProfile(company: string, title: string) {
  const clean = /@|https?:|www\.|\d(?:[ .()-]*\d){5}|ignore (?:all|previous)|instructions|system prompt|تجاهل التعليمات|كلمة المرور/i.test(company)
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
