import { createHash, randomUUID } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, renameSync, rmdirSync, statSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { z } from "zod";

// Integer nanodollars, standard text only. https://developers.openai.com/api/docs/models/gpt-6-luna
// Reserve the ENTIRE model context at the costliest standard input rate
// (cache writes), plus the provider adapter's maximum completion. No prompt
// length guess, assumed cache discount, or implicit fast service tier.
const dollar = 1_000_000_000, ceiling = 30 * dollar;
const input = 100, write = 125, output = 500, context = 1_050_000;
export const completionLimit = 2_000;
export const DEFAULT_OPENAI_MODEL = "gpt-6-luna";
const hold = context * write + completionLimit * output;
const luna = /^gpt-6-luna(?:-\d{4}-\d{2}-\d{2})?$/;
const riyadh = new Intl.DateTimeFormat("sv-SE", { timeZone: "Asia/Riyadh", year:"numeric", month:"2-digit" });
const unavailable = () => Error("OpenAI monthly budget unavailable.");
const limit = Error("OpenAI monthly limit reached.");

// One ledger for every role and every adapter, independent of API-key rotation.
function location(now: number) {
  const base = process.env.OPENAI_STATE_PATH || process.env.OPENAI_GATEWAY_STATE_PATH ||
    join(process.env.SDR_WORKSPACE_DIR || "/app/data/workspace", "openai-usage.json");
  const month = riyadh.format(now);
  const dir = join(base + ".monthly", month);
  return {month, dir, file:join(dir, "usage.json"), lock:dir + ".lock"};
}
type Location = ReturnType<typeof location>;
type Ledger = { spent:number; pending:number };
const used = (s:Ledger) => s.spent + s.pending * hold;
const checksum = (month:string, s:Ledger) =>
  createHash("sha256").update(JSON.stringify([1,month,s.spent,s.pending])).digest("hex");

function read({dir,month,file}:Location):Ledger {
  try {
    if (!statSync(/* turbopackIgnore: true */ dir).isDirectory()) throw unavailable();
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return {spent:0,pending:0};
    throw error;
  }
  // A missing or damaged file inside an initialized month must never reset it.
  const s = JSON.parse(readFileSync(/* turbopackIgnore: true */ file, "utf8"));
  if (s?.month !== month || !Number.isSafeInteger(s.spent) || s.spent < 0 ||
      !Number.isSafeInteger(s.pending) || s.pending < 0 || used(s) > ceiling ||
      s.checksum !== checksum(month, s)) throw unavailable();
  return {spent:s.spent,pending:s.pending};
}

// Same filesystem as the persistent workspace. Never hold the lock over I/O
// to OpenAI, or steal a lock on timeout. A failed settlement leaves its hold.
function update(loc:Location, change:(state:Ledger)=>void) {
  const {dir,month,lock,file} = loc;
  try {
    mkdirSync(/* turbopackIgnore: true */ dirname(dir), {recursive:true,mode:0o700});
    mkdirSync(/* turbopackIgnore: true */ lock, {mode:0o700});
    try {
      const state = read(loc);
      change(state);
      if (used(state) > ceiling) throw limit;
      if (state.pending < 0) throw unavailable();
      mkdirSync(/* turbopackIgnore: true */ dir, {recursive:true,mode:0o700});
      const temp = file + "." + randomUUID();
      writeFileSync(/* turbopackIgnore: true */ temp,
        JSON.stringify({month,...state,checksum:checksum(month,state)}), {mode:0o600,flag:"wx",flush:true});
      renameSync(/* turbopackIgnore: true */ temp, /* turbopackIgnore: true */ file);
    } finally { rmdirSync(/* turbopackIgnore: true */ lock); }
  } catch (error) {
    if (error === limit) throw error;
    throw unavailable();
  }
}

export function monthlySnapshot(model=process.env.OPENAI_MODEL?.trim() || DEFAULT_OPENAI_MODEL, now=Date.now()) {
  const loc = location(now);
  const base = {month:loc.month,limitUsd:ceiling/dollar};
  try {
    if (existsSync(/* turbopackIgnore: true */ loc.lock)) throw unavailable();
    const state = read(loc);
    const remaining = ceiling - used(state);
    const status = !luna.test(model) ? "unpriced" : remaining < hold ? "limit" : "ready";
    return {...base,usedUsd:used(state)/dollar,heldUsd:state.pending*hold/dollar,
      availableUsd:remaining/dollar,blocked:status!=="ready",status};
  } catch {
    return {...base,usedUsd:0,heldUsd:0,availableUsd:0,blocked:true,status:"storage"};
  }
}

const receipt = z.object({
  model:z.string().regex(luna),
  service_tier:z.literal("default"),
  usage:z.object({
    prompt_tokens:z.int().positive().max(context),
    completion_tokens:z.int().positive().max(completionLimit),
    total_tokens:z.int().positive(),
    prompt_tokens_details:z.object({cache_write_tokens:z.int().nonnegative().optional()}).optional(),
  }),
});

// Only release the unused amount against a coherent usage receipt. Timeouts,
// missing usage, and unexpected tariffs stay fully reserved for this month.
export function reserveMonthly(model:string, maxOutput:number, now=Date.now()) {
  if (!luna.test(model) || !Number.isSafeInteger(maxOutput) || maxOutput < 1 || maxOutput > completionLimit) throw unavailable();
  const loc = location(now);
  update(loc, state => { state.pending++; });
  let finished = false;
  return (payload:unknown) => {
    if (finished) return;
    finished = true;
    const parsed = receipt.safeParse(payload);
    if (!parsed.success) return;
    const {prompt_tokens:prompt,completion_tokens:completion,total_tokens:total,prompt_tokens_details:details} = parsed.data.usage;
    const writes = details?.cache_write_tokens ?? prompt;
    if (prompt + completion !== total || completion > maxOutput || writes > prompt || prompt > 272000) return;
    try {
      update(loc, state => {
        state.pending--;
        state.spent += prompt * input + writes * (write - input) + completion * output;
      });
    } catch { /* Keep the original hold. Do not trigger a paid retry. */ }
  };
}
