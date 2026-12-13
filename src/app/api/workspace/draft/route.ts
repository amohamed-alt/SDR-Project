import type {NextRequest} from "next/server";
import {taskApi,taskJson,crmId} from "@/lib/workspace-task-api";
import {getWorkspaceTask} from "@/lib/workspace-tasks";
import {draftTask} from "@/lib/workspace-copy-ai";
import {z} from "zod";
export function POST(req:NextRequest){
 return taskApi(req,"sdr",async actor=>{
  if(actor==="manager")return taskJson({error:"Forbidden"},403);
  const data=z.object({taskId:crmId,lang:z.enum(["ar","en"]),research:z.boolean()}).strict().parse(await req.json());
  const task=await getWorkspaceTask(actor,data.taskId);
  if(!task||task.doNotContact||!task.company||task.status==="COMPLETED"||/@(?:[a-z0-9-]+\.)*(?:evalufy\.com|talentera\.com|bayt\.com|bayt\.net)$/i.test(task.email))return taskJson({error:"unavailable"},422);
  try{return taskJson(await draftTask(task,data.lang,data.research))}
  catch(e){return taskJson({error:"draft_unavailable"},e instanceof Error&&e.message==="limit"?429:503)}
 });
}
