import { commandCodeCompletion, getCommandCodeStatus } from "./commandcode-gateway.ts";
import { commandCodeCredential, commandCodeFailureHealth, CommandCodeProviderError, safeCommandCodeError, type CommandCodeHealth } from "./commandcode-provider.ts";

export type CommandCodeDiagnostic = CommandCodeHealth & {
  configured: boolean;
  credentialSource: "COMMANDCODE_API" | "COMMANDCODE_API_KEY" | "missing";
  model: string;
};
let diagnostic: Promise<CommandCodeDiagnostic> | null = null;

export async function commandCodeDiagnosticStatus(): Promise<CommandCodeDiagnostic> {
  const credential = commandCodeCredential();
  const base = { configured: Boolean(credential.apiKey), credentialSource: credential.source, model: String(process.env.COMMANDCODE_MODEL || "deepseek/deepseek-v4-flash").trim() };
  if (!credential.apiKey) return { ...base, ...commandCodeFailureHealth(new CommandCodeProviderError("missing_credential")), checkedAt: null };
  try {
    const status = await getCommandCodeStatus();
    return {
      ...base, ...(status.health || { state: "not_checked" as const, category: null, httpStatus: null,
        message: "CommandCode is configured. Run a connection check to verify the key and model.", checkedAt: null, retryAfterSeconds: null }),
    };
  } catch {
    return { ...base, ...commandCodeFailureHealth(new CommandCodeProviderError("storage_unavailable")) };
  }
}

export async function diagnoseCommandCode() {
  if (diagnostic) return diagnostic;
  const pending = (async () => {
    const previous = await commandCodeDiagnosticStatus();
    if (!previous.configured || previous.category === "storage_unavailable") return previous;
    // Repeated clicks share a result. Rotating the key invalidates the stored
    // health automatically; no token value or fingerprint leaves the server.
    if (previous.checkedAt && Date.now() - Date.parse(previous.checkedAt) < 60_000) return previous;
    try {
      await commandCodeCompletion({
        cacheKey: `ats-provider-diagnostic:${Math.floor(Date.now() / 60_000)}`,
        system: "Reply with the single word OK. This is a synthetic connection check; no business research is requested.",
        user: "Connection check.", maxOutputTokens: 32, temperature: 0, timeoutMs: 10_000, diagnostic: true,
      });
      return commandCodeDiagnosticStatus();
    } catch (error) { return { ...previous, ...commandCodeFailureHealth(safeCommandCodeError(error)) }; }
  })();
  diagnostic = pending;
  try { return await pending; } finally { if (diagnostic === pending) diagnostic = null; }
}
