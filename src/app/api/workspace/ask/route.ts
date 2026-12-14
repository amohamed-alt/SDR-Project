import type { NextRequest } from "next/server";
import { z } from "zod";
import { taskApi, taskJson, ownerKey } from "@/lib/workspace-task-api";
import { answerPerformance, dayStats, questionBudget, reserveQuestion } from "@/lib/ask-talentera";
import { getDashboardSnapshot } from "@/lib/dashboard-snapshot";
import { projectDailyDashboardActivity } from "@/lib/dashboard-records";
import { SDR_OWNERS } from "@/lib/sdr-owners";
import { dashboardMonthRange } from "@/lib/dashboard-values";
import { openAIConfig } from "@/lib/openai-provider";
import { CALL_TARGET, MONTH_TARGET } from "@/lib/outreach-copy";

export const runtime="nodejs";
export const maxDuration=60;
export function GET(req:NextRequest) {
  return taskApi(req,"either",async actor=>taskJson(await questionBudget(actor)));
}
const input=z.strictObject({owner:ownerKey,question:z.string().trim().min(3).max(280)});
export function POST(req:NextRequest){
  return taskApi(req,"either",async actor=>{
    const {owner,question}=input.parse(await req.json());
    if(actor!=="manager"&&actor!==owner)return taskJson({error:"Choose your own performance report."},403);
    if(/@|https?:|(?:\d[ .()+-]*){8}/i.test(question))return taskJson({error:"Leave out names, contact details and links."},400);
    const range=dashboardMonthRange(), day=range.to;
    const budget=()=>questionBudget(actor,day);
    const limit=async()=>taskJson({...await budget(),error:"Daily limit reached. Try again tomorrow."},429);
    if(!(await budget()).remaining)return limit();
    if(!openAIConfig().apiKey)return taskJson({error:"AI is not configured."},503);
    const rep=SDR_OWNERS[owner];
    const snapshot=await getDashboardSnapshot({...range,ownerId:rep.ownerId},false).catch(()=>null);
    const data=snapshot?.data;
    if(!data||data.meta.isDemo||data.meta.ownerId!==rep.ownerId||data.meta.from!==range.from||data.meta.to!==day)
      return taskJson({error:"No verified report yet. Refresh Performance and retry."},503);
    const k=data.kpis;
    const metrics={rep:rep.shortName,day,timeZone:"Asia/Riyadh",dailyCallGoal:CALL_TARGET,monthlyCallGoal:MONTH_TARGET,
      today:dayStats(projectDailyDashboardActivity(data).find(d=>d.date===day),CALL_TARGET),
      monthToDate:{calls:k.calls,connected:k.connectedCalls,callsLeft:Math.max(0,MONTH_TARGET-k.calls),
        connectionPercent:k.calls?Math.round(k.connectedCalls*1000/k.calls)/10:null},
      workload:{dueToday:k.dueToday,overdue:k.overdueTasks,open:k.openTasks},
      meetings:data.meetingSheet?.status==="unavailable"||!data.meetingPerformance?null:
        {booked:data.meetingPerformance.booked,held:data.meetingPerformance.held}};
    if(dashboardMonthRange().to!==day)return taskJson({error:"The reporting day changed. Refresh and try again."},409);
    if(!await reserveQuestion(actor,day))return limit();
    const answer=await answerPerformance(question,metrics).catch(()=>null);
    const response={...await budget(),metrics,asOf:data.meta.generatedAt,refreshing:snapshot.refreshing||!!data.meta.warnings?.length};
    return answer?taskJson({...response,answer}):taskJson({...response,error:"AI couldn’t answer. Here are the verified figures."},502);
  });
}
