import type {NextRequest} from "next/server";
import {taskJson,crmId} from "@/lib/workspace-task-api";
import {repApi} from "@/lib/workspace-delegation";
import {getWorkspaceTask} from "@/lib/workspace-tasks";
import {draftTask} from "@/lib/workspace-copy-ai";
import {angleCount,copyAngle} from "@/lib/workspace-copy-angles";
import {rememberDraft} from "@/lib/workspace-hooks";
import {z} from "zod";
import {caseIds} from "@/lib/conversation-examples";
export function POST(req:NextRequest){
 return repApi(req,"draft",async ({owner,preview})=>{
  const data=z.object({taskId:crmId,lang:z.enum(["ar","en"]),research:z.boolean(),alternate:z.boolean().optional(),
    caseId:z.enum(caseIds).optional(),angle:z.number().int().min(0).max(angleCount-1).optional()}).strict().refine(v=>!v.caseId||!v.research).parse(await req.json());
  const task=await getWorkspaceTask(owner,data.taskId);
  if(!task||task.owner!==owner||task.id!==data.taskId||task.doNotContact||task.trials?.replied||task.ownershipConflict||!task.company||task.status==="COMPLETED"||/@(?:[a-z0-9-]+\.)*(?:evalufy\.com|talentera\.com|bayt\.com|bayt\.net)$/i.test(task.email))return taskJson({error:"unavailable"},422);
  try{
    let fallbackReason="unavailable";
    const {angle,angleLabel}=copyAngle(owner,data.angle??data.alternate);
    const generated=await draftTask({...task,caseId:data.caseId},data.lang,data.research,category=>{
      if(category==="limit")fallbackReason="limit";
      if(category==="content validation")fallbackReason="validation";
    },angle);
    const result=generated.local?{...generated,angle,angleLabel,angleCount,fallbackReason}:generated;
    if(!preview&&process.env.DEMO_MODE!=="true")await rememberDraft(task,data.lang,data.caseId?{...result,caseId:data.caseId}:result).catch(()=>{});
    return taskJson(result);
  }
  catch(e){return taskJson({error:"draft_unavailable"},e instanceof Error&&e.message==="limit"?429:503)}
 });
}
