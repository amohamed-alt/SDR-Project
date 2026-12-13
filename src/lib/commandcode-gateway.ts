import { openAIChat, openAIConfig } from "./openai-provider.ts";
import { createHash } from "node:crypto";
import fs from "node:fs/promises";
import path from "node:path";

export type CommandCodeMode = "fast" | "deep";

export type CommandCodeServerTool = {
  type: string;
  parameters?: Record<string, unknown>;
};

export type CommandCodeUsage = {
  promptTokens: number;
  completionTokens: number;
  totalTokens: number;
  webSearchRequests: number;
  estimatedCostUsd: number;
  reportedCostUsd: number | null;
};

export type CommandCodeResult = {
  content: string;
  model: string;
  mode: CommandCodeMode;
  cached: boolean;
  usage: CommandCodeUsage;
};

type CacheEntry = {
  createdAt: number;
  expiresAt: number;
  result: CommandCodeResult;
};

type CostState = {
  version: 1;
  day: string;
  fastRequests: number;
  deepRequests: number;
  webSearchRequests: number;
  promptTokens: number;
  completionTokens: number;
  estimatedCostUsd: number;
  reportedCostUsd: number;
  cache: Record<string, CacheEntry>;
};

export type CommandCodeCompletionInput = {
  cacheKey: string;
  system: string;
  user: string;
  mode?: CommandCodeMode;
  maxOutputTokens?: number;
  temperature?: number; // Legacy callers pass this option. The current model uses its own sampling defaults.
  json?: boolean;
  serverTools?: CommandCodeServerTool[];
  maxToolCalls?: number;
  forceServerTool?: boolean;
  estimatedServerToolCostUsdPerUse?: number;
};

const DEFAULT_CACHE_TTL_SECONDS = 7 * 24 * 60 * 60;
const STATE_PATH = process.env.OPENAI_GATEWAY_STATE_PATH || "/app/data/openai-gateway-state.json";
const inflight = new Map<string, Promise<CommandCodeResult>>();

let stateQueue = Promise.resolve();

function numberEnv(name: string, fallback: number, min: number, max: number) {
  const parsed = Number(process.env[name]?.trim() || fallback);
  const value = Number.isFinite(parsed) ? parsed : fallback;
  return Math.min(max, Math.max(min, Math.round(value)));
}

function decimalEnv(name: string, fallback: number, min: number, max: number) {
  const parsed = Number(process.env[name]?.trim() || fallback);
  const value = Number.isFinite(parsed) ? parsed : fallback;
  return Math.min(max, Math.max(min, value));
}

function config() {
  const fastModel = openAIConfig().model;
  return {
    fastModel,
    deepModel: process.env.OPENAI_DEEP_MODEL?.trim() || fastModel,
    fastDailyLimit: numberEnv("OPENAI_FAST_DAILY_LIMIT", 150, 1, 10_000),
    deepDailyLimit: numberEnv("OPENAI_DEEP_DAILY_LIMIT", 10, 0, 1_000),
    webSearchDailyLimit: 0,
    fastMaxOutputTokens: numberEnv("OPENAI_FAST_MAX_OUTPUT_TOKENS", 900, 32, 2_000),
    deepMaxOutputTokens: numberEnv("OPENAI_DEEP_MAX_OUTPUT_TOKENS", 1200, 64, 2_000),
    maxInputChars: numberEnv("OPENAI_MAX_INPUT_CHARS", 12_000, 1_000, 100_000),
    cacheTtlSeconds: numberEnv("OPENAI_CACHE_TTL_SECONDS", DEFAULT_CACHE_TTL_SECONDS, 60, 30 * 24 * 60 * 60),
    cacheMaxEntries: numberEnv("OPENAI_CACHE_MAX_ENTRIES", 500, 10, 10_000),
    timeoutMs: numberEnv("OPENAI_TIMEOUT_MS", 25_000, 3_000, 120_000),
  };
}

function todayRiyadh() {
  return new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Riyadh" }).format(new Date());
}

function emptyState(): CostState {
  return {
    version: 1,
    day: todayRiyadh(),
    fastRequests: 0,
    deepRequests: 0,
    webSearchRequests: 0,
    promptTokens: 0,
    completionTokens: 0,
    estimatedCostUsd: 0,
    reportedCostUsd: 0,
    cache: {},
  };
}

