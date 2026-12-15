import type {NextRequest} from "next/server";
import {taskJson,crmId} from "@/lib/workspace-task-api";
import {repApi} from "@/lib/workspace-delegation";
import {getWorkspaceTask} from "@/lib/workspace-tasks";
import {draftTask} from "@/lib/workspace-copy-ai";
import {z} from "zod";
export function POST(req:NextRequest){
 return repApi(req,"draft",async ({owner})=>{
  const data=z.object({taskId:crmId,lang:z.enum(["ar","en"]),research:z.boolean(),alternate:z.boolean().optional()}).strict().parse(await req.json());
  const task=await getWorkspaceTask(owner,data.taskId);
  if(!task||task.owner!==owner||task.id!==data.taskId||task.doNotContact||!task.company||task.status==="COMPLETED"||/@(?:[a-z0-9-]+\.)*(?:evalufy\.com|talentera\.com|bayt\.com|bayt\.net)$/i.test(task.email))return taskJson({error:"unavailable"},422);
  try{
    let fallbackReason="unavailable";
    const result=await draftTask(task,data.lang,data.research,category=>{
      if(category==="limit")fallbackReason="limit";
      if(category==="content validation")fallbackReason="validation";
    },data.alternate);
    return taskJson(result.local?{...result,fallbackReason}:result);
  }
  catch(e){return taskJson({error:"draft_unavailable"},e instanceof Error&&e.message==="limit"?429:503)}
 });
}
