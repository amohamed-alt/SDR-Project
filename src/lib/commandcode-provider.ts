import { createHash } from "node:crypto";

export type CommandCodeFailure = "missing_credential" | "invalid_credential" | "access_denied" | "billing" | "rate_limited" | "model_unavailable" | "invalid_request" | "network" | "timeout" | "provider_unavailable" | "invalid_response" | "daily_limit" | "storage_unavailable";
export type CommandCodeHealth = {
  state: "ready" | "not_checked" | "missing" | "blocked" | "error";
  category: CommandCodeFailure | null;
  httpStatus: number | null;
  message: string;
  checkedAt: string | null;
  retryAfterSeconds: number | null;
};
export type StoredCommandCodeHealth = CommandCodeHealth & { credentialFingerprint: string; model: string };

const MESSAGES: Record<CommandCodeFailure, string> = {
  missing_credential: "CommandCode is not configured. Set COMMANDCODE_API on the server.",
  invalid_credential: "CommandCode rejected the API key. Replace COMMANDCODE_API and run the connection check again.",
  access_denied: "CommandCode refused access. Check the account's API access, model access and provider restrictions.",
  billing: "CommandCode reported a credit or billing restriction. Check the provider account before retrying.",
  rate_limited: "CommandCode is rate limited. Wait for the retry window before making another request.",
  model_unavailable: "The configured CommandCode model or endpoint is unavailable. Check the provider model catalog and server configuration.",
  invalid_request: "CommandCode rejected the request format. Check model compatibility before retrying.",
  network: "The server could not reach CommandCode. Check network connectivity before retrying.",
  timeout: "CommandCode did not respond within the request timeout. The result is unknown; no automatic retry was made.",
  provider_unavailable: "CommandCode or its upstream model is temporarily unavailable.",
  invalid_response: "CommandCode returned an incomplete or invalid response. It was not used as research evidence.",
  daily_limit: "CommandCode daily safety limit reached. Reuse saved evidence or wait for the next daily window.",
  storage_unavailable: "CommandCode usage storage is unavailable. Paid requests are paused until usage can be recorded.",
};

export class CommandCodeProviderError extends Error {
  readonly category: CommandCodeFailure;
  readonly httpStatus: number | null;
  readonly retryAfterSeconds: number | null;
  constructor(category: CommandCodeFailure, httpStatus: number | null = null, retryAfterSeconds: number | null = null) {
    super(`${MESSAGES[category]}${httpStatus ? ` (HTTP ${httpStatus})` : ""}`);
    this.name = "CommandCodeProviderError";
    this.category = category;
    this.httpStatus = httpStatus;
    this.retryAfterSeconds = retryAfterSeconds;
  }
}

export function commandCodeCredential() {
  const primary = String(process.env.COMMANDCODE_API || "").trim();
  const alias = String(process.env.COMMANDCODE_API_KEY || "").trim();
  const apiKey = primary || alias;
  return {
    apiKey,
    source: primary ? "COMMANDCODE_API" as const : alias ? "COMMANDCODE_API_KEY" as const : "missing" as const,
    // This is used only to invalidate cached health after rotation, never returned to clients.
    fingerprint: apiKey ? createHash("sha256").update(apiKey).digest("hex") : "",
  };
}

export function commandCodeHttpError(status: number, payload: unknown, retryAfter?: string | null) {
  const body = payload && typeof payload === "object" ? payload as Record<string, unknown> : {};
  const error = body.error && typeof body.error === "object" ? body.error as Record<string, unknown> : {};
  const code = String(error.code || error.type || "").toLowerCase();
  let category: CommandCodeFailure = "provider_unavailable";
  if (status === 401) category = "invalid_credential";
  else if (status === 402 || ["upgrade_required", "insufficient_quota", "insufficient_credits", "payment_required"].includes(code)) category = "billing";
  else if (["unsupported_model", "model_not_found", "model_region_unavailable", "model_temporarily_unavailable"].includes(code)) category = "model_unavailable";
  else if (status === 403) category = "access_denied";
  else if (status === 429) category = "rate_limited";
  else if ([400, 404, 413, 422].includes(status)) category = "invalid_request";
  const parsedDelay = retryAfter && /^\d+$/.test(retryAfter) ? Number(retryAfter) : retryAfter ? (Date.parse(retryAfter) - Date.now()) / 1000 : NaN;
  const delay = Number.isFinite(parsedDelay) ? Math.min(86400, Math.max(1, Math.ceil(parsedDelay))) : null;
  return new CommandCodeProviderError(category, status, delay);
}

export function safeCommandCodeError(error: unknown): CommandCodeProviderError {
  if (error instanceof CommandCodeProviderError) return error;
  const name = error && typeof error === "object" ? String((error as { name?: unknown }).name || "") : "";
  return new CommandCodeProviderError(["TimeoutError", "AbortError"].includes(name) ? "timeout" : "network");
}

export function commandCodeFailureHealth(error: CommandCodeProviderError): CommandCodeHealth {
  return {
    state: error.category === "missing_credential" ? "missing" : ["invalid_credential", "access_denied", "billing", "rate_limited", "daily_limit", "model_unavailable"].includes(error.category) ? "blocked" : "error",
    category: error.category,
    httpStatus: error.httpStatus,
    message: error.message,
    checkedAt: new Date().toISOString(),
    retryAfterSeconds: error.retryAfterSeconds,
  };
}

export function commandCodeHealthCooldown(health: CommandCodeHealth) {
  if (health.state === "ready" || health.state === "not_checked") return 0;
  if (health.retryAfterSeconds) return health.retryAfterSeconds * 1000;
  if (["invalid_credential", "billing", "access_denied", "model_unavailable"].includes(health.category || "")) return 30 * 60_000;
  if (health.category === "daily_limit") return 60_000;
  return 60_000;
}
