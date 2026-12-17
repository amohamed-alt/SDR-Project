import {NextRequest,NextResponse} from "next/server";
import {sdrAdminAuthorized} from "@/lib/sdr-admin-auth";
import {workspaceActor} from "@/lib/workspace-auth";
import {commandCodeCompletion} from "@/lib/commandcode-gateway";
import {outreachUsage} from "@/lib/commandcode-outreach";
import {openAIConfig} from "@/lib/openai-provider";
import {monthlySnapshot} from "@/lib/openai-monthly";

export const runtime="nodejs";
const reply=(body:unknown,status=200)=>NextResponse.json(body,{status,headers:{"Cache-Control":"private, no-store"}});
const permitted=(request:NextRequest)=>workspaceActor(request)==="manager" || sdrAdminAuthorized(request);
const budgetPause=()=>reply({provider:"openai",verified:false,skipped:true,error:"monthly_limit"},429);

export function GET(req:NextRequest) {
  if(!permitted(req))return reply({error:"forbidden"},403);
  try {
    const {model,apiKey}=openAIConfig();
    return reply({verifierConfigured:!!process.env.MILLIONVERIFIER_API_KEY?.trim(),configured:!!apiKey && process.env.DEMO_MODE!=="true",model,...outreachUsage()});
  }catch{return reply({error:"storage"},503)}
}

// A fixed non-CRM probe. A successful check is cached by build and model.
// No provider key, response body, recipient or prompt comes from the browser.
export async function POST(req:NextRequest) {
  if(!permitted(req))return reply({error:"forbidden"},403);
  if(process.env.DEMO_MODE==="true" || !openAIConfig().apiKey)return reply({error:"configuration"},503);
  const input=await req.json().catch(()=>null);
  if(input?.action!=="verify")return reply({error:"invalid"},400);
  const budget=monthlySnapshot();
  if(budget.status==="limit")return budgetPause();
  if(budget.blocked)return reply({error:budget.status==="storage"?"storage":"model"},503);
  try {
    const result=await commandCodeCompletion({
      cacheKey:"openai-check:"+(process.env.SDR_BUILD_REF||"development")+":"+new Date().toISOString().slice(0,10),
      system:"Reply with exactly the requested short English word and no other text.",
      user:"Reply with READY",maxOutputTokens:32,
    });
    if(!/^ready[.!]?$/i.test(result.content.trim()))return reply({error:"format"},502);
    return reply({provider:"openai",verified:true,model:result.model,cached:result.cached});
  }catch(error){
    const message=error instanceof Error?error.message:"";
    if(message==="OpenAI monthly limit reached." && monthlySnapshot().status==="limit")return budgetPause();
    const reason=message.includes("insufficient_quota")?"quota":message.includes("HTTP 401")?"key":
      message.includes("HTTP 429")||message.includes("limit reached")?"limit":message.includes("HTTP 404")?"model":"provider";
    return reply({error:reason},503);
  }
}