function normalizeResult(result: CommandCodeResult): CommandCodeResult {
  return {
    ...result,
    usage: {
      promptTokens: Math.max(0, Number(result?.usage?.promptTokens || 0)),
      completionTokens: Math.max(0, Number(result?.usage?.completionTokens || 0)),
      totalTokens: Math.max(0, Number(result?.usage?.totalTokens || 0)),
      webSearchRequests: Math.max(0, Number(result?.usage?.webSearchRequests || 0)),
      estimatedCostUsd: Math.max(0, Number(result?.usage?.estimatedCostUsd || 0)),
      reportedCostUsd: result?.usage?.reportedCostUsd === null || result?.usage?.reportedCostUsd === undefined
        ? null
        : Math.max(0, Number(result.usage.reportedCostUsd || 0)),
    },
  };
}

function normalizeState(state: CostState): CostState {
  if (state?.version !== 1 || !/^\d{4}-\d{2}-\d{2}$/.test(state.day) ||
      !state.cache || typeof state.cache !== "object" || Array.isArray(state.cache) ||
      ![state.fastRequests, state.deepRequests, state.webSearchRequests, state.promptTokens, state.completionTokens]
        .every(value => Number.isSafeInteger(value) && value >= 0) ||
      ![state.estimatedCostUsd, state.reportedCostUsd].every(value => Number.isFinite(value) && value >= 0)) {
    throw new Error("Invalid OpenAI usage storage.");
  }
  if (state.day !== todayRiyadh()) {
    state.day = todayRiyadh();
    state.fastRequests = 0;
    state.deepRequests = 0;
    state.webSearchRequests = 0;
    state.promptTokens = 0;
    state.completionTokens = 0;
    state.estimatedCostUsd = 0;
    state.reportedCostUsd = 0;
  }
  const now = Date.now();
  for (const [key, entry] of Object.entries(state.cache)) {
    if (!entry?.result?.content || !Number.isFinite(entry.expiresAt) || entry.expiresAt <= now) {
      delete state.cache[key];
      continue;
    }
    entry.result = normalizeResult(entry.result);
  }
  return state;
}

async function readState() {
  try {
    const raw = await fs.readFile(/* turbopackIgnore: true */ STATE_PATH, "utf8");
    return normalizeState(JSON.parse(raw) as CostState);
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return emptyState();
    throw new Error("OpenAI usage storage is unavailable.");
  }
}

async function writeState(state: CostState) {
  await fs.mkdir(/* turbopackIgnore: true */ path.dirname(STATE_PATH), { recursive: true });
  const tempPath = `${STATE_PATH}.tmp-${process.pid}`;
  await fs.writeFile(/* turbopackIgnore: true */ tempPath, JSON.stringify(state), { encoding: "utf8", mode: 0o600 });
  await fs.rename(/* turbopackIgnore: true */ tempPath, /* turbopackIgnore: true */ STATE_PATH);
}

async function withStateLock<T>(callback: () => Promise<T>) {
  const previous = stateQueue;
  let release: (() => void) | undefined;
  stateQueue = new Promise<void>((resolve) => { release = resolve; });
  await previous;
  try {
    return await callback();
  } finally {
    release?.();
  }
}

function cacheHash(input: CommandCodeCompletionInput, model: string, maxOutputTokens: number) {
  return createHash("sha256")
    .update(JSON.stringify({
      input: input.cacheKey,
      provider: "openai",
      json: Boolean(input.json),
      model,
      mode: input.mode || "fast",
      maxOutputTokens,
      system: input.system,
      user: input.user,
    }))
    .digest("hex");
}

function pricingForModel(model: string) {
  // Standard text rates for GPT-6 Luna. This estimate omits cached-input discounts.
  const luna = /^gpt-6-luna(?:-\d{4}-\d{2}-\d{2})?$/.test(model);
  return {
    inputPerMillion: decimalEnv("OPENAI_CUSTOM_INPUT_USD_PER_M", luna ? 0.1 : 0, 0, 1_000),
    outputPerMillion: decimalEnv("OPENAI_CUSTOM_OUTPUT_USD_PER_M", luna ? 0.5 : 0, 0, 1_000),
  };
}

export function estimateCommandCodeCostUsd(model: string, promptTokens: number, completionTokens: number) {
  const pricing = pricingForModel(model);
  const total = (Math.max(0, promptTokens) / 1_000_000) * pricing.inputPerMillion
    + (Math.max(0, completionTokens) / 1_000_000) * pricing.outputPerMillion;
  return Number(total.toFixed(8));
}

function trimCache(state: CostState, maxEntries: number) {
  const entries = Object.entries(state.cache);
  if (entries.length <= maxEntries) return;
  entries.sort((a, b) => b[1].createdAt - a[1].createdAt);
  state.cache = Object.fromEntries(entries.slice(0, maxEntries));
}

