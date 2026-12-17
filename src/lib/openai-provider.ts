import {openAIModelOptions} from "./commandcode-model-options.ts";
import { completionLimit, DEFAULT_OPENAI_MODEL, reserveMonthly } from "./openai-monthly.ts";
// Only import from server-side modules. No customer data, upstream error bodies
// or credentials may reach logs. Never send the key to a caller-provided host.
const CHAT_ENDPOINT = "https://api.openai.com/v1/chat/completions";
export { DEFAULT_OPENAI_MODEL };

export function openAIConfig() {
  if (typeof window !== "undefined") throw new Error("OpenAI is server-only.");
  return {
    apiKey: (process.env.OPENAI_API_KEY || "").trim(),
    model: process.env.OPENAI_MODEL?.trim() || DEFAULT_OPENAI_MODEL,
  };
}

type Options = {
  model: string;
  system: string;
  user: string;
  maxOutputTokens: number;
  json?: boolean;
  fields?: readonly string[];
  fieldDescriptions?: Readonly<Record<string,string>>;
  timeoutMs?: number;
};
type Usage = { prompt_tokens:number; completion_tokens:number; total_tokens:number };
type Reply = { content:string; model:string; usage:Usage };
const counter = (value: unknown) => typeof value === "number" && Number.isSafeInteger(value) && value > 0 ? value : 0;
export async function openAIChat(input: Options): Promise<Reply> {
  const {apiKey} = openAIConfig();
  if (!apiKey) throw new Error("OpenAI is not configured.");
  const {model,system,user,maxOutputTokens,json=false,timeoutMs=25000} = input;
  if (!/^[a-z0-9][a-z0-9._-]{1,90}$/i.test(model) ||
      !Number.isSafeInteger(maxOutputTokens) || maxOutputTokens < 1 || maxOutputTokens > completionLimit ||
      !system.trim() || !user.trim() || system.length + user.length > 100000) {
    throw new Error("OpenAI request exceeds allowed limits.");
  }
  const fields=input.fields;
  const format=fields?.length ? {
    type:"json_schema", json_schema:{
      name:"outreach",strict:true,
      schema:{type:"object",properties:Object.fromEntries(fields.map(f=>[f,{
          type:"string",...(input.fieldDescriptions?.[f]?{description:input.fieldDescriptions[f]}:{})
        }])),
        required:fields,additionalProperties:false},
    },
  } : {type:"json_object"};
  // Remain below the long-context pricing threshold, even for multi-byte
  // text and structured output schemas. Leave room for message framing.
  if (Buffer.byteLength(system)+Buffer.byteLength(user)+Buffer.byteLength(JSON.stringify(format))>240_000)
    throw Error("OpenAI request exceeds allowed limits.");
  let response: Response;
  const settle = reserveMonthly(model,maxOutputTokens);
  try {
    response = await fetch(CHAT_ENDPOINT, {
      method:"POST", cache:"no-store", redirect:"error",
      headers: { Authorization: `Bearer ${apiKey}`, "Content-Type":"application/json" },
      signal: AbortSignal.timeout(Math.max(1000,Math.min(timeoutMs,120000))),
      body: JSON.stringify({
        model, service_tier:"default", store:false, n:1, max_completion_tokens:maxOutputTokens,
        ...openAIModelOptions(model),
        ...(json ? {response_format:format} : {}),
        messages:[
          {role:"system", content:json ? system+"\nReturn only a single valid JSON object." : system},
          {role:"user", content:user},
        ],
      }),
    });
  } catch {
    throw new Error("OpenAI request did not complete.");
  }
  if (!response.ok) {
    const problem = await response.json().catch(()=>null);
    const known = ["insufficient_quota","model_not_found","invalid_api_key","rate_limit_exceeded",
      "unsupported_parameter","unsupported_value","billing_hard_limit_reached","organization_deactivated"];
    const kind = known.find(x=>x===problem?.error?.code || x===problem?.error?.type);
    throw new Error(`OpenAI unavailable (HTTP ${response.status}).${kind ? " "+kind : ""}`);
  }
  const payload = await response.json().catch(()=>null);
  settle(payload);
  const first = payload?.choices?.[0];
  const content = first?.message?.content;
  if (!first || first.finish_reason !== "stop" || first.message?.refusal ||
      typeof content !== "string" || !content.trim() || content.length > 32000) {
    throw new Error("OpenAI returned an incomplete message.");
  }
  if (json) {
    let parsed;
    try { parsed = JSON.parse(content); } catch { throw new Error("OpenAI returned invalid JSON."); }
    if (!parsed || Array.isArray(parsed) || typeof parsed !== "object") throw new Error("OpenAI returned invalid JSON.");
  }
  const prompt_tokens=counter(payload.usage?.prompt_tokens);
  const completion_tokens=counter(payload.usage?.completion_tokens);
  return {
    content:content.trim(),
    model:typeof payload.model === "string" && /^[\w.-]{2,100}$/.test(payload.model) ? payload.model : model,
    usage:{prompt_tokens,completion_tokens,total_tokens:Math.max(counter(payload.usage?.total_tokens),prompt_tokens+completion_tokens)},
  };
}