export async function getCommandCodeStatus() {
  const state = await readState();
  const cfg = config();
  return {
    configured: Boolean(openAIConfig().apiKey),
    fastModel: cfg.fastModel,
    deepModel: cfg.deepModel,
    provider: "openai",
    policy: "bounded-evidence-only",
    nativeWebSearch: false,
    webSearchBounded: false,
    cacheTtlSeconds: cfg.cacheTtlSeconds,
    maxInputChars: cfg.maxInputChars,
    limits: {
      fastDaily: cfg.fastDailyLimit,
      deepDaily: cfg.deepDailyLimit,
      webSearchDaily: cfg.webSearchDailyLimit,
      fastOutputTokens: cfg.fastMaxOutputTokens,
      deepOutputTokens: cfg.deepMaxOutputTokens,
    },
    today: {
      day: state.day,
      fastRequests: state.fastRequests,
      deepRequests: state.deepRequests,
      webSearchRequests: state.webSearchRequests,
      promptTokens: state.promptTokens,
      completionTokens: state.completionTokens,
      estimatedCostUsd: Number(state.estimatedCostUsd.toFixed(6)),
      reportedCostUsd: Number(state.reportedCostUsd.toFixed(6)),
    },
    cacheEntries: Object.keys(state.cache).length,
  };
}

export async function commandCodeCompletion(input: CommandCodeCompletionInput): Promise<CommandCodeResult> {
  if (!openAIConfig().apiKey) throw new Error("OPENAI_API_KEY is not configured.");
  const cfg = config();
  const mode: CommandCodeMode = input.mode === "deep" ? "deep" : "fast";
  const model = mode === "deep" ? cfg.deepModel : cfg.fastModel;
  const hardOutputCap = mode === "deep" ? cfg.deepMaxOutputTokens : cfg.fastMaxOutputTokens;
  const maxOutputTokens = Math.min(hardOutputCap, Math.max(32, Math.round(input.maxOutputTokens || hardOutputCap)));
  const system = String(input.system || "").slice(0, Math.floor(cfg.maxInputChars * 0.35));
  const user = String(input.user || "").slice(0, cfg.maxInputChars - system.length);
  if (input.serverTools?.length || input.forceServerTool) throw new Error("This OpenAI gateway does not provide native web verification.");
  const key = cacheHash({ ...input, mode, system, user }, model, maxOutputTokens);

  // A double-click or two tabs requesting identical evidence should reserve only one request.
  const pending = inflight.get(key);
  if (pending) return pending;

  const run = (async (): Promise<CommandCodeResult> => {
    const cached = await withStateLock(async () => {
      const state = await readState();
      const hit = state.cache[key];
      if (hit) return { ...hit.result, cached: true };
      const current = mode === "deep" ? state.deepRequests : state.fastRequests;
      const limit = mode === "deep" ? cfg.deepDailyLimit : cfg.fastDailyLimit;
      if (current >= limit) {
        throw new Error(`OpenAI ${mode} daily safety limit reached (${limit}).`);
      }
      if (mode === "deep") state.deepRequests += 1;
      else state.fastRequests += 1;
      await writeState(state);
      return null;
    });
    if (cached) return cached;

    const response = await openAIChat({ model, system, user, maxOutputTokens, json: input.json, timeoutMs: cfg.timeoutMs });
    const promptTokens = response.usage.prompt_tokens;
    const completionTokens = response.usage.completion_tokens;
    const totalTokens = Math.max(promptTokens + completionTokens, response.usage.total_tokens);
    const estimatedCostUsd = estimateCommandCodeCostUsd(model, promptTokens, completionTokens);
    const result: CommandCodeResult = {
      content: response.content,
      model: response.model || model,
      mode,
      cached: false,
      usage: { promptTokens, completionTokens, totalTokens, webSearchRequests: 0, estimatedCostUsd, reportedCostUsd: null },
    };

    await withStateLock(async () => {
      const state = await readState();
      state.promptTokens += promptTokens;
      state.completionTokens += completionTokens;
      state.estimatedCostUsd += estimatedCostUsd;
      state.cache[key] = {
        createdAt: Date.now(),
        expiresAt: Date.now() + cfg.cacheTtlSeconds * 1000,
        result,
      };
      trimCache(state, cfg.cacheMaxEntries);
      await writeState(state);
    });

    return result;
  })().finally(() => inflight.delete(key));
  inflight.set(key, run);
  return run;
}
